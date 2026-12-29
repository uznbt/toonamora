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

CREATE TABLE IF NOT EXISTS web_mal_accounts (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  mal_user_id BIGINT NOT NULL,
  mal_username VARCHAR(191) NOT NULL DEFAULT '',
  access_token_enc TEXT NOT NULL,
  refresh_token_enc TEXT NOT NULL,
  expires_at BIGINT NOT NULL DEFAULT 0,
  needs_reauth TINYINT NOT NULL DEFAULT 0,
  connected_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  last_sync_at BIGINT NULL DEFAULT NULL,
  last_sync_error VARCHAR(255) NULL DEFAULT NULL,
  PRIMARY KEY (user_id),
  KEY idx_web_mal_accounts_mal (mal_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC;

CREATE TABLE IF NOT EXISTS web_mal_oauth_states (
  state_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  code_verifier VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  PRIMARY KEY (state_hash),
  KEY idx_web_mal_states_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC;

CREATE TABLE IF NOT EXISTS web_mal_mappings (
  slug VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  mal_manga_id INT NOT NULL DEFAULT 0,
  mal_title VARCHAR(512) NULL DEFAULT NULL,
  matched_title VARCHAR(512) NULL DEFAULT NULL,
  score DECIMAL(5,4) NOT NULL DEFAULT 0,
  num_chapters INT NOT NULL DEFAULT 0,
  mapping_status VARCHAR(24) NOT NULL DEFAULT '',
  candidates_json MEDIUMTEXT NULL,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (slug),
  KEY idx_web_mal_mappings_id (mal_manga_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC;

CREATE TABLE IF NOT EXISTS web_mal_sync_state (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  slug VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  mal_manga_id INT NOT NULL DEFAULT 0,
  last_progress INT NOT NULL DEFAULT 0,
  last_status VARCHAR(24) NOT NULL DEFAULT '',
  local_title VARCHAR(512) NULL DEFAULT NULL,
  last_result VARCHAR(24) NOT NULL DEFAULT '',
  last_reason VARCHAR(64) NOT NULL DEFAULT '',
  bookmarked TINYINT NOT NULL DEFAULT 0,
  imported_progress INT NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (user_id, slug),
  KEY idx_web_mal_sync_mal (user_id, mal_manga_id)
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
