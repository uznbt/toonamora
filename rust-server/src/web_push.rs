//! Web push subscriptions for the public website.
//!
//! Browsers register a Firebase Installation ID (FID) together with the topics
//! they want. The workflows read this list with a signed admin request and
//! send FCM messages per FID. Keeping the store in its own SQLite file keeps
//! the catalog container untouched.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::http::HeaderMap;
use base64::Engine as _;
use ring::signature::{ED25519, UnparsedPublicKey};
use rusqlite::{Connection, params};
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::util;

/// Public half of the Ed25519 key whose private half lives in the GitHub
/// Actions secret `PUSH_API_PRIVATE_KEY`. The workflow signs its admin
/// requests with it; the matching public key is safe to publish.
const ADMIN_PUBLIC_KEY_B64: &str = "uHNhd0f7dnhdPgztxRy//e0VKOetdqKxJwOeQkalZeo=";
const ADMIN_PUBLIC_KEY_ENV: &str = "TOONAMORA_PUSH_PUBLIC_KEY";

const TIMESTAMP_HEADER: &str = "x-toonamora-timestamp";
const NONCE_HEADER: &str = "x-toonamora-nonce";
const SIGNATURE_HEADER: &str = "x-toonamora-signature";

const MIN_FID_LEN: usize = 16;
const MAX_FID_LEN: usize = 512;
const MAX_TOPICS: usize = 400;
const MAX_PRUNE_FIDS: usize = 2000;
const MAX_CLOCK_SKEW_SECS: u64 = 300;
const NONCE_TTL_SECS: u64 = 600;

pub const RELEASE_TOPIC: &str = "toonamora-release";
pub const NEW_SERIES_TOPIC: &str = "toonamora-new-series";

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Subscription {
    pub fid: String,
    pub topics: Vec<String>,
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0)
}

/// FIDs are short URL-safe identifiers; accepting the wider legacy token
/// alphabet keeps old registrations valid during the transition.
pub fn normalize_fid(raw: &str) -> Option<String> {
    let fid = raw.trim();
    if !(MIN_FID_LEN..=MAX_FID_LEN).contains(&fid.len()) {
        return None;
    }
    if !fid
        .bytes()
        .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b':' | b'_' | b'-'))
    {
        return None;
    }
    Some(fid.to_string())
}

fn valid_topic(topic: &str) -> bool {
    if topic == RELEASE_TOPIC || topic == NEW_SERIES_TOPIC {
        return true;
    }
    let Some(slug) = topic.strip_prefix("m-") else {
        return false;
    };
    !slug.is_empty()
        && slug.len() <= 160
        && slug
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'~' | b'-'))
}

/// Keep only well-formed topics, lowercase series topics, drop duplicates, and
/// cap the list so a single client cannot bloat the store.
pub fn normalize_topics<I, S>(raw: I) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut topics = Vec::new();
    for raw in raw {
        let value = raw.as_ref().trim();
        let topic = if value.starts_with("m-") {
            value.to_ascii_lowercase()
        } else {
            value.to_string()
        };
        if !valid_topic(&topic) || topics.iter().any(|existing| existing == &topic) {
            continue;
        }
        topics.push(topic);
        if topics.len() >= MAX_TOPICS {
            break;
        }
    }
    topics
}

fn store_path() -> PathBuf {
    util::base_dir().join("push-subscriptions.db")
}

fn open_store(path: &Path) -> Result<Connection, String> {
    if let Some(parent) = path.parent().filter(|parent| !parent.as_os_str().is_empty()) {
        std::fs::create_dir_all(parent)
            .map_err(|err| format!("gagal menyiapkan folder penyimpanan push: {err}"))?;
    }
    let conn = Connection::open(path)
        .map_err(|err| format!("gagal membuka penyimpanan push: {err}"))?;
    conn.busy_timeout(Duration::from_secs(5))
        .map_err(|err| format!("gagal mengatur timeout push: {err}"))?;
    conn.execute_batch(
        r#"
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS web_push_subscriptions (
            fid TEXT PRIMARY KEY,
            topics TEXT NOT NULL,
            updated_at INTEGER NOT NULL
        );
        "#,
    )
    .map_err(|err| format!("gagal menyiapkan tabel push: {err}"))?;
    Ok(conn)
}

