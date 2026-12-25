#!/usr/bin/env python3
"""Ekspor katalog SQLite ToonAmora ke JSONL gzip untuk importer PHP/MySQL.

Contoh:
    python3 tools/export_catalog.py \
        --db /path/ke/catalog.sqlite \
        --out storage/catalog \
        --zip storage/catalog.zip
"""

from __future__ import annotations

import argparse
import gzip
import json
import re
import sqlite3
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

FORMAT = "toonamora-php-catalog"
VERSION = 1
MANIFEST_NAME = "manifest.json"

# Tabel kecil lebih dulu, web_manga_detail paling akhir supaya gerbang katalog
# baru terbuka setelah data utama mulai terisi.
TABLES = [
    (
        "offline_downloads",
        [
            "chapter_url",
            "manga_slug",
            "manga_title",
            "chapter_title",
            "cover",
            "page_count",
            "dir",
            "created_at",
        ],
        "ORDER BY chapter_url",
    ),
    (
        "web_catalog_index",
        ["id", "version"],
        "ORDER BY id",
    ),
    (
        "web_genre_counts",
        ["slug", "count", "updated_at"],
        "ORDER BY slug",
    ),
    (
        "web_home_cache",
        ["id", "data", "updated_at"],
        "ORDER BY id",
    ),
    (
        "web_chapter_pages",
        ["chapter_url", "title", "pages", "cached_at"],
        "ORDER BY chapter_url",
    ),
    (
        "catalog_sync_state",
        ["source", "slug", "url", "status", "error", "updated_at"],
        "ORDER BY source, slug",
    ),
    (
        "web_manga_alias",
        ["alias_slug", "canonical_slug", "source", "match_type", "updated_at"],
        "ORDER BY alias_slug",
    ),
    (
        "web_manga_genres",
        ["slug", "genre", "key", "latest_date"],
        "ORDER BY slug, key",
    ),
    (
        "web_manga_detail",
        [
            "slug",
            "title",
            "cover",
            "desc",
            "genres",
            "chapters",
            "metadata",
            "cached_at",
            "source",
            "external_url",
            "manga_type",
            "latest_date",
            "status_lower",
            "alt_title",
            "full_color",
            "updated_at",
        ],
        "ORDER BY slug",
    ),
]

DATE_RE = re.compile(r"^\d{2}/\d{2}/\d{4}$")


def value_text(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, str):
        return value
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if value.is_integer() and abs(value) < 1e15:
            return f"{int(value)}"
        return str(value)
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def parse_metadata(raw: object) -> dict[str, str]:
    if not isinstance(raw, str) or not raw.strip():
        return {}
    try:
        value = json.loads(raw)
    except Exception:
        return {}
    if not isinstance(value, dict):
        return {}
    return {str(key): value_text(item) for key, item in value.items()}


def derive_detail_columns(row: dict[str, object]) -> dict[str, object]:
    metadata = parse_metadata(row.get("metadata"))
    raw_type = metadata.get("Tipe:")
    if raw_type is None:
        raw_type = metadata.get("Tipe")
    if raw_type is None:
        raw_type = metadata.get("Type:")
    if raw_type is None or raw_type == "":
        raw_type = "manga"
    manga_type = str(raw_type).lower()

    latest_raw = metadata.get("_latest_chapter_date", "")
    if DATE_RE.match(latest_raw):
        latest_date = f"{latest_raw[6:10]}-{latest_raw[3:5]}-{latest_raw[0:2]}"
    else:
        latest_date = "0000-00-00"

    status_raw = metadata.get("Status:")
    if status_raw is None:
        status_raw = metadata.get("Status")
    status_lower = str(status_raw or "").lower()

    alt_title = metadata.get("Judul Alternatif:")
    if alt_title is None:
        alt_title = metadata.get("Judul Alternatif")
    if alt_title is None:
        alt_title = ""

    genre_text = str(row.get("genres") or "").lower()
    full_color = 1 if any(
        token in genre_text for token in ("berwarna", "full color", "full colour")
    ) else 0

    return {
        "manga_type": manga_type,
        "latest_date": latest_date,
        "status_lower": status_lower,
        "alt_title": alt_title,
        "full_color": full_color,
    }


