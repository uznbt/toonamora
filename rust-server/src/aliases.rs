use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap, HashSet};

use once_cell::sync::Lazy;
use regex::Regex;
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};

use crate::db;
use crate::models::decode_chapters;

const TABLE: &str = "web_manga_alias";
const SOURCE_PRIORITY: [(&str, u8); 3] = [("komiku", 0), ("cgbum", 1), ("wurmz", 2)];

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Member {
    pub slug: String,
    pub source: String,
    pub label: String,
    pub manga_type: String,
    pub chapter_count: i64,
    pub title: String,
    pub canonical: bool,
}

impl Member {
    pub fn option_value(&self) -> Value {
        json!({
            "source": self.source,
            "label": self.label,
            "slug": self.slug,
            "type": self.manga_type,
            "chapter_count": self.chapter_count,
            "canonical": self.canonical,
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Selection {
    pub requested: String,
    pub canonical: String,
    pub slug: String,
    pub source: String,
    pub primary_source: String,
    pub requested_source: String,
    pub source_found: bool,
    pub canonical_changed: bool,
    pub manga_type: String,
    pub canonical_type: String,
    pub members: Vec<Member>,
}

impl Selection {
    pub fn source_options(&self) -> Vec<Value> {
        source_options_from_members(&self.members)
    }
}

pub fn normalize_source(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "komiku" => "komiku",
        "cgbum" => "cgbum",
        "wurmz" => "wurmz",
        _ => "",
    }
}

pub fn source_from_slug(slug: &str, fallback: &str) -> &'static str {
    if slug.starts_with("wurmz~") {
        return "wurmz";
    }
    if slug.starts_with("cgbum~") {
        return "cgbum";
    }
    let normalized = normalize_source(fallback);
    if normalized.is_empty() {
        "komiku"
    } else {
        normalized
    }
}

pub fn source_label(source: &str) -> &'static str {
    match normalize_source(source) {
        "wurmz" => "Wurmz",
        "cgbum" => "CGBUM",
        _ => "Komiku",
    }
}

pub fn normalize_type(raw: &str) -> &'static str {
    let ty = raw.trim().to_ascii_lowercase();
    if ty.contains("manhwa") {
        return "manhwa";
    }
    if ty.contains("manhua") {
        return "manhua";
    }
    "manga"
}

fn raw_metadata_type(metadata: &BTreeMap<String, String>) -> &str {
    for key in ["Tipe:", "Tipe", "Type:", "Type"] {
        if let Some(value) = metadata.get(key) {
            return value.as_str();
        }
    }
    ""
}

pub fn type_from_metadata(metadata: &BTreeMap<String, String>) -> &'static str {
    normalize_type(raw_metadata_type(metadata))
}

pub fn type_from_row(
    slug: &str,
    manga_type: &str,
    metadata: &BTreeMap<String, String>,
) -> &'static str {
    let mut raw = raw_metadata_type(metadata);
    if raw.trim().is_empty() {
        raw = manga_type;
    }
    if raw.trim().is_empty() {
        let lower = slug.to_ascii_lowercase();
        if lower.contains("manhwa") {
            return "manhwa";
        }
        if lower.contains("manhua") {
            return "manhua";
        }
        return "manga";
    }
    normalize_type(raw)
}

pub fn type_label(ty: &str) -> &'static str {
    match normalize_type(ty) {
        "manhwa" => "Manhwa",
        "manhua" => "Manhua",
        _ => "Manga",
    }
}

pub fn is_valid_type(ty: &str) -> bool {
    matches!(
        ty.trim().to_ascii_lowercase().as_str(),
        "manga" | "manhwa" | "manhua"
    )
}

pub fn table_exists(conn: &Connection) -> bool {
    db::table_exists(conn, TABLE)
}

fn valid_alias(alias: &str) -> bool {
    let mut chars = alias.chars();
    match chars.next() {
        Some(first) if first.is_ascii_alphabetic() || first == '_' => {}
        _ => return false,
    }
    chars.all(|ch| ch.is_ascii_alphanumeric() || ch == '_')
}

/// Kondisi SQL agar baris `web_manga_detail` hanya berisi wakil kanonik.
/// Baris yang belum punya entri alias tetap dianggap kanonik.
pub fn canonical_condition(conn: &Connection, alias: &str) -> String {
    let alias = if valid_alias(alias) { alias } else { "m" };
    if !table_exists(conn) {
        return "1 = 1".to_string();
    }
    format!(
        "NOT EXISTS (SELECT 1 FROM web_manga_alias a \
         WHERE a.alias_slug = {alias}.slug \
         AND a.canonical_slug <> {alias}.slug)"
    )
}

fn detail_exists(conn: &Connection, slug: &str) -> bool {
    conn.query_row(
        "SELECT 1 FROM web_manga_detail WHERE slug = ? LIMIT 1",
        params![slug],
        |_| Ok(()),
    )
    .optional()
    .ok()
    .flatten()
    .is_some()
}

pub fn resolve(conn: &Connection, slug: &str) -> String {
    let slug = slug.trim();
    if slug.is_empty() || !table_exists(conn) {
        return slug.to_string();
    }
    let mut current = slug.to_string();
    let mut seen: HashSet<String> = HashSet::new();
    seen.insert(current.clone());
    for _ in 0..4 {
        let next: Option<String> = match conn
            .query_row(
                "SELECT canonical_slug FROM web_manga_alias WHERE alias_slug = ? LIMIT 1",
                params![current],
                |row| row.get(0),
            )
            .optional()
        {
            Ok(value) => value,
            Err(_) => break,
        };
        let Some(next) = next.map(|value| value.trim().to_string()) else {
            break;
        };
        if next.is_empty() || next == current {
            break;
        }
        if seen.contains(&next) || !detail_exists(conn, &next) {
            break;
        }
        seen.insert(next.clone());
        current = next;
    }
    current
}

pub fn resolve_open(slug: &str) -> String {
    match db::open() {
        Ok(conn) => resolve(&conn, slug),
        Err(_) => slug.trim().to_string(),
    }
}

struct AliasMemberRow {
    slug: String,
    title: String,
    source: String,
    chapters: String,
    metadata: String,
    manga_type: String,
    alias_source: String,
}

fn manga_type_column(conn: &Connection) -> Option<bool> {
    if !db::table_exists(conn, "web_manga_detail") {
        return None;
    }
    Some(db::column_exists(conn, "web_manga_detail", "manga_type"))
}

