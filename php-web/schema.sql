-- Skema MySQL/MariaDB untuk web reader ToonAmora.
-- Importer katalog membuat/menyelaraskan tabel ini secara otomatis.

CREATE TABLE IF NOT EXISTS web_manga_detail (
  slug VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  title TEXT NULL,
  cover TEXT NULL,
  `desc` LONGTEXT NULL,
  genres LONGTEXT NULL,
  chapters LONGTEXT NULL,
  metadata LONGTEXT NULL,
  cached_at DATETIME NULL DEFAULT NULL,
  source VARCHAR(32) NOT NULL DEFAULT 'komiku',
  external_url VARCHAR(768) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT '',
  manga_type VARCHAR(64) NOT NULL DEFAULT 'manga',
  latest_date CHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '0000-00-00',
  status_lower VARCHAR(160) NOT NULL DEFAULT '',
  alt_title TEXT NULL,
  full_color TINYINT NOT NULL DEFAULT 0,
  updated_at DATETIME NULL DEFAULT NULL,
  PRIMARY KEY (slug),
  KEY idx_web_manga_detail_source (source),
  KEY idx_web_manga_latest (latest_date, slug),
  KEY idx_web_manga_type_date (manga_type, latest_date, slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC;

CREATE TABLE IF NOT EXISTS web_manga_alias (
  alias_slug VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  canonical_slug VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  source VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  match_type VARCHAR(24) NOT NULL DEFAULT 'auto',
  updated_at DATETIME NULL DEFAULT NULL,
  PRIMARY KEY (alias_slug),
  KEY idx_web_manga_alias_canonical (canonical_slug, source),
  KEY idx_web_manga_alias_source (source)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC;

CREATE TABLE IF NOT EXISTS web_manga_genres (
  slug VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  genre VARCHAR(191) NOT NULL,
  `key` VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  latest_date CHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '0000-00-00',
  PRIMARY KEY (slug, `key`),
  KEY idx_web_manga_genres_key (`key`, latest_date, slug),
  KEY idx_web_manga_genres_genre (genre)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC;

CREATE TABLE IF NOT EXISTS web_chapter_pages (
  chapter_url VARCHAR(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  title TEXT NULL,
  pages LONGTEXT NULL,
  cached_at DATETIME NULL DEFAULT NULL,
  PRIMARY KEY (chapter_url)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC;

CREATE TABLE IF NOT EXISTS web_home_cache (
  id VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  data LONGTEXT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS web_genre_counts (
  slug VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  count INT NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS catalog_sync_state (
  source VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  slug VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  url VARCHAR(768) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT '',
  status VARCHAR(16) NOT NULL,
  error TEXT NULL,
  updated_at VARCHAR(40) NOT NULL,
  PRIMARY KEY (source, slug),
  KEY idx_catalog_sync_status (source, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC;

CREATE TABLE IF NOT EXISTS web_catalog_index (
  id TINYINT NOT NULL,
  version INT NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS offline_downloads (
  chapter_url VARCHAR(512) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  manga_slug VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL DEFAULT '',
  manga_title TEXT NULL,
  chapter_title TEXT NULL,
  cover TEXT NULL,
  page_count INT NOT NULL DEFAULT 0,
  dir TEXT NULL,
  created_at VARCHAR(40) NOT NULL,
  PRIMARY KEY (chapter_url)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC;

CREATE TABLE IF NOT EXISTS web_push_subscriptions (
  fid VARCHAR(512) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  topics LONGTEXT NOT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (fid),
  KEY idx_web_push_updated (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS web_push_nonces (
  nonce VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  seen_at BIGINT NOT NULL,
  PRIMARY KEY (nonce),
  KEY idx_web_push_nonce_seen (seen_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