def normalize_row(table: str, raw: sqlite3.Row, columns: list[str]) -> dict[str, object]:
    row = {key: raw[key] for key in columns if key in raw.keys()}
    if table == "web_manga_detail":
        row.update(derive_detail_columns(row))
        if not row.get("updated_at"):
            row["updated_at"] = row.get("cached_at")
        if not row.get("source"):
            slug = str(row.get("slug") or "")
            if slug.startswith("wurmz~"):
                row["source"] = "wurmz"
            elif slug.startswith("cgbum~"):
                row["source"] = "cgbum"
            else:
                row["source"] = "komiku"
        if row.get("external_url") is None:
            row["external_url"] = ""
    elif table == "web_manga_alias":
        alias = str(row.get("alias_slug") or "").strip()
        canonical = str(row.get("canonical_slug") or "").strip() or alias
        row["alias_slug"] = alias
        row["canonical_slug"] = canonical
        source = str(row.get("source") or "").strip().lower()
        if source not in ("komiku", "cgbum", "wurmz"):
            if alias.startswith("wurmz~"):
                source = "wurmz"
            elif alias.startswith("cgbum~"):
                source = "cgbum"
            else:
                source = "komiku"
        row["source"] = source
        match_type = str(row.get("match_type") or "").strip().lower() or "auto"
        row["match_type"] = match_type[:24]
        if not row.get("updated_at"):
            row["updated_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    elif table == "web_manga_genres":
        genre = str(row.get("genre") or "").strip()
        row["genre"] = genre
        if not row.get("key"):
            row["key"] = genre.lower()
        if not row.get("latest_date"):
            row["latest_date"] = "0000-00-00"
    elif table == "catalog_sync_state":
        if row.get("url") is None:
            row["url"] = ""
    return row


def table_exists(conn: sqlite3.Connection, name: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
        (name,),
    ).fetchone()
    return row is not None


def export_table(
    conn: sqlite3.Connection,
    table: str,
    columns: list[str],
    order_by: str,
    target: Path,
) -> int:
    existing = {
        str(row[1])
        for row in conn.execute(f'PRAGMA table_info("{table}")').fetchall()
    }
    select_cols = [col for col in columns if col in existing]
    sql = f'SELECT {", ".join("`" + col + "`" for col in select_cols)} FROM "{table}" {order_by}'
    count = 0
    with target.open("wb") as raw_file:
        with gzip.GzipFile(filename="", mode="wb", fileobj=raw_file, mtime=0, compresslevel=6) as gz:
            for raw in conn.execute(sql):
                row = normalize_row(table, raw, select_cols)
                # Pastikan semua kolom target ada agar importer PHP sederhana.
                ordered = {col: row.get(col) for col in columns}
                line = json.dumps(ordered, ensure_ascii=False, separators=(",", ":")) + "\n"
                gz.write(line.encode("utf-8"))
                count += 1
    return count


def build_zip(out_dir: Path, manifest: dict[str, object], zip_path: Path) -> None:
    zip_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = zip_path.with_name(zip_path.name + ".tmp")
    with zipfile.ZipFile(tmp_path, "w", compression=zipfile.ZIP_STORED) as archive:
        archive.write(out_dir / MANIFEST_NAME, f"catalog/{MANIFEST_NAME}")
        for entry in manifest["tables"]:  # type: ignore[index]
            name = str(entry["file"])
            archive.write(out_dir / name, f"catalog/{name}")
    tmp_path.replace(zip_path)


def main() -> int:
    parser = argparse.ArgumentParser(description="Ekspor katalog SQLite ke JSONL gzip.")
    parser.add_argument("--db", required=True, help="Path berkas SQLite katalog.")
    parser.add_argument("--out", required=True, help="Folder keluaran (mis. storage/catalog).")
    parser.add_argument("--zip", default="", help="Opsional: path berkas ZIP gabungan.")
    args = parser.parse_args()

    db_path = Path(args.db).expanduser()
    if not db_path.is_file():
        print(f"Database tidak ditemukan: {db_path}", file=sys.stderr)
        return 1

    out_dir = Path(args.out).expanduser()
    out_dir.mkdir(parents=True, exist_ok=True)

    conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    try:
        tables_manifest = []
        total_rows = 0
        for table, columns, order_by in TABLES:
            file_name = f"{table}.jsonl.gz"
            target = out_dir / file_name
            if not table_exists(conn, table):
                # Tetap tulis berkas kosong supaya importer tidak perlu kasus khusus.
                with target.open("wb") as raw_file:
                    with gzip.GzipFile(filename="", mode="wb", fileobj=raw_file, mtime=0) as gz:
                        del gz
                rows = 0
            else:
                rows = export_table(conn, table, columns, order_by, target)
            size = target.stat().st_size
            tables_manifest.append(
                {
                    "name": table,
                    "file": file_name,
                    "rows": rows,
                    "bytes": size,
                }
            )
            total_rows += rows
            print(f"{table}: {rows} baris ({size / 1024:.1f} KiB)")
    finally:
        conn.close()

    manifest = {
        "format": FORMAT,
        "version": VERSION,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "total_rows": total_rows,
        "tables": tables_manifest,
    }
    manifest_path = out_dir / MANIFEST_NAME
    tmp_manifest = out_dir / (MANIFEST_NAME + ".tmp")
    tmp_manifest.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    tmp_manifest.replace(manifest_path)
    print(f"Manifest: {manifest_path} (total {total_rows} baris)")

    if args.zip:
        zip_path = Path(args.zip).expanduser()
        build_zip(out_dir, manifest, zip_path)
        print(f"ZIP: {zip_path} ({zip_path.stat().st_size / 1024 / 1024:.1f} MiB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