fn store_subscription_at(path: &Path, fid: &str, topics: &[String]) -> Result<(), String> {
    let conn = open_store(path)?;
    if topics.is_empty() {
        conn.execute(
            "DELETE FROM web_push_subscriptions WHERE fid = ?1",
            params![fid],
        )
        .map_err(|err| format!("gagal menghapus langganan push: {err}"))?;
        return Ok(());
    }
    let encoded = serde_json::to_string(topics)
        .map_err(|err| format!("gagal menyandikan topik push: {err}"))?;
    conn.execute(
        "INSERT INTO web_push_subscriptions (fid, topics, updated_at)
         VALUES (?1, ?2, ?3)
         ON CONFLICT(fid) DO UPDATE SET
            topics = excluded.topics,
            updated_at = excluded.updated_at",
        params![fid, encoded, now_secs() as i64],
    )
    .map_err(|err| format!("gagal menyimpan langganan push: {err}"))?;
    Ok(())
}

fn decode_topics(raw: &str) -> Vec<String> {
    serde_json::from_str::<Vec<String>>(raw)
        .map(|topics| normalize_topics(topics))
        .unwrap_or_default()
}

fn list_subscriptions_at(path: &Path) -> Result<Vec<Subscription>, String> {
    let conn = open_store(path)?;
    let mut stmt = conn
        .prepare("SELECT fid, topics FROM web_push_subscriptions ORDER BY updated_at DESC")
        .map_err(|err| format!("gagal membaca langganan push: {err}"))?;
    let rows = stmt
        .query_map([], |row| {
            let fid: String = row.get(0)?;
            let topics: String = row.get(1)?;
            Ok((fid, topics))
        })
        .map_err(|err| format!("gagal membaca langganan push: {err}"))?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|err| format!("gagal membaca langganan push: {err}"))?;
    Ok(rows
        .into_iter()
        .filter_map(|(fid, topics)| {
            let topics = decode_topics(&topics);
            if topics.is_empty() {
                return None;
            }
            Some(Subscription { fid, topics })
        })
        .collect())
}

fn remove_subscriptions_at(path: &Path, fids: &[String]) -> Result<usize, String> {
    if fids.is_empty() {
        return Ok(0);
    }
    let mut conn = open_store(path)?;
    let tx = conn
        .transaction()
        .map_err(|err| format!("gagal memulai transaksi push: {err}"))?;
    let mut removed = 0;
    {
        let mut stmt = tx
            .prepare("DELETE FROM web_push_subscriptions WHERE fid = ?1")
            .map_err(|err| format!("gagal menyiapkan hapus push: {err}"))?;
        for fid in fids.iter().take(MAX_PRUNE_FIDS) {
            removed += stmt
                .execute(params![fid])
                .map_err(|err| format!("gagal menghapus langganan push: {err}"))?;
        }
    }
    tx.commit()
        .map_err(|err| format!("gagal menyimpan hapus push: {err}"))?;
    Ok(removed)
}

pub fn store_subscription(fid: &str, topics: &[String]) -> Result<(), String> {
    store_subscription_at(&store_path(), fid, topics)
}

pub fn remove_subscription(fid: &str) -> Result<usize, String> {
    remove_subscriptions_at(&store_path(), &[fid.to_string()])
}

pub fn list_subscriptions() -> Result<Vec<Subscription>, String> {
    list_subscriptions_at(&store_path())
}

pub fn remove_subscriptions(fids: &[String]) -> Result<usize, String> {
    remove_subscriptions_at(&store_path(), fids)
}

fn header_str<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get(name)
        .and_then(|value| value.to_str().ok())
        .map(str::trim)
        .filter(|value| !value.is_empty())
}

fn admin_public_key() -> Result<Vec<u8>, String> {
    let encoded = std::env::var(ADMIN_PUBLIC_KEY_ENV)
        .ok()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| ADMIN_PUBLIC_KEY_B64.to_string());
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(encoded.trim())
        .map_err(|_| "kunci publik admin push tidak valid".to_string())?;
    if bytes.len() != 32 {
        return Err("panjang kunci publik admin push tidak valid".to_string());
    }
    Ok(bytes)
}