pub fn members(conn: &Connection, canonical_slug: &str) -> Vec<Member> {
    let canonical_slug = canonical_slug.trim();
    if canonical_slug.is_empty() || !db::table_exists(conn, "web_manga_detail") {
        return Vec::new();
    }
    let type_expr = match manga_type_column(conn) {
        Some(true) => "m.manga_type",
        _ => "''",
    };
    let mut rows: Vec<AliasMemberRow> = Vec::new();
    if table_exists(conn) {
        let sql = format!(
            "SELECT m.slug, m.title, m.source, m.chapters, m.metadata, {type_expr}, a.source \
             FROM web_manga_alias a \
             JOIN web_manga_detail m ON m.slug = a.alias_slug \
             WHERE a.canonical_slug = ?"
        );
        if let Ok(mut stmt) = conn.prepare(&sql) {
            if let Ok(mapped) = stmt.query_map(params![canonical_slug], |row| {
                Ok(AliasMemberRow {
                    slug: row.get::<_, Option<String>>(0)?.unwrap_or_default(),
                    title: row.get::<_, Option<String>>(1)?.unwrap_or_default(),
                    source: row.get::<_, Option<String>>(2)?.unwrap_or_default(),
                    chapters: row.get::<_, Option<String>>(3)?.unwrap_or_default(),
                    metadata: row.get::<_, Option<String>>(4)?.unwrap_or_default(),
                    manga_type: row.get::<_, Option<String>>(5)?.unwrap_or_default(),
                    alias_source: row.get::<_, Option<String>>(6)?.unwrap_or_default(),
                })
            }) {
                rows = mapped.flatten().collect();
            }
        }
    }
    let has_canonical = rows.iter().any(|row| row.slug.trim() == canonical_slug);
    if !has_canonical {
        let sql = format!(
            "SELECT slug, title, source, chapters, metadata, {type_expr} \
             FROM web_manga_detail m WHERE slug = ? LIMIT 1"
        );
        if let Ok(mut stmt) = conn.prepare(&sql) {
            if let Ok(row) = stmt.query_row(params![canonical_slug], |row| {
                Ok(AliasMemberRow {
                    slug: row.get::<_, Option<String>>(0)?.unwrap_or_default(),
                    title: row.get::<_, Option<String>>(1)?.unwrap_or_default(),
                    source: row.get::<_, Option<String>>(2)?.unwrap_or_default(),
                    chapters: row.get::<_, Option<String>>(3)?.unwrap_or_default(),
                    metadata: row.get::<_, Option<String>>(4)?.unwrap_or_default(),
                    manga_type: row.get::<_, Option<String>>(5)?.unwrap_or_default(),
                    alias_source: String::new(),
                })
            }) {
                rows.push(row);
            }
        }
    }
    rows.sort_by(|a, b| {
        let ac = a.slug.trim() == canonical_slug;
        let bc = b.slug.trim() == canonical_slug;
        if ac != bc {
            return if ac {
                std::cmp::Ordering::Less
            } else {
                std::cmp::Ordering::Greater
            };
        }
        a.slug.cmp(&b.slug)
    });

    let mut members: Vec<Member> = Vec::new();
    let mut seen_slugs: HashSet<String> = HashSet::new();
    let mut seen_sources: HashSet<String> = HashSet::new();
    for row in rows {
        let slug = row.slug.trim().to_string();
        if slug.is_empty() || !seen_slugs.insert(slug.clone()) {
            continue;
        }
        let mut source = normalize_source(&row.source).to_string();
        if source.is_empty() {
            source = normalize_source(&row.alias_source).to_string();
        }
        if source.is_empty() {
            source = source_from_slug(&slug, "").to_string();
        }
        let metadata = db::parse_metadata(&row.metadata);
        let count = if let Some(raw) = metadata.get("_chapter_count") {
            raw.trim()
                .parse::<f64>()
                .ok()
                .filter(|value| value.is_finite())
                .map(|value| value as i64)
                .unwrap_or_else(|| {
                    let decoded = decode_chapters(&row.chapters);
                    if decoded.is_empty() {
                        -1
                    } else {
                        decoded.len() as i64
                    }
                })
        } else {
            let decoded = decode_chapters(&row.chapters);
            if decoded.is_empty() {
                -1
            } else {
                decoded.len() as i64
            }
        };
        let is_canonical = slug == canonical_slug;
        if seen_sources.contains(&source) && !is_canonical {
            continue;
        }
        seen_sources.insert(source.clone());
        members.push(Member {
            slug,
            source: source.clone(),
            label: source_label(&source).to_string(),
            manga_type: type_from_row(&row.slug, &row.manga_type, &metadata).to_string(),
            chapter_count: count,
            title: row.title,
            canonical: is_canonical,
        });
    }
    members.sort_by(|a, b| {
        if a.canonical != b.canonical {
            return if a.canonical {
                std::cmp::Ordering::Less
            } else {
                std::cmp::Ordering::Greater
            };
        }
        let pa = source_priority(&a.source);
        let pb = source_priority(&b.source);
        if pa != pb {
            return pa.cmp(&pb);
        }
        a.slug.cmp(&b.slug)
    });
    members
}

fn source_priority(source: &str) -> u8 {
    SOURCE_PRIORITY
        .iter()
        .find(|(name, _)| *name == source)
        .map(|(_, priority)| *priority)
        .unwrap_or(9)
}

pub fn source_options_from_members(members: &[Member]) -> Vec<Value> {
    members.iter().map(Member::option_value).collect()
}

pub fn source_options(conn: &Connection, canonical_slug: &str) -> Vec<Value> {
    source_options_from_members(&members(conn, canonical_slug))
}

pub fn route_type_for_slug(conn: &Connection, slug: &str) -> String {
    if db::table_exists(conn, "web_manga_detail") {
        let type_expr = match manga_type_column(conn) {
            Some(true) => "manga_type",
            _ => "''",
        };
        let sql =
            format!("SELECT metadata, {type_expr} FROM web_manga_detail WHERE slug = ? LIMIT 1");
        if let Ok(mut stmt) = conn.prepare(&sql) {
            if let Ok(Some((metadata, manga_type))) = stmt
                .query_row(params![slug], |row| {
                    Ok((
                        row.get::<_, Option<String>>(0)?.unwrap_or_default(),
                        row.get::<_, Option<String>>(1)?.unwrap_or_default(),
                    ))
                })
                .optional()
            {
                let metadata = db::parse_metadata(&metadata);
                return type_from_row(slug, &manga_type, &metadata).to_string();
            }
        }
    }
    route_type_without_db(slug).to_string()
}

fn route_type_without_db(slug: &str) -> &'static str {
    let lower = slug.to_ascii_lowercase();
    if lower.contains("manhwa") {
        "manhwa"
    } else if lower.contains("manhua") {
        "manhua"
    } else {
        "manga"
    }
}

pub fn canonical_path_for_type(slug: &str, type_hint: &str) -> String {
    let ty = if is_valid_type(type_hint) {
        type_hint.trim().to_ascii_lowercase()
    } else {
        route_type_without_db(slug).to_string()
    };
    format!("/{ty}/{}", urlencoding::encode(slug))
}

pub fn canonical_path(conn: &Connection, slug: &str, type_hint: Option<&str>) -> String {
    let resolved_type = match type_hint.filter(|ty| is_valid_type(ty)) {
        Some(ty) => ty.to_string(),
        None => route_type_for_slug(conn, slug),
    };
    canonical_path_for_type(slug, &resolved_type)
}

fn build_selection(
    requested: String,
    requested_source: String,
    canonical: String,
    members: Vec<Member>,
    canonical_type_fallback: String,
) -> Selection {
    let canonical_member = members
        .iter()
        .find(|member| member.slug == canonical)
        .cloned();
    let canonical_source = match &canonical_member {
        Some(member) => member.source.clone(),
        None => source_from_slug(&canonical, "").to_string(),
    };
    let canonical_type = match &canonical_member {
        Some(member) => member.manga_type.clone(),
        None => canonical_type_fallback,
    };
    let mut selected = canonical_member.clone();
    let mut source_found = requested_source.is_empty();
    if !requested_source.is_empty() && !members.is_empty() {
        let mut candidate: Option<Member> = None;
        for member in &members {
            if member.source != requested_source {
                continue;
            }
            if member.canonical {
                candidate = Some(member.clone());
                break;
            }
            if candidate.is_none() {
                candidate = Some(member.clone());
            }
        }
        if let Some(candidate) = candidate {
            selected = Some(candidate);
            source_found = true;
        }
    }
    let selected = selected.unwrap_or_else(|| Member {
        slug: canonical.clone(),
        source: canonical_source.clone(),
        label: source_label(&canonical_source).to_string(),
        manga_type: canonical_type.clone(),
        chapter_count: -1,
        title: String::new(),
        canonical: true,
    });
    let selected_source = selected.source.clone();
    let selected_type = selected.manga_type.clone();
    Selection {
        canonical_changed: canonical != requested,
        requested,
        canonical,
        slug: selected.slug,
        source: selected_source,
        primary_source: canonical_source,
        requested_source,
        source_found,
        manga_type: selected_type,
        canonical_type,
        members,
    }
}

pub fn resolve_selection(conn: &Connection, slug: &str, sumber: &str) -> Selection {
    let slug = slug.trim();
    let requested_source = normalize_source(sumber).to_string();
    let canonical = resolve(conn, slug);
    let members = if canonical.is_empty() {
        Vec::new()
    } else {
        members(conn, &canonical)
    };
    let canonical_type = if canonical.is_empty() {
        "manga".to_string()
    } else {
        route_type_for_slug(conn, &canonical)
    };
    build_selection(
        slug.to_string(),
        requested_source,
        canonical,
        members,
        canonical_type,
    )
}

pub fn selection_for_request(conn: &Connection, slug: &str, sumber: &str) -> Selection {
    let slug = slug.trim();
    let mut requested_source = normalize_source(sumber);
    if requested_source.is_empty() && (slug.starts_with("wurmz~") || slug.starts_with("cgbum~")) {
        requested_source = source_from_slug(slug, "");
    }
    let requested_source = requested_source.to_string();
    let canonical = resolve(conn, slug);
    let members = if canonical.is_empty() {
        Vec::new()
    } else {
        members(conn, &canonical)
    };
    let canonical_type = if canonical.is_empty() {
        "manga".to_string()
    } else {
        route_type_for_slug(conn, &canonical)
    };
    build_selection(
        slug.to_string(),
        requested_source,
        canonical,
        members,
        canonical_type,
    )
}

fn fallback_selection(slug: &str, sumber: &str) -> Selection {
    let slug = slug.trim();
    let mut requested_source = normalize_source(sumber);
    if requested_source.is_empty() && (slug.starts_with("wurmz~") || slug.starts_with("cgbum~")) {
        requested_source = source_from_slug(slug, "");
    }
    let canonical = slug.to_string();
    let canonical_type = route_type_without_db(&canonical).to_string();
    build_selection(
        slug.to_string(),
        requested_source.to_string(),
        canonical,
        Vec::new(),
        canonical_type,
    )
}

pub fn selection_for_request_open(slug: &str, sumber: &str) -> Selection {
    match db::open() {
        Ok(conn) => selection_for_request(&conn, slug, sumber),
        Err(_) => fallback_selection(slug, sumber),
    }
}

/// Query `sumber` yang perlu dibawa agar pilihan sumber tidak hilang.
pub fn source_query(source: &str, primary_source: &str) -> Option<&'static str> {
    let source = normalize_source(source);
    let primary = normalize_source(primary_source);
    if !source.is_empty() && source != primary {
        Some(source)
    } else {
        None
    }
}

pub fn parse_query_map(raw: Option<&str>) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    let Some(raw) = raw else {
        return out;
    };
    for (key, value) in url::form_urlencoded::parse(raw.as_bytes()) {
        let key = key.into_owned();
        let value = value.into_owned();
        if let Some(existing) = out.iter_mut().find(|(current, _)| *current == key) {
            existing.1 = value;
        } else {
            out.push((key, value));
        }
    }
    out
}

pub fn query_value<'a>(query: &'a [(String, String)], key: &str) -> Option<&'a str> {
    query
        .iter()
        .find(|(current, _)| current == key)
        .map(|(_, value)| value.as_str())
}

pub fn path_with_query(path: &str, query: &[(String, String)]) -> String {
    let parts: Vec<String> = query
        .iter()
        .filter(|(key, value)| !key.is_empty() && !value.is_empty())
        .map(|(key, value)| {
            format!(
                "{}={}",
                urlencoding::encode(key),
                urlencoding::encode(value)
            )
        })
        .collect();
    if parts.is_empty() {
        path.to_string()
    } else {
        format!("{path}?{}", parts.join("&"))
    }
}

pub fn redirect_query(
    query: &[(String, String)],
    overrides: &[(&str, String)],
    remove: &[&str],
) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    for (key, value) in query {
        if remove.iter().any(|removed| removed == key) {
            continue;
        }
        if let Some(existing) = out.iter_mut().find(|(current, _)| current == key) {
            existing.1 = value.clone();
        } else {
            out.push((key.clone(), value.clone()));
        }
    }
    for (key, value) in overrides {
        if value.is_empty() {
            continue;
        }
        if let Some(existing) = out.iter_mut().find(|(current, _)| current == key) {
            existing.1 = value.clone();
        } else {
            out.push(((*key).to_string(), value.clone()));
        }
    }
    out
}

static RE_NON_ALNUM: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"[^a-z0-9]+").expect("regex non alnum"));
static RE_BACA_PHRASE: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r"\b(?:baca komik|baca manga|baca manhwa|baca manhua)\b").expect("regex baca phrase")
});
static RE_ALT_SPLIT: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"[,|;]+|\s/\s").expect("regex pemisah judul alternatif"));
static RE_AUTHOR_SPLIT: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"[|,;&/]+").expect("regex pemisah author"));

const ALIAS_STOPWORDS: &[&str] = &[
    "the", "and", "for", "with", "from", "yang", "dan", "untuk", "dari", "aku", "you", "are",
    "not", "but", "his", "her", "she", "him", "who", "was", "has", "have", "this", "that", "all",
    "one", "two", "new", "baca", "komik", "manga", "manhwa", "manhua",
];

/// Transliterasi ASCII setara `iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE')`
/// yang dipakai PHP saat ekstensi iconv tersedia.
fn fold_ascii(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for raw in text.chars() {
        for ch in raw.to_lowercase() {
            if ch.is_ascii() {
                out.push(ch);
                continue;
            }
            let mapped = match ch {
                'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ā' | 'ă' | 'ą' => "a",
                'æ' => "ae",
                'ç' | 'ć' | 'ĉ' | 'ċ' | 'č' => "c",
                'ď' | 'đ' | 'ð' => "d",
                'è' | 'é' | 'ê' | 'ë' | 'ē' | 'ĕ' | 'ė' | 'ę' | 'ě' => "e",
                'ĝ' | 'ğ' | 'ġ' | 'ģ' => "g",
                'ĥ' | 'ħ' => "h",
                'ì' | 'í' | 'î' | 'ï' | 'ĩ' | 'ī' | 'ĭ' | 'į' | 'ı' => "i",
                'ĳ' => "ij",
                'ĵ' => "j",
                'ķ' => "k",
                'ĺ' | 'ļ' | 'ľ' | 'ŀ' | 'ł' => "l",
                'ñ' | 'ń' | 'ņ' | 'ň' | 'ŉ' | 'ŋ' => "n",
                'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' | 'ō' | 'ŏ' | 'ő' => "o",
                'œ' => "oe",
                'ŕ' | 'ŗ' | 'ř' => "r",
                'ś' | 'ŝ' | 'ş' | 'š' => "s",
                'ß' => "ss",
                'ţ' | 'ť' | 'ŧ' => "t",
                'þ' => "th",
                'ù' | 'ú' | 'û' | 'ü' | 'ũ' | 'ū' | 'ŭ' | 'ů' | 'ű' | 'ų' => "u",
                'ŵ' => "w",
                'ý' | 'ÿ' | 'ŷ' => "y",
                'ź' | 'ż' | 'ž' => "z",
                _ => " ",
            };
            out.push_str(mapped);
        }
    }
    out
}