fn verify_ed25519(public_key: &[u8], message: &[u8], signature: &[u8]) -> bool {
    UnparsedPublicKey::new(&ED25519, public_key)
        .verify(message, signature)
        .is_ok()
}

fn check_nonce(nonce: &str, now: u64) -> Result<(), String> {
    static SEEN: OnceLock<Mutex<HashMap<String, u64>>> = OnceLock::new();
    let mut seen = SEEN
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    seen.retain(|_, timestamp| now.saturating_sub(*timestamp) <= NONCE_TTL_SECS);
    if seen.contains_key(nonce) {
        return Err("nonce permintaan admin sudah dipakai".to_string());
    }
    seen.insert(nonce.to_string(), now);
    Ok(())
}

fn verify_admin_request_with_key(
    headers: &HeaderMap,
    method: &str,
    path: &str,
    body: &[u8],
    now: u64,
    public_key: &[u8],
) -> Result<(), String> {
    let timestamp = header_str(headers, TIMESTAMP_HEADER)
        .and_then(|value| value.parse::<u64>().ok())
        .ok_or_else(|| "timestamp admin push tidak valid".to_string())?;
    if now.abs_diff(timestamp) > MAX_CLOCK_SKEW_SECS {
        return Err("timestamp admin push di luar jendela".to_string());
    }
    let nonce = header_str(headers, NONCE_HEADER)
        .filter(|value| {
            (16..=128).contains(&value.len())
                && value
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
        })
        .ok_or_else(|| "nonce admin push tidak valid".to_string())?;
    let signature = header_str(headers, SIGNATURE_HEADER)
        .and_then(|value| {
            base64::engine::general_purpose::STANDARD
                .decode(value)
                .ok()
        })
        .ok_or_else(|| "tanda tangan admin push tidak valid".to_string())?;
    if signature.len() != 64 {
        return Err("tanda tangan admin push tidak valid".to_string());
    }
    // Body ikut ditandatangani agar daftar `fids` pada prune tidak bisa
    // diubah di perjalanan tanpa merusak tanda tangan.
    let body_hash = hex::encode(Sha256::digest(body));
    let message = format!("{timestamp}\n{nonce}\n{method}\n{path}\n{body_hash}");
    if !verify_ed25519(public_key, message.as_bytes(), &signature) {
        return Err("tanda tangan admin push salah".to_string());
    }
    check_nonce(nonce, now)
}