pub fn norm_name(raw: &str) -> String {
    let lower = raw.trim().to_lowercase();
    let replaced = lower
        .replace('’', "'")
        .replace('‘', "'")
        .replace('“', "\"")
        .replace('”', "\"")
        .replace('–', "-")
        .replace('—', "-")
        .replace('&', " and ");
    let folded = fold_ascii(&replaced);
    let spaced = RE_NON_ALNUM.replace_all(&folded, " ");
    let stripped = RE_BACA_PHRASE.replace_all(&spaced, " ");
    stripped.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn compact_name(name: &str) -> String {
    name.replace(' ', "")
}

pub fn slug_base(slug: &str) -> String {
    if let Some(rest) = slug.strip_prefix("cgbum~") {
        if let Some(middle) = rest.strip_suffix("cgbum") {
            return middle.trim().to_lowercase();
        }
        return String::new();
    }
    if let Some(rest) = slug.strip_prefix("wurmz~") {
        for prefix in ["manga/", "manhwa/", "manhua/"] {
            if let Some(base) = rest.strip_prefix(prefix).filter(|base| !base.is_empty()) {
                return base.trim().to_lowercase();
            }
        }
    }
    if slug.starts_with("wurmz~") || slug.starts_with("cgbum~") {
        return String::new();
    }
    slug.trim().to_lowercase()
}

fn alias_authors(metadata: &BTreeMap<String, String>) -> Vec<String> {
    let raw = metadata
        .get("Author:")
        .or_else(|| metadata.get("Pengarang:"))
        .map(String::as_str)
        .unwrap_or("")
        .trim();
    if raw.is_empty() || raw == "-" {
        return Vec::new();
    }
    let mut seen: HashSet<String> = HashSet::new();
    let mut authors = Vec::new();
    for part in RE_AUTHOR_SPLIT.split(raw) {
        let name = norm_name(part);
        let compact = compact_name(&name);
        if compact.chars().count() >= 4 && seen.insert(compact.clone()) {
            authors.push(compact);
        }
    }
    authors
}

fn alias_tokens(names: &[(String, &'static str)]) -> Vec<String> {
    let mut seen: HashSet<String> = HashSet::new();
    let mut tokens = Vec::new();
    for (name, _) in names {
        for word in name.split(' ') {
            if word.len() >= 3 && !ALIAS_STOPWORDS.contains(&word) && seen.insert(word.to_string())
            {
                tokens.push(word.to_string());
            }
        }
    }
    tokens
}

#[derive(Clone, Debug, Default)]
pub struct BuildAliasOptions {
    pub canonical: String,
    pub aliases: Vec<String>,
    /// `None` mengikuti default PHP (`true`).
    pub seed: Option<bool>,
    pub no_seed: bool,
}

impl BuildAliasOptions {
    fn seed_enabled(&self) -> bool {
        !self.no_seed && self.seed.unwrap_or(true)
    }
}

#[derive(Clone, Debug)]
struct ManualEntry {
    canonical: String,
    source: String,
    updated_at: String,
}

#[derive(Clone, Debug)]
struct AliasItem {
    slug: String,
    source: String,
    manga_type: &'static str,
    count: i64,
    names: Vec<(String, &'static str)>,
    title_norm: String,
    tokens: Vec<String>,
    authors: Vec<String>,
    slug_base: String,
}

#[derive(Clone, Debug)]
struct AliasRow {
    alias_slug: String,
    canonical_slug: String,
    source: String,
    match_type: &'static str,
    updated_at: String,
}

struct AliasUnionFind {
    parent: Vec<usize>,
    members: Vec<Vec<usize>>,
}

impl AliasUnionFind {
    fn new(n: usize) -> Self {
        Self {
            parent: (0..n).collect(),
            members: (0..n).map(|index| vec![index]).collect(),
        }
    }

    fn find(&mut self, mut x: usize) -> usize {
        while self.parent[x] != x {
            self.parent[x] = self.parent[self.parent[x]];
            x = self.parent[x];
        }
        x
    }

    fn union(&mut self, a: usize, b: usize) {
        let ra = self.find(a);
        let rb = self.find(b);
        if ra == rb {
            return;
        }
        self.parent[rb] = ra;
        let moved = std::mem::take(&mut self.members[rb]);
        self.members[ra].extend(moved);
    }

    fn force_union(&mut self, a: usize, b: usize) {
        let mut ra = self.find(a);
        let mut rb = self.find(b);
        if ra == rb {
            return;
        }
        if self.members[ra].len() < self.members[rb].len() {
            std::mem::swap(&mut ra, &mut rb);
        }
        self.parent[rb] = ra;
        let moved = std::mem::take(&mut self.members[rb]);
        self.members[ra].extend(moved);
    }
}

fn counts_close(left: i64, right: i64) -> bool {
    if left < 0 || right < 0 {
        return true;
    }
    let max = left.max(right);
    if max == 0 {
        return true;
    }
    (left - right).abs() <= 4.max((max as f64 * 0.22).floor() as i64)
}

fn authors_overlap(left: &[String], right: &[String]) -> bool {
    if left.is_empty() || right.is_empty() {
        return true;
    }
    for x in left {
        for y in right {
            if x == y {
                return true;
            }
            if x.len() >= 5 && y.len() >= 5 && (x.contains(y.as_str()) || y.contains(x.as_str())) {
                return true;
            }
        }
    }
    false
}

fn can_union(uf: &mut AliasUnionFind, items: &[AliasItem], a: usize, b: usize) -> bool {
    let ra = uf.find(a);
    let rb = uf.find(b);
    if ra == rb {
        return false;
    }
    let source_a: HashSet<&str> = uf.members[ra]
        .iter()
        .map(|&index| items[index].source.as_str())
        .collect();
    for &member in &uf.members[rb] {
        if source_a.contains(items[member].source.as_str()) {
            return false;
        }
    }
    for &x in &uf.members[ra] {
        for &y in &uf.members[rb] {
            if items[x].manga_type != items[y].manga_type {
                return false;
            }
            if !counts_close(items[x].count, items[y].count) {
                return false;
            }
            if !authors_overlap(&items[x].authors, &items[y].authors) {
                return false;
            }
        }
    }
    true
}

fn can_union_title(uf: &mut AliasUnionFind, items: &[AliasItem], a: usize, b: usize) -> bool {
    let ra = uf.find(a);
    let rb = uf.find(b);
    if ra == rb {
        return false;
    }
    for &x in &uf.members[ra] {
        for &y in &uf.members[rb] {
            if !counts_close(items[x].count, items[y].count) {
                return false;
            }
        }
    }
    true
}

fn compare_members(a: usize, b: usize, items: &[AliasItem]) -> Ordering {
    let pa = usize::from(items[a].source != "komiku");
    let pb = usize::from(items[b].source != "komiku");
    if pa != pb {
        return pa.cmp(&pb);
    }
    let ca = if items[a].count < 0 {
        -1
    } else {
        items[a].count
    };
    let cb = if items[b].count < 0 {
        -1
    } else {
        items[b].count
    };
    if ca != cb {
        return cb.cmp(&ca);
    }
    let sa = source_priority(&items[a].source);
    let sb = source_priority(&items[b].source);
    if sa != sb {
        return sa.cmp(&sb);
    }
    items[a].slug.cmp(&items[b].slug)
}

fn ensure_alias_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS web_manga_alias (
            alias_slug TEXT PRIMARY KEY,
            canonical_slug TEXT NOT NULL,
            source TEXT NOT NULL DEFAULT '',
            match_type TEXT NOT NULL DEFAULT 'auto',
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE INDEX IF NOT EXISTS idx_web_manga_alias_canonical
            ON web_manga_alias(canonical_slug, source);
        CREATE INDEX IF NOT EXISTS idx_web_manga_alias_source
            ON web_manga_alias(source);
        "#,
    )
    .map_err(|err| format!("gagal menyiapkan tabel alias: {err}"))
}

fn now_utc(conn: &Connection) -> String {
    conn.query_row("SELECT strftime('%Y-%m-%d %H:%M:%S', 'now')", [], |row| {
        row.get::<_, String>(0)
    })
    .unwrap_or_default()
}

/// Rebuild `web_manga_alias` dengan pencocokan konservatif yang sama dengan
/// `php-web/tools/build_aliases.php`.
pub fn build_aliases(conn: &mut Connection, options: &BuildAliasOptions) -> Result<Value, String> {
    if !db::table_exists(conn, "web_manga_detail") {
        return Err("tabel web_manga_detail belum ada".to_string());
    }
    ensure_alias_schema(conn)?;

    let now = now_utc(conn);
    let mut manual: BTreeMap<String, ManualEntry> = BTreeMap::new();
    if let Ok(mut stmt) = conn.prepare(
        "SELECT alias_slug, canonical_slug, source, updated_at \
         FROM web_manga_alias WHERE match_type = 'manual'",
    ) {
        if let Ok(rows) = stmt.query_map([], |row| {
            Ok((
                row.get::<_, Option<String>>(0)?.unwrap_or_default(),
                row.get::<_, Option<String>>(1)?.unwrap_or_default(),
                row.get::<_, Option<String>>(2)?.unwrap_or_default(),
                row.get::<_, Option<String>>(3)?.unwrap_or_default(),
            ))
        }) {
            for row in rows.flatten() {
                let alias = row.0.trim().to_string();
                let canonical = row.1.trim().to_string();
                if alias.is_empty() || canonical.is_empty() {
                    continue;
                }
                let source = normalize_source(&row.2).to_string();
                let source = if source.is_empty() {
                    source_from_slug(&alias, "").to_string()
                } else {
                    source
                };
                let updated = if row.3.trim().is_empty() {
                    now.clone()
                } else {
                    row.3.trim().to_string()
                };
                manual.insert(
                    alias,
                    ManualEntry {
                        canonical,
                        source,
                        updated_at: updated,
                    },
                );
            }
        }
    }

    let override_canonical = options.canonical.trim().to_string();
    let override_aliases: Vec<String> = options
        .aliases
        .iter()
        .map(|alias| alias.trim().to_string())
        .filter(|alias| !alias.is_empty())
        .collect();
    if !override_canonical.is_empty() && !override_aliases.is_empty() {
        let canonical_source = manual
            .get(&override_canonical)
            .map(|entry| entry.source.clone())
            .unwrap_or_else(|| source_from_slug(&override_canonical, "").to_string());
        manual.insert(
            override_canonical.clone(),
            ManualEntry {
                canonical: override_canonical.clone(),
                source: canonical_source,
                updated_at: now.clone(),
            },
        );
        for alias in override_aliases {
            manual.insert(
                alias.clone(),
                ManualEntry {
                    canonical: override_canonical.clone(),
                    source: source_from_slug(&alias, "").to_string(),
                    updated_at: now.clone(),
                },
            );
        }
    }

    if options.seed_enabled() && detail_exists(conn, "job-change-log") {
        for (alias, canonical, source) in [
            ("job-change-log", "job-change-log", "komiku"),
            ("cgbum~job-change-logcgbum", "job-change-log", "cgbum"),
            (
                "wurmz~manhwa/log-ganti-pekerjaan",
                "job-change-log",
                "wurmz",
            ),
        ] {
            manual
                .entry(alias.to_string())
                .or_insert_with(|| ManualEntry {
                    canonical: canonical.to_string(),
                    source: source.to_string(),
                    updated_at: now.clone(),
                });
        }
    }

    let has_alt = db::column_exists(conn, "web_manga_detail", "alt_title");
    let has_type = db::column_exists(conn, "web_manga_detail", "manga_type");
    let has_source = db::column_exists(conn, "web_manga_detail", "source");
    let sql = format!(
        "SELECT slug, title, metadata, {}, {}, {} FROM web_manga_detail",
        if has_alt { "alt_title" } else { "''" },
        if has_type { "manga_type" } else { "''" },
        if has_source { "source" } else { "''" },
    );
    let raw_rows: Vec<(String, String, String, String, String, String)> = {
        let mut stmt = conn
            .prepare(&sql)
            .map_err(|err| format!("siapkan query katalog alias: {err}"))?;
        let rows = stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, Option<String>>(0)?.unwrap_or_default(),
                    row.get::<_, Option<String>>(1)?.unwrap_or_default(),
                    row.get::<_, Option<String>>(2)?.unwrap_or_default(),
                    row.get::<_, Option<String>>(3)?.unwrap_or_default(),
                    row.get::<_, Option<String>>(4)?.unwrap_or_default(),
                    row.get::<_, Option<String>>(5)?.unwrap_or_default(),
                ))
            })
            .map_err(|err| format!("query katalog alias: {err}"))?;
        rows.flatten().collect()
    };

    let mut chapter_stmt = conn
        .prepare("SELECT chapters FROM web_manga_detail WHERE slug = ? LIMIT 1")
        .map_err(|err| format!("siapkan query chapter alias: {err}"))?;
    let mut items: Vec<AliasItem> = Vec::with_capacity(raw_rows.len());
    let mut index_by_slug: BTreeMap<String, usize> = BTreeMap::new();
    for (slug, title, metadata_raw, alt_title, manga_type, row_source) in raw_rows {
        if slug.is_empty() {
            continue;
        }
        let metadata = db::parse_metadata(&metadata_raw);
        let meta_type = type_from_row(&slug, &manga_type, &metadata);
        let source = {
            let normalized = normalize_source(&row_source);
            if normalized.is_empty() {
                source_from_slug(&slug, "").to_string()
            } else {
                normalized.to_string()
            }
        };
        let mut count: i64 = -1;
        let mut from_meta = false;
        if let Some(raw) = metadata.get("_chapter_count") {
            if let Ok(value) = raw.trim().parse::<f64>() {
                if value.is_finite() {
                    count = value as i64;
                    from_meta = true;
                }
            }
        }
        if !from_meta {
            let raw_chapters: Option<String> = chapter_stmt
                .query_row(params![slug], |row| row.get::<_, String>(0))
                .optional()
                .ok()
                .flatten();
            if let Some(raw_chapters) = raw_chapters {
                if let Ok(decoded) = serde_json::from_str::<Value>(&raw_chapters) {
                    match decoded {
                        Value::Array(entries) => count = entries.len() as i64,
                        Value::Object(entries) => count = entries.len() as i64,
                        _ => {}
                    }
                }
            }
        }
        let title_norm = norm_name(&title);
        let mut names: Vec<(String, &'static str)> = Vec::new();
        if !title_norm.is_empty() {
            names.push((title_norm.clone(), "title"));
        }
        let mut alt_raw = alt_title.trim().to_string();
        if alt_raw.is_empty() {
            alt_raw = metadata
                .get("Judul Alternatif:")
                .or_else(|| metadata.get("Judul alternatif:"))
                .cloned()
                .unwrap_or_default();
        }
        for alt in RE_ALT_SPLIT.split(&alt_raw) {
            let norm = norm_name(alt);
            if !norm.is_empty()
                && compact_name(&norm).len() >= 3
                && !names.iter().any(|(existing, _)| existing == &norm)
            {
                names.push((norm, "alt"));
            }
        }
        let tokens = alias_tokens(&names);
        let authors = alias_authors(&metadata);
        let base = slug_base(&slug);
        let index = items.len();
        items.push(AliasItem {
            slug: slug.clone(),
            source,
            manga_type: meta_type,
            count,
            names,
            title_norm,
            tokens,
            authors,
            slug_base: base,
        });
        index_by_slug.insert(slug, index);
    }
    drop(chapter_stmt);

    let n = items.len();
    let mut uf = AliasUnionFind::new(n);
    let mut stats = serde_json::Map::new();
    for key in [
        "exact_title",
        "exact_alt",
        "slug_base",
        "author_title",
        "manual_union",
        "exact_ambiguous",
    ] {
        stats.insert(key.to_string(), json!(0));
    }
    let bump = |stats: &mut serde_json::Map<String, Value>, key: &str| {
        let next = stats.get(key).and_then(Value::as_i64).unwrap_or(0) + 1;
        stats.insert(key.to_string(), json!(next));
    };

    // 1. Nama persis (judul/alternatif). Judul identik boleh digabung walau
    // author/tipe/sumber sama selama jumlah chapter dekat; nama alternatif
    // tetap memakai aturan ketat.
    let mut name_index: HashMap<String, Vec<(usize, &'static str)>> = HashMap::new();
    let mut name_order: Vec<String> = Vec::new();
    for (index, item) in items.iter().enumerate() {
        for (name, kind) in &item.names {
            if !name_index.contains_key(name) {
                name_order.push(name.clone());
                name_index.insert(name.clone(), Vec::new());
            }
            if let Some(entries) = name_index.get_mut(name) {
                entries.push((index, *kind));
            }
        }
    }
    let mut edges: Vec<(u8, usize, usize, usize)> = Vec::new();
    for name in &name_order {
        let Some(entries) = name_index.get(name) else {
            continue;
        };
        if entries.len() < 2 {
            continue;
        }
        let mut by_source: BTreeMap<&str, usize> = BTreeMap::new();
        for (index, _) in entries {
            *by_source.entry(items[*index].source.as_str()).or_insert(0) += 1;
        }
        if by_source.values().any(|count| *count > 1) {
            bump(&mut stats, "exact_ambiguous");
        }
        let compact_len = compact_name(name).len();
        for a in 0..entries.len() {
            for b in (a + 1)..entries.len() {
                let (ia, ka) = entries[a];
                let (ib, kb) = entries[b];
                let rank = if ka == "title" && kb == "title" {
                    0u8
                } else if ka == "title" || kb == "title" {
                    1
                } else {
                    2
                };
                if rank != 0 {
                    if items[ia].source == items[ib].source {
                        continue;
                    }
                    if items[ia].manga_type != items[ib].manga_type {
                        continue;
                    }
                }
                edges.push((rank, compact_len, ia, ib));
            }
        }
    }
    edges.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| b.1.cmp(&a.1)));
    for (rank, _, ia, ib) in edges {
        let can = if rank == 0 {
            can_union_title(&mut uf, &items, ia, ib)
        } else {
            can_union(&mut uf, &items, ia, ib)
        };
        if can {
            uf.union(ia, ib);
            bump(
                &mut stats,
                if rank == 0 {
                    "exact_title"
                } else {
                    "exact_alt"
                },
            );
        }
    }
    drop(name_index);

    // 2. Slug base persis dan unik per sumber.
    let mut slug_index: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    for (index, item) in items.iter().enumerate() {
        if !item.slug_base.is_empty() && item.slug_base.len() >= 4 {
            slug_index
                .entry(item.slug_base.clone())
                .or_default()
                .push(index);
        }
    }
    for list in slug_index.values() {
        if list.len() < 2 {
            continue;
        }
        let mut by_source: BTreeMap<&str, usize> = BTreeMap::new();
        for index in list {
            *by_source.entry(items[*index].source.as_str()).or_insert(0) += 1;
        }
        if by_source.values().any(|count| *count > 1) {
            continue;
        }
        for a in 0..list.len() {
            for b in (a + 1)..list.len() {
                let ia = list[a];
                let ib = list[b];
                if items[ia].source == items[ib].source
                    || items[ia].manga_type != items[ib].manga_type
                {
                    continue;
                }
                if can_union(&mut uf, &items, ia, ib) {
                    uf.union(ia, ib);
                    bump(&mut stats, "slug_base");
                }
            }
        }
    }
    drop(slug_index);

    // 3. Author sama + jumlah chapter persis + token judul mirip (>=0.8).
    let mut author_index: HashMap<String, Vec<usize>> = HashMap::new();
    let mut author_order: Vec<String> = Vec::new();
    for (index, item) in items.iter().enumerate() {
        for author in &item.authors {
            if !author_index.contains_key(author) {
                author_order.push(author.clone());
                author_index.insert(author.clone(), Vec::new());
            }
            if let Some(entries) = author_index.get_mut(author) {
                entries.push(index);
            }
        }
    }
    let mut pair_index: HashMap<(usize, usize), usize> = HashMap::new();
    let mut pair_list: Vec<(f64, usize, usize)> = Vec::new();
    for author in &author_order {
        let Some(list) = author_index.get(author) else {
            continue;
        };
        if list.len() < 2 || list.len() > 60 {
            continue;
        }
        for a in 0..list.len() {
            for b in (a + 1)..list.len() {
                let ia = list[a];
                let ib = list[b];
                if items[ia].source == items[ib].source
                    || items[ia].manga_type != items[ib].manga_type
                {
                    continue;
                }
                if items[ia].count < 0 || items[ia].count != items[ib].count {
                    continue;
                }
                let inter = items[ia]
                    .tokens
                    .iter()
                    .filter(|token| items[ib].tokens.contains(token))
                    .count();
                if inter < 2 {
                    continue;
                }
                let mut all: HashSet<&str> = HashSet::new();
                all.extend(items[ia].tokens.iter().map(String::as_str));
                all.extend(items[ib].tokens.iter().map(String::as_str));
                let union_count = all.len();
                let jaccard = if union_count > 0 {
                    inter as f64 / union_count as f64
                } else {
                    0.0
                };
                if jaccard < 0.8 {
                    continue;
                }
                let key = if ia < ib { (ia, ib) } else { (ib, ia) };
                match pair_index.get(&key) {
                    Some(&position) => {
                        if pair_list[position].0 < jaccard {
                            pair_list[position].0 = jaccard;
                        }
                    }
                    None => {
                        pair_index.insert(key, pair_list.len());
                        pair_list.push((jaccard, key.0, key.1));
                    }
                }
            }
        }
    }
    pair_list.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(Ordering::Equal));
    for (_, ia, ib) in pair_list {
        if can_union(&mut uf, &items, ia, ib) {
            uf.union(ia, ib);
            bump(&mut stats, "author_title");
        }
    }
    drop(author_index);

    // 4. Override manual: paksa gabung bila kedua slug ada di katalog.
    let mut manual_terminal: BTreeMap<String, String> = BTreeMap::new();
    for (alias, entry) in &manual {
        let mut target = entry.canonical.clone();
        let mut seen: HashSet<String> = HashSet::new();
        seen.insert(alias.clone());
        for _ in 0..4 {
            let Some(next_entry) = manual.get(&target) else {
                break;
            };
            if next_entry.canonical == target {
                break;
            }
            let next = next_entry.canonical.clone();
            if !seen.insert(next.clone()) {
                break;
            }
            target = next;
        }
        manual_terminal.insert(alias.clone(), target.clone());
        if alias == &target {
            continue;
        }
        if let (Some(&alias_index), Some(&target_index)) =
            (index_by_slug.get(alias), index_by_slug.get(&target))
        {
            uf.force_union(alias_index, target_index);
            bump(&mut stats, "manual_union");
        }
    }

    // 5. Tentukan kanonik tiap grup.
    let mut groups: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for index in 0..n {
        let root = uf.find(index);
        groups.entry(root).or_default().push(index);
    }
    let mut votes: BTreeMap<usize, BTreeMap<String, i64>> = BTreeMap::new();
    for (alias, entry) in &manual {
        let target = manual_terminal
            .get(alias)
            .cloned()
            .unwrap_or_else(|| entry.canonical.clone());
        let (Some(&alias_index), Some(&target_index)) =
            (index_by_slug.get(alias), index_by_slug.get(&target))
        else {
            continue;
        };
        let ra = uf.find(alias_index);
        let rt = uf.find(target_index);
        if ra == rt {
            *votes.entry(ra).or_default().entry(target).or_insert(0) += 1;
        }
    }
    let mut row_map: BTreeMap<String, AliasRow> = BTreeMap::new();
    let mut canonical_by_slug: BTreeMap<String, String> = BTreeMap::new();
    let mut group_stats: Vec<usize> = Vec::new();
    for (root, member_indexes) in &groups {
        let canonical_slug = if let Some(vote_map) = votes.get(root).filter(|map| !map.is_empty()) {
            let mut candidates: Vec<&String> = vote_map.keys().collect();
            candidates.sort_by(|a, b| {
                let va = vote_map.get(*a).copied().unwrap_or(0);
                let vb = vote_map.get(*b).copied().unwrap_or(0);
                vb.cmp(&va).then_with(|| {
                    let ia = index_by_slug.get(*a).copied().unwrap_or(0);
                    let ib = index_by_slug.get(*b).copied().unwrap_or(0);
                    compare_members(ia, ib, &items)
                })
            });
            candidates
                .first()
                .map(|value| (*value).clone())
                .unwrap_or_default()
        } else {
            let mut sorted = member_indexes.clone();
            sorted.sort_by(|a, b| compare_members(*a, *b, &items));
            sorted
                .first()
                .map(|index| items[*index].slug.clone())
                .unwrap_or_default()
        };
        let canonical_index = index_by_slug.get(&canonical_slug).copied();
        let canonical_item = canonical_index.map(|index| &items[index]);
        for &member_index in member_indexes {
            let item = &items[member_index];
            let slug = item.slug.clone();
            canonical_by_slug.insert(slug.clone(), canonical_slug.clone());
            let match_type: &'static str = if slug == canonical_slug {
                "self"
            } else if let Some(canonical_item) = canonical_item {
                if !item.title_norm.is_empty() && item.title_norm == canonical_item.title_norm {
                    "exact_title"
                } else if item.names.iter().any(|(name, _)| {
                    canonical_item
                        .names
                        .iter()
                        .any(|(canonical_name, _)| canonical_name == name)
                }) {
                    "exact_alt"
                } else if !item.slug_base.is_empty()
                    && item.slug_base.len() >= 4
                    && item.slug_base == canonical_item.slug_base
                {
                    "slug_base"
                } else if !item.authors.is_empty()
                    && item
                        .authors
                        .iter()
                        .any(|author| canonical_item.authors.contains(author))
                {
                    "author_title"
                } else {
                    "auto"
                }
            } else {
                "auto"
            };
            row_map.insert(
                slug.clone(),
                AliasRow {
                    alias_slug: slug,
                    canonical_slug: canonical_slug.clone(),
                    source: item.source.clone(),
                    match_type,
                    updated_at: now.clone(),
                },
            );
        }
        group_stats.push(member_indexes.len());
    }

    // 6. Overlay manual (termasuk alias yang belum ada di katalog) agar bertahan.
    for (alias, entry) in &manual {
        let mut canonical = manual_terminal
            .get(alias)
            .cloned()
            .unwrap_or_else(|| entry.canonical.clone());
        if let Some(existing) = canonical_by_slug.get(alias) {
            canonical = existing.clone();
        }
        let source = normalize_source(&entry.source);
        let source = if source.is_empty() {
            source_from_slug(alias, "").to_string()
        } else {
            source.to_string()
        };
        let updated_at = if entry.updated_at.trim().is_empty() {
            now.clone()
        } else {
            entry.updated_at.trim().to_string()
        };
        row_map.insert(
            alias.clone(),
            AliasRow {
                alias_slug: alias.clone(),
                canonical_slug: canonical,
                source,
                match_type: "manual",
                updated_at,
            },
        );
    }

    let rows: Vec<AliasRow> = row_map.into_values().collect();
    {
        let tx = conn
            .transaction()
            .map_err(|err| format!("gagal membuka transaksi alias: {err}"))?;
        tx.execute("DELETE FROM web_manga_alias", [])
            .map_err(|err| format!("gagal menghapus alias lama: {err}"))?;
        {
            let mut stmt = tx
                .prepare(
                    "INSERT INTO web_manga_alias \
                     (alias_slug, canonical_slug, source, match_type, updated_at) \
                     VALUES (?, ?, ?, ?, ?)",
                )
                .map_err(|err| format!("siapkan insert alias: {err}"))?;
            for row in &rows {
                stmt.execute(params![
                    row.alias_slug,
                    row.canonical_slug,
                    row.source,
                    row.match_type,
                    row.updated_at
                ])
                .map_err(|err| format!("gagal menyimpan alias {}: {err}", row.alias_slug))?;
            }
        }
        tx.commit()
            .map_err(|err| format!("gagal commit alias: {err}"))?;
    }
    db::invalidate_search_cache();

    let mut multi_groups = 0usize;
    let mut merged_rows = 0usize;
    for size in &group_stats {
        if *size > 1 {
            multi_groups += 1;
            merged_rows += size - 1;
        }
    }
    let mut stats_value = serde_json::Map::new();
    for key in [
        "exact_title",
        "exact_alt",
        "slug_base",
        "author_title",
        "manual_union",
        "exact_ambiguous",
    ] {
        stats_value.insert(key.to_string(), stats.get(key).cloned().unwrap_or(json!(0)));
    }
    Ok(json!({
        "ok": true,
        "rows": rows.len(),
        "groups": group_stats.len(),
        "multi_groups": multi_groups,
        "merged_rows": merged_rows,
        "manual": manual.len(),
        "stats": Value::Object(stats_value),
    }))
}