/// Authenticate a workflow request signed with `PUSH_API_PRIVATE_KEY`.
pub fn authorize_admin(
    headers: &HeaderMap,
    method: &str,
    path: &str,
    body: &[u8],
) -> Result<(), String> {
    let public_key = admin_public_key()?;
    verify_admin_request_with_key(headers, method, path, body, now_secs(), &public_key)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;
    use ring::signature::{Ed25519KeyPair, KeyPair};

    fn temp_store_path(label: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir()
            .join(format!(
                "toonamora-push-test-{label}-{}-{unique}",
                std::process::id()
            ))
            .join("push.db")
    }

    #[test]
    fn fid_validation_accepts_installation_ids() {
        assert_eq!(
            normalize_fid("dL7xQ2m9Vk3pR8sT1uW4yA").as_deref(),
            Some("dL7xQ2m9Vk3pR8sT1uW4yA")
        );
        assert!(normalize_fid("pendek").is_none());
        assert!(normalize_fid("dL7xQ2m9Vk3pR8sT1uW4yA/").is_none());
    }

    #[test]
    fn topics_are_filtered_normalized_and_deduplicated() {
        let topics = normalize_topics([
            "toonamora-release",
            "M-One-Piece",
            "m-one-piece",
            "m-",
            "m-berisi spasi",
            "toonamora-new-series",
            "lainnya",
        ]);
        assert_eq!(
            topics,
            vec![
                "toonamora-release".to_string(),
                "m-one-piece".to_string(),
                "toonamora-new-series".to_string(),
            ]
        );
    }

    #[test]
    fn ed25519_rfc8032_vector_matches() {
        let public_key =
            hex::decode("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a")
                .unwrap();
        let signature = hex::decode(concat!(
            "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155",
            "5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b"
        ))
        .unwrap();
        assert!(verify_ed25519(&public_key, b"", &signature));
        assert!(!verify_ed25519(&public_key, b"ubah", &signature));
    }

    #[test]
    fn admin_requests_reject_replay_and_tampering() {
        let seed =
            hex::decode("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60")
                .unwrap();
        let keypair = Ed25519KeyPair::from_seed_unchecked(&seed).unwrap();
        let public_key = keypair.public_key().as_ref().to_vec();
        let now = 1_800_000_000u64;
        let nonce = format!("nonce-web-push-{}", now);
        let empty_hash = hex::encode(Sha256::digest(b""));
        let message = format!("{now}\n{nonce}\nGET\n/api/push/subscriptions\n{empty_hash}");
        let signature = base64::engine::general_purpose::STANDARD
            .encode(keypair.sign(message.as_bytes()).as_ref());
        let mut headers = HeaderMap::new();
        headers.insert(TIMESTAMP_HEADER, HeaderValue::from_str(&now.to_string()).unwrap());
        headers.insert(NONCE_HEADER, HeaderValue::from_str(&nonce).unwrap());
        headers.insert(SIGNATURE_HEADER, HeaderValue::from_str(&signature).unwrap());

        assert!(verify_admin_request_with_key(
            &headers,
            "GET",
            "/api/push/subscriptions",
            b"",
            now,
            &public_key
        )
        .is_ok());
        assert!(verify_admin_request_with_key(
            &headers,
            "GET",
            "/api/push/subscriptions",
            b"",
            now,
            &public_key
        )
        .is_err());
        assert!(verify_admin_request_with_key(
            &headers,
            "GET",
            "/api/push/prune",
            b"",
            now,
            &public_key
        )
        .is_err());
        assert!(verify_admin_request_with_key(
            &headers,
            "GET",
            "/api/push/subscriptions",
            b"",
            now + MAX_CLOCK_SKEW_SECS + 1,
            &public_key
        )
        .is_err());

        let prune_body = br#"{"fids":["dL7xQ2m9Vk3pR8sT1uW4yA"]}"#;
        let tampered_body = br#"{"fids":[]}"#;
        let prune_nonce = format!("nonce-prune-{}", now);
        let prune_hash = hex::encode(Sha256::digest(prune_body));
        let prune_message =
            format!("{now}\n{prune_nonce}\nPOST\n/api/push/prune\n{prune_hash}");
        let prune_signature = base64::engine::general_purpose::STANDARD
            .encode(keypair.sign(prune_message.as_bytes()).as_ref());
        let mut prune_headers = HeaderMap::new();
        prune_headers.insert(TIMESTAMP_HEADER, HeaderValue::from_str(&now.to_string()).unwrap());
        prune_headers.insert(
            NONCE_HEADER,
            HeaderValue::from_str(&prune_nonce).unwrap(),
        );
        prune_headers.insert(
            SIGNATURE_HEADER,
            HeaderValue::from_str(&prune_signature).unwrap(),
        );

        assert!(verify_admin_request_with_key(
            &prune_headers,
            "POST",
            "/api/push/prune",
            tampered_body,
            now,
            &public_key
        )
        .is_err());
        assert!(verify_admin_request_with_key(
            &prune_headers,
            "POST",
            "/api/push/prune",
            prune_body,
            now,
            &public_key
        )
        .is_ok());
        assert!(verify_admin_request_with_key(
            &prune_headers,
            "POST",
            "/api/push/prune",
            prune_body,
            now,
            &public_key
        )
        .is_err());
    }

    #[test]
    fn subscriptions_round_trip() {
        let path = temp_store_path("roundtrip");
        let fid = "dL7xQ2m9Vk3pR8sT1uW4yA".to_string();
        let topics = normalize_topics(["toonamora-release", "m-one-piece"]);
        store_subscription_at(&path, &fid, &topics).unwrap();
        let listed = list_subscriptions_at(&path).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].fid, fid);
        assert_eq!(listed[0].topics, topics);

        store_subscription_at(&path, &fid, &[]).unwrap();
        assert!(list_subscriptions_at(&path).unwrap().is_empty());

        store_subscription_at(&path, &fid, &topics).unwrap();
        let removed = remove_subscriptions_at(&path, std::slice::from_ref(&fid)).unwrap();
        assert_eq!(removed, 1);
        assert!(list_subscriptions_at(&path).unwrap().is_empty());
        if let Some(dir) = path.parent() {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}