/// Buka database aktif lalu jalankan [`build_aliases`].
pub fn rebuild_aliases(options: &BuildAliasOptions) -> Result<Value, String> {
    let mut conn = db::open().map_err(|err| format!("gagal membuka database: {err}"))?;
    build_aliases(&mut conn, options)
}

/// Bangun tabel alias saat startup hanya jika ada baris katalog yang belum
/// punya entri alias. Katalog lama tetap mendapat rute kanonik tanpa langkah
/// manual, sementara startup berikutnya tidak mengulang rebuild.
pub fn ensure_built() -> Result<Option<Value>, String> {
    let conn = db::open().map_err(|err| format!("gagal membuka database: {err}"))?;
    if !db::table_exists(&conn, "web_manga_detail") {
        return Ok(None);
    }
    let needs_build = if !db::table_exists(&conn, "web_manga_alias") {
        true
    } else {
        conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM web_manga_detail m \
             LEFT JOIN web_manga_alias a ON a.alias_slug = m.slug \
             WHERE a.alias_slug IS NULL)",
            [],
            |row| row.get::<_, i64>(0),
        )
        .map(|flag| flag != 0)
        .unwrap_or(false)
    };
    if !needs_build {
        return Ok(None);
    }
    drop(conn);
    rebuild_aliases(&BuildAliasOptions::default()).map(Some)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::path::PathBuf;

    fn temp_db(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "toonamora-alias-test-{tag}-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir.join("play.db")
    }

    fn seed_db(conn: &Connection) {
        let chapters = json!([
            {
                "num": 60.0,
                "url": "https://komiku.org/x-chapter-60/",
                "label": "Chapter 60",
                "date": ""
            }
        ]);
        let encoded = crate::models::encode_chapters(&decode_chapters(&chapters.to_string()));
        for (slug, title, source, manga_type, chapter_count) in [
            ("job-change-log", "Job Change Log", "komiku", "Manhwa", 60),
            (
                "cgbum~job-change-logcgbum",
                "Job Change Log CGBUM",
                "cgbum",
                "Manhwa",
                60,
            ),
            (
                "wurmz~manhwa/log-ganti-pekerjaan",
                "Job Switch Log",
                "wurmz",
                "Manhwa",
                60,
            ),
        ] {
            conn.execute(
                "INSERT INTO web_manga_detail
                    (slug, title, cover, desc, genres, chapters, metadata, source, manga_type)
                 VALUES (?, ?, '', '', '[\"Action\"]', ?, ?, ?, ?)",
                params![
                    slug,
                    title,
                    encoded,
                    json!({"Tipe:": manga_type, "_chapter_count": chapter_count}).to_string(),
                    source,
                    manga_type
                ],
            )
            .unwrap();
        }
        for (alias, canonical, source) in [
            ("job-change-log", "job-change-log", "komiku"),
            ("cgbum~job-change-logcgbum", "job-change-log", "cgbum"),
            (
                "wurmz~manhwa/log-ganti-pekerjaan",
                "job-change-log",
                "wurmz",
            ),
        ] {
            conn.execute(
                "INSERT INTO web_manga_alias (alias_slug, canonical_slug, source, match_type)
                 VALUES (?, ?, ?, 'auto')",
                params![alias, canonical, source],
            )
            .unwrap();
        }
    }

    #[test]
    fn normalizes_type_and_source() {
        assert_eq!(normalize_type("Manhwa"), "manhwa");
        assert_eq!(normalize_type("Manga Manhua"), "manhua");
        assert_eq!(normalize_type(""), "manga");
        assert_eq!(normalize_source(" Wurmz "), "wurmz");
        assert_eq!(normalize_source("lain"), "");
        assert_eq!(source_label("cgbum"), "CGBUM");
        assert_eq!(source_label(""), "Komiku");
        assert_eq!(type_label("manhua"), "Manhua");
        assert!(is_valid_type("Manhwa"));
        assert!(!is_valid_type("comic"));
    }

    #[test]
    fn canonical_condition_without_alias_table_is_always_true() {
        let path = temp_db("no-alias");
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch("CREATE TABLE web_manga_detail (slug TEXT PRIMARY KEY);")
            .unwrap();
        assert_eq!(canonical_condition(&conn, "m"), "1 = 1");
    }

    #[test]
    fn resolves_aliases_and_selects_sources() {
        let path = temp_db("resolve");
        let conn = db::init_at(&path).unwrap();
        seed_db(&conn);
        assert_eq!(
            resolve(&conn, "cgbum~job-change-logcgbum"),
            "job-change-log"
        );
        assert_eq!(
            resolve(&conn, "wurmz~manhwa/log-ganti-pekerjaan"),
            "job-change-log"
        );

        let selection = selection_for_request(&conn, "wurmz~manhwa/log-ganti-pekerjaan", "");
        assert_eq!(selection.canonical, "job-change-log");
        assert_eq!(selection.slug, "wurmz~manhwa/log-ganti-pekerjaan");
        assert_eq!(selection.source, "wurmz");
        assert_eq!(selection.primary_source, "komiku");
        assert_eq!(selection.canonical_type, "manhwa");
        assert_eq!(selection.source_found, true);
        assert_eq!(selection.members.len(), 3);

        let default = selection_for_request(&conn, "job-change-log", "");
        assert_eq!(default.slug, "job-change-log");
        assert_eq!(default.source, "komiku");
        assert_eq!(default.canonical_type, "manhwa");

        let cgbum = selection_for_request(&conn, "job-change-log", "cgbum");
        assert_eq!(cgbum.slug, "cgbum~job-change-logcgbum");
        assert_eq!(cgbum.source, "cgbum");
        assert_eq!(cgbum.primary_source, "komiku");

        conn.execute(
            "INSERT INTO web_manga_detail
                (slug, title, cover, desc, genres, chapters, metadata, source, manga_type)
             VALUES ('solo-only', 'Solo Only', '', '', '[]', '[]', '{}', 'komiku', 'Manga')",
            [],
        )
        .unwrap();
        let missing = selection_for_request(&conn, "solo-only", "wurmz");
        assert_eq!(missing.slug, "solo-only");
        assert_eq!(missing.source, "komiku");
        assert!(!missing.source_found);
        assert_eq!(
            selection_for_request(&conn, "job-change-log", "wurmz")
                .source_options()
                .len(),
            3
        );
    }

    #[test]
    fn canonical_path_and_query_helpers() {
        assert_eq!(
            canonical_path_for_type("job-change-log", "manhwa"),
            "/manhwa/job-change-log"
        );
        assert_eq!(
            canonical_path_for_type("wurmz~manhwa/log ganti", "manhwa"),
            "/manhwa/wurmz~manhwa%2Flog%20ganti"
        );
        assert_eq!(source_query("wurmz", "komiku"), Some("wurmz"));
        assert_eq!(source_query("komiku", "komiku"), None);
        let query = parse_query_map(Some("utm=1&sumber=wurmz&a=2"));
        assert_eq!(query_value(&query, "sumber"), Some("wurmz"));
        let removed = redirect_query(&query, &[], &["sumber"]);
        assert_eq!(
            path_with_query("/manhwa/x", &removed),
            "/manhwa/x?utm=1&a=2"
        );
        let replaced = redirect_query(&query, &[("sumber", "wurmz".to_string())], &["sumber"]);
        assert_eq!(
            path_with_query("/manhwa/x", &replaced),
            "/manhwa/x?utm=1&a=2&sumber=wurmz"
        );
    }

    #[test]
    fn normalizes_alias_names_and_slug_bases() {
        assert_eq!(norm_name("  Baca Komik Café & Œuvre! "), "cafe and oeuvre");
        assert_eq!(norm_name("Judul — Alternatif"), "judul alternatif");
        assert_eq!(compact_name("job change log"), "jobchangelog");
        assert_eq!(slug_base("cgbum~job-change-logcgbum"), "job-change-log");
        assert_eq!(
            slug_base("wurmz~manhwa/log-ganti-pekerjaan"),
            "log-ganti-pekerjaan"
        );
        assert_eq!(slug_base("wurmz~manhwa"), "");
        assert_eq!(slug_base("job-change-log"), "job-change-log");
    }

    #[test]
    fn build_aliases_merges_seed_and_preserves_manual() {
        let path = temp_db("build-seed");
        let mut conn = db::init_at(&path).unwrap();
        seed_db(&conn);
        conn.execute(
            "INSERT INTO web_manga_alias (alias_slug, canonical_slug, source, match_type)
             VALUES ('legacy~x', 'job-change-log', '', 'manual')",
            [],
        )
        .unwrap();
        let result = build_aliases(&mut conn, &BuildAliasOptions::default()).unwrap();
        assert_eq!(result["ok"], json!(true));
        assert_eq!(result["rows"], json!(4));
        assert_eq!(result["groups"], json!(1));
        assert_eq!(result["multi_groups"], json!(1));
        assert_eq!(result["merged_rows"], json!(2));
        assert_eq!(result["manual"], json!(4));
        assert_eq!(result["stats"]["slug_base"], json!(1));

        let canonical: String = conn
            .query_row(
                "SELECT canonical_slug FROM web_manga_alias WHERE alias_slug='wurmz~manhwa/log-ganti-pekerjaan'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(canonical, "job-change-log");
        let (manual_count, legacy_canonical, legacy_source): (i64, String, String) = conn
            .query_row(
                "SELECT (SELECT COUNT(*) FROM web_manga_alias WHERE match_type='manual'),
                        (SELECT canonical_slug FROM web_manga_alias WHERE alias_slug='legacy~x'),
                        (SELECT source FROM web_manga_alias WHERE alias_slug='legacy~x')",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(manual_count, 4);
        assert_eq!(legacy_canonical, "job-change-log");
        assert_eq!(legacy_source, "komiku");
        assert_eq!(
            resolve(&conn, "wurmz~manhwa/log-ganti-pekerjaan"),
            "job-change-log"
        );
    }

    #[test]
    fn build_aliases_without_seed_stays_conservative() {
        let path = temp_db("build-noseed");
        let mut conn = db::init_at(&path).unwrap();
        seed_db(&conn);
        conn.execute("DELETE FROM web_manga_alias", []).unwrap();
        let options = BuildAliasOptions {
            no_seed: true,
            ..BuildAliasOptions::default()
        };
        let result = build_aliases(&mut conn, &options).unwrap();
        assert_eq!(result["rows"], json!(3));
        assert_eq!(result["groups"], json!(2));
        assert_eq!(result["multi_groups"], json!(1));
        assert_eq!(result["merged_rows"], json!(1));
        assert_eq!(result["manual"], json!(0));
        assert_eq!(result["stats"]["slug_base"], json!(1));
        let (cgbum_canonical, wurmz_canonical, cgbum_match): (String, String, String) = conn
            .query_row(
                "SELECT
                    (SELECT canonical_slug FROM web_manga_alias WHERE alias_slug='cgbum~job-change-logcgbum'),
                    (SELECT canonical_slug FROM web_manga_alias WHERE alias_slug='wurmz~manhwa/log-ganti-pekerjaan'),
                    (SELECT match_type FROM web_manga_alias WHERE alias_slug='cgbum~job-change-logcgbum')",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(cgbum_canonical, "job-change-log");
        assert_eq!(wurmz_canonical, "wurmz~manhwa/log-ganti-pekerjaan");
        assert_eq!(cgbum_match, "slug_base");
    }

    #[test]
    fn build_aliases_matches_author_and_title_tokens() {
        let path = temp_db("build-author");
        let mut conn = db::init_at(&path).unwrap();
        let chapters = json!([]).to_string();
        for (slug, title, source, author) in [
            ("solo-leveling", "Solo Leveling", "komiku", "Chugong"),
            (
                "wurmz~manga/leveling-solo",
                "Leveling Solo",
                "wurmz",
                "Chugong",
            ),
        ] {
            conn.execute(
                "INSERT INTO web_manga_detail
                    (slug, title, cover, desc, genres, chapters, metadata, source, manga_type)
                 VALUES (?, ?, '', '', '[]', ?, ?, ?, 'Manhwa')",
                params![
                    slug,
                    title,
                    chapters,
                    json!({"Tipe:": "Manhwa", "_chapter_count": 10, "Author:": author}).to_string(),
                    source
                ],
            )
            .unwrap();
        }
        let options = BuildAliasOptions {
            no_seed: true,
            ..BuildAliasOptions::default()
        };
        let result = build_aliases(&mut conn, &options).unwrap();
        assert_eq!(result["stats"]["author_title"], json!(1));
        let (canonical, match_type): (String, String) = conn
            .query_row(
                "SELECT canonical_slug, match_type FROM web_manga_alias
                 WHERE alias_slug='wurmz~manga/leveling-solo'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(canonical, "solo-leveling");
        assert_eq!(match_type, "author_title");
    }

    #[test]
    fn build_aliases_relaxes_exact_title_across_sources_and_types() {
        let path = temp_db("build-title-relaxed");
        let mut conn = db::init_at(&path).unwrap();
        let chapters = json!([]).to_string();
        for (slug, source, manga_type, count, author) in [
            ("one-piece", "komiku", "Manga", 1000, "Eiichiro Oda"),
            (
                "cgbum~one-piececgbum",
                "cgbum",
                "Manhwa",
                1010,
                "Oda Eiichiro",
            ),
            (
                "wurmz~manga/one-piece",
                "wurmz",
                "Manga",
                1005,
                "Eiichiro Oda",
            ),
            (
                "wurmz~manga/one-piece-xv1",
                "wurmz",
                "Manga",
                1008,
                "Eiichiro Oda",
            ),
            ("one-piece-short", "komiku", "Manga", 10, "Lain"),
        ] {
            conn.execute(
                "INSERT INTO web_manga_detail
                    (slug, title, cover, desc, genres, chapters, metadata, source, manga_type)
                 VALUES (?, 'One Piece', '', '', '[]', ?, ?, ?, ?)",
                params![
                    slug,
                    chapters,
                    json!({"Tipe:": manga_type, "_chapter_count": count, "Author:": author})
                        .to_string(),
                    source,
                    manga_type
                ],
            )
            .unwrap();
        }
        let options = BuildAliasOptions {
            no_seed: true,
            ..BuildAliasOptions::default()
        };
        let result = build_aliases(&mut conn, &options).unwrap();
        assert_eq!(result["rows"], json!(5));
        assert_eq!(result["groups"], json!(2));
        assert_eq!(result["multi_groups"], json!(1));
        assert_eq!(result["merged_rows"], json!(3));
        assert_eq!(result["stats"]["exact_title"], json!(3));
        for alias in [
            "cgbum~one-piececgbum",
            "wurmz~manga/one-piece",
            "wurmz~manga/one-piece-xv1",
        ] {
            assert_eq!(resolve(&conn, alias), "one-piece");
        }
        assert_eq!(resolve(&conn, "one-piece-short"), "one-piece-short");
        let members = selection_for_request(&conn, "one-piece", "").members;
        assert_eq!(members.len(), 3);
    }
}
