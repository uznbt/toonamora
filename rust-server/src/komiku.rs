use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use once_cell::sync::Lazy;
use regex::Regex;
use scraper::{ElementRef, Html, Selector};
use serde_json::{Value, json};
use url::Url;

use crate::db;
use crate::filters;
use crate::models::{Chapter, MangaDetail};
use crate::state::{self, state};
use crate::util::{self, UserFilters};

static RE_COVER: Lazy<Regex> =
    Lazy::new(|| Regex::new(r#"(?s)class="ims".*?<img[^>]+src="([^"]+)""#).unwrap());
static RE_DESC: Lazy<Regex> =
    Lazy::new(|| Regex::new(r#"(?s)<p class="desc"[^>]*>([\s\S]*?)</p>"#).unwrap());
static RE_TAGS: Lazy<Regex> = Lazy::new(|| Regex::new(r"<[^>]+>").unwrap());
static RE_CHAPTER_NUM: Lazy<Regex> = Lazy::new(|| Regex::new(r"-chapter-([0-9.]+)").unwrap());
static RE_CHAPTER_HREF: Lazy<Regex> =
    Lazy::new(|| Regex::new(r#"href="([^"]+-chapter-([0-9.]+)/?)""#).unwrap());
static RE_TITLE_TAG: Lazy<Regex> = Lazy::new(|| Regex::new(r"<title>([^<]+)</title>").unwrap());
static RE_IMG_KOMIKU: Lazy<Regex> =
    Lazy::new(|| Regex::new(r#"src="(https://img\.komiku\.org/[^"]+)""#).unwrap());
static RE_PAYLOAD_PAGE_SRC: Lazy<Regex> =
    Lazy::new(|| Regex::new(r#"(?:\bsrc:"|"src":")(https?://[^"]+)""#).unwrap());
static RE_PAYLOAD_PAGE_ITEM: Lazy<Regex> = Lazy::new(|| {
    Regex::new(r#"(?:\bpage_number:\d+|"page_number":\d+)[^}]*?(?:\bsrc:"|"src":")(https?://[^"]+)""#)
        .unwrap()
});

fn selector(query: &str) -> Selector {
    Selector::parse(query).expect("valid selector")
}

fn text_of(element: ElementRef<'_>) -> String {
    element
        .text()
        .collect::<Vec<_>>()
        .join(" ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn attr(element: ElementRef<'_>, name: &str) -> String {
    element.value().attr(name).unwrap_or("").trim().to_string()
}

fn first_attr(element: ElementRef<'_>, names: &[&str]) -> String {
    for name in names {
        let value = attr(element, name);
        if !value.is_empty() {
            return value;
        }
    }
    String::new()
}

fn closest_tag<'a>(
    element: ElementRef<'a>,
    tags: &[&str],
    max_depth: usize,
) -> Option<ElementRef<'a>> {
    let mut current = element.parent();
    let mut depth = 0;
    while let Some(node) = current {
        if let Some(element) = ElementRef::wrap(node) {
            if tags.contains(&element.value().name()) {
                return Some(element);
            }
        }
        current = node.parent();
        depth += 1;
        if depth > max_depth {
            break;
        }
    }
    None
}

fn absolute(base: &str, href: &str) -> String {
    if href.starts_with("http://") || href.starts_with("https://") {
        return href.to_string();
    }
    Url::parse(base)
        .and_then(|base| base.join(href))
        .map(|url| url.to_string())
        .unwrap_or_else(|_| href.to_string())
}

fn is_comic_series_node(node: &Value) -> bool {
    match node.get("@type") {
        Some(Value::String(node_type)) => node_type == "ComicSeries",
        Some(Value::Array(types)) => types.iter().any(|value| value.as_str() == Some("ComicSeries")),
        _ => false,
    }
}

fn json_ld_series(document: &Html) -> Option<Value> {
    for script in document.select(&selector("script[type=\"application/ld+json\"]")) {
        let raw: String = script.text().collect();
        let Ok(payload) = serde_json::from_str::<Value>(&raw) else {
            continue;
        };
        let candidates: Vec<&Value> = match &payload {
            Value::Array(items) => items.iter().collect(),
            other => vec![other],
        };
        for candidate in candidates {
            if is_comic_series_node(candidate) {
                return Some(candidate.clone());
            }
            if let Some(graph) = candidate.get("@graph").and_then(Value::as_array) {
                for node in graph {
                    if is_comic_series_node(node) {
                        return Some(node.clone());
                    }
                }
            }
        }
    }
    None
}

fn series_text(series: &Option<Value>, keys: &[&str]) -> String {
    let Some(object) = series.as_ref().and_then(Value::as_object) else {
        return String::new();
    };
    for key in keys {
        if let Some(value) = object.get(*key).and_then(Value::as_str) {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                return trimmed.to_string();
            }
        }
    }
    String::new()
}

fn series_image(series: &Value) -> String {
    if let Some(image) = series.get("image") {
        match image {
            Value::String(value) => return value.trim().to_string(),
            Value::Array(items) => {
                for item in items {
                    match item {
                        Value::String(value) if !value.trim().is_empty() => {
                            return value.trim().to_string();
                        }
                        Value::Object(map) => {
                            if let Some(value) = map.get("url").and_then(Value::as_str) {
                                if !value.trim().is_empty() {
                                    return value.trim().to_string();
                                }
                            }
                        }
                        _ => {}
                    }
                }
            }
            Value::Object(map) => {
                if let Some(value) = map.get("url").and_then(Value::as_str) {
                    if !value.trim().is_empty() {
                        return value.trim().to_string();
                    }
                }
            }
            _ => {}
        }
    }
    series
        .get("mainEntityOfPage")
        .and_then(Value::as_object)
        .and_then(|page| page.get("primaryImageOfPage"))
        .and_then(Value::as_object)
        .and_then(|image| image.get("url"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string()
}

fn push_unique(values: &mut Vec<String>, value: &str) {
    let value = value.trim();
    if !value.is_empty() && !values.iter().any(|existing| existing == value) {
        values.push(value.to_string());
    }
}

fn series_genres(series: &Value) -> Vec<String> {
    let mut genres = Vec::new();
    match series.get("genre") {
        Some(Value::String(raw)) => {
            for part in raw.split([',', ';', '\n']) {
                push_unique(&mut genres, part);
            }
        }
        Some(Value::Array(items)) => {
            for item in items {
                if let Some(value) = item.as_str() {
                    push_unique(&mut genres, value);
                }
            }
        }
        _ => {}
    }
    genres
}

fn series_alternate_names(series: &Value) -> String {
    let mut names: Vec<String> = Vec::new();
    match series.get("alternateName") {
        Some(Value::String(raw)) => push_unique(&mut names, raw),
        Some(Value::Array(items)) => {
            for item in items {
                if let Some(value) = item.as_str() {
                    push_unique(&mut names, value);
                }
            }
        }
        _ => {}
    }
    names.join(", ")
}

fn clean_komiku_title(raw: &str) -> String {
    raw.replace("Komik ", "")
        .replace("Manga ", "")
        .replace("Manhwa ", "")
        .replace("Manhua ", "")
        .trim()
        .to_string()
}

fn normalize_komiku_metadata_key(raw: &str) -> String {
    let trimmed = raw
        .trim()
        .trim_end_matches(|c: char| c == ':' || c == '：' || c.is_whitespace())
        .trim();
    if trimmed.is_empty() {
        String::new()
    } else {
        format!("{trimmed}:")
    }
}

fn skip_komiku_metadata_key(key: &str) -> bool {
    matches!(
        key.trim_end_matches(':').to_ascii_lowercase().as_str(),
        "awal" | "terbaru" | "ditambahkan" | "dilihat" | "dibaca" | "views" | "updated" | "added"
    )
}

fn parse_komiku_definition_details(document: &Html) -> BTreeMap<String, String> {
    let mut metadata: BTreeMap<String, String> = BTreeMap::new();
    for dl in document.select(&selector("dl[data-summary-details], dl[data-comic-details]")) {
        let mut current = String::new();
        for node in dl.select(&selector("dt, dd")) {
            match node.value().name() {
                "dt" => {
                    current = normalize_komiku_metadata_key(&text_of(node));
                }
                "dd" => {
                    if current.is_empty() {
                        continue;
                    }
                    let key = std::mem::take(&mut current);
                    if skip_komiku_metadata_key(&key) {
                        continue;
                    }
                    let mut value = text_of(node);
                    if key.eq_ignore_ascii_case("genre:") {
                        let mut anchors: Vec<String> = Vec::new();
                        for anchor in node.select(&selector("a")) {
                            push_unique(&mut anchors, &text_of(anchor));
                        }
                        if !anchors.is_empty() {
                            value = anchors.join(", ");
                        }
                    }
                    if !value.is_empty() {
                        metadata.insert(key, value);
                    }
                }
                _ => {}
            }
        }
    }
    metadata
}

fn komiku_date_from_iso(raw: &str) -> String {
    let trimmed = raw.trim();
    let date_part = trimmed.split('T').next().unwrap_or(trimmed);
    let parts: Vec<&str> = date_part.split('-').collect();
    if parts.len() == 3 && parts[0].len() == 4 && parts[1].len() == 2 && parts[2].len() == 2 {
        format!("{}/{}/{}", parts[2], parts[1], parts[0])
    } else {
        trimmed.to_string()
    }
}

fn valid_slug(slug: &str) -> bool {
    if slug.len() < 3 || slug.contains("chapter") {
        return false;
    }
    !slug.to_ascii_lowercase().contains("next")
        && !slug.to_ascii_lowercase().contains("prev")
        && !slug.to_ascii_lowercase().contains("page")
        && !slug.to_ascii_lowercase().contains("sonmanga")
        && !slug.to_ascii_lowercase().contains("kategori")
        && !slug.to_ascii_lowercase().contains("genre")
        && !slug.to_ascii_lowercase().contains("pustaka")
        && !slug.to_ascii_lowercase().contains("bookmark")
        && !slug.to_ascii_lowercase().contains("history")
}

pub async fn fetch_html_status(url: &str) -> Result<String, (u16, String)> {
    let response = state()
        .client
        .get(url)
        .header(
            "Accept",
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        )
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|err| (502, err.to_string()))?;
    let status = response.status();
    if !status.is_success() {
        return Err((status.as_u16(), format!("Upstream returned {status}")));
    }
    response.text().await.map_err(|err| (502, err.to_string()))
}

pub async fn fetch_html(url: &str) -> Result<String, String> {
    fetch_html_status(url).await.map_err(|(_, message)| message)
}

fn manga_type_from(cover: &str, title: &str) -> String {
    let haystack = format!(
        "{} {}",
        cover.to_ascii_lowercase(),
        title.to_ascii_lowercase()
    );
    if haystack.contains("manhwa") {
        "manhwa".to_string()
    } else if haystack.contains("manhua") {
        "manhua".to_string()
    } else {
        "manga".to_string()
    }
}

fn parse_ranking_article(article: ElementRef<'_>) -> Option<Value> {
    let mut slug = String::new();
    for link in article.select(&selector("a[href]")) {
        let href = attr(link, "href");
        if let Some((_, tail)) = href.split_once("/manga/") {
            slug = tail.trim_matches('/').to_string();
            break;
        }
    }
    if !valid_slug(&slug) {
        return None;
    }
    let rank = article
        .select(&selector("span.rank-num"))
        .next()
        .map(text_of)
        .unwrap_or_default();
    let title = article
        .select(&selector("h4"))
        .next()
        .map(text_of)
        .filter(|title| !title.is_empty())
        .unwrap_or_else(|| util::strip_title_prefix(&slug.replace('-', " ")));
    let cover = article
        .select(&selector("img"))
        .next()
        .map(|image| first_attr(image, &["data-src", "src"]))
        .unwrap_or_default();
    let desc = article
        .select(&selector("span.ls4s"))
        .next()
        .map(text_of)
        .unwrap_or_default();
    let chapter = article
        .select(&selector("a.ls24"))
        .next()
        .map(text_of)
        .unwrap_or_default();
    Some(json!({
        "slug": slug,
        "title": title,
        "cover": cover,
        "rank": rank,
        "desc": desc,
        "chapter": chapter,
        "type": manga_type_from(&cover, &title),
    }))
}

fn parse_home_html(html: &str) -> Vec<Value> {
    let document = Html::parse_document(html);
    let mut sections: Vec<Value> = Vec::new();

    for section in document.select(&selector("section")) {
        let header = section
            .select(&selector("h2"))
            .next()
            .or_else(|| section.select(&selector("h3")).next());
        let title = header
            .map(text_of)
            .filter(|title| !title.is_empty())
            .or_else(|| section.value().attr("id").map(|id| id.to_string()))
            .unwrap_or_default();
        if title.is_empty() || title == "Lanjut Baca" || title == "Perpustakaan Komik" {
            continue;
        }

        let is_ranking = title == "Peringkat Komiku"
            || section
                .value()
                .classes()
                .any(|class| class.eq_ignore_ascii_case("peringkat"));
        if is_ranking {
            let mut ranking = serde_json::Map::new();
            for (tab_id, key) in [
                ("rank-mingguan", "mingguan"),
                ("rank-harian", "harian"),
                ("rank-total", "total"),
            ] {
                let mut items = Vec::new();
                let tab_selector = selector(&format!("div#{tab_id}"));
                if let Some(tab) = section.select(&tab_selector).next() {
                    for article in tab.select(&selector("article.ls4")) {
                        if let Some(item) = parse_ranking_article(article) {
                            items.push(item);
                        }
                        if items.len() >= 11 {
                            break;
                        }
                    }
                }
                ranking.insert(key.to_string(), Value::Array(items));
            }
            let has_any = ["mingguan", "harian", "total"].iter().any(|key| {
                ranking
                    .get(*key)
                    .and_then(Value::as_array)
                    .map(|items| !items.is_empty())
                    .unwrap_or(false)
            });
            if has_any {
                ranking.insert(
                    "title".to_string(),
                    Value::String("Peringkat ToonAmora".to_string()),
                );
                ranking.insert("isRanking".to_string(), Value::Bool(true));
                sections.push(Value::Object(ranking));
            }
            continue;
        }

        if title == "Genre" {
            let mut items = Vec::new();
            for div in section.select(&selector("div.ls3")) {
                let Some(link) = div.select(&selector("a[href]")).next() else {
                    continue;
                };
                let href = attr(link, "href");
                let Some((_, tail)) = href.split_once("/genre/") else {
                    continue;
                };
                let slug_part = tail.trim_matches('/');
                if slug_part.is_empty() {
                    continue;
                }
                let name = div
                    .select(&selector("h4"))
                    .next()
                    .map(text_of)
                    .filter(|name| !name.is_empty())
                    .unwrap_or_else(|| util::genre_display_name(&util::genre_slug(slug_part)));
                let cover = div
                    .select(&selector("img"))
                    .next()
                    .map(|image| first_attr(image, &["data-src", "src"]))
                    .unwrap_or_default();
                items.push(json!({
                    "slug": format!("genre/{slug_part}"),
                    "name": name,
                    "cover": cover,
                }));
            }
            sections.push(json!({
                "title": "Jelajahi Genre",
                "isGenre": true,
                "items": items,
            }));
            continue;
        }

        let mut mangas = Vec::new();
        let mut seen = HashSet::new();
        for link in section.select(&selector("a[href]")) {
            let href = attr(link, "href");
            let Some((_, tail)) = href.split_once("/manga/") else {
                continue;
            };
            let slug = tail.trim_matches('/').to_string();
            if !valid_slug(&slug) || !seen.insert(slug.clone()) {
                continue;
            }
            let image = link.select(&selector("img")).next().or_else(|| {
                closest_tag(link, &["div"], 3).and_then(|div| {
                    if div
                        .value()
                        .classes()
                        .any(|class| class == "bgei" || class == "bge")
                    {
                        div.select(&selector("img")).next()
                    } else {
                        None
                    }
                })
            });
            let img_src = image
                .map(|image| first_attr(image, &["data-src", "src"]))
                .unwrap_or_default();
            let title_attr = attr(link, "title");
            let alt_attr = image.map(|image| attr(image, "alt")).unwrap_or_default();
            let mut manga_type = manga_type_from(&img_src, &format!("{title_attr} {alt_attr}"));
            if manga_type == "manga" {
                if let Some(holder) = closest_tag(link, &["div", "article"], 4) {
                    if let Some(flag) = holder.select(&selector("img.flag")).next() {
                        let flag_src = attr(flag, "src");
                        if flag_src.contains("kr.png") {
                            manga_type = "manhwa".to_string();
                        } else if flag_src.contains("cn.png") {
                            manga_type = "manhua".to_string();
                        }
                    }
                }
            }
            let mut manga_title = util::strip_title_prefix(&title_attr);
            if manga_title.is_empty() {
                manga_title = text_of(link);
            }
            if manga_title.is_empty() {
                manga_title = util::decode_slug(&slug).replace('-', " ").to_lowercase();
                manga_title = manga_title
                    .split_whitespace()
                    .map(|word| {
                        let mut chars = word.chars();
                        chars
                            .next()
                            .map(|first| first.to_uppercase().collect::<String>() + chars.as_str())
                            .unwrap_or_default()
                    })
                    .collect::<Vec<_>>()
                    .join(" ");
            }
            let article = closest_tag(link, &["article"], 6);
            let desc = article
                .and_then(|article| {
                    article
                        .select(&selector("span.ls2t"))
                        .next()
                        .or_else(|| article.select(&selector("div.ls2t")).next())
                })
                .map(text_of)
                .unwrap_or_default();
            let chapter = article
                .and_then(|article| {
                    article
                        .select(&selector("a.ls2l"))
                        .next()
                        .or_else(|| article.select(&selector("div.ls2l")).next())
                })
                .map(text_of)
                .unwrap_or_default();
            mangas.push(json!({
                "url": format!("https://komiku.to/manga/{slug}/"),
                "title": manga_title,
                "cover": img_src,
                "slug": slug,
                "type": manga_type,
                "desc": desc,
                "chapter": chapter,
            }));
        }
        if !mangas.is_empty() {
            mangas.truncate(30);
            sections.push(json!({
                "title": title,
                "mangas": mangas,
            }));
        }
    }

    sections
}

pub async fn home_sections() -> Result<Vec<Value>, String> {
    let html = fetch_html("https://komiku.org/").await?;
    let mut sections = parse_home_html(&html);

    let existing_titles: Vec<String> = sections
        .iter()
        .filter_map(|section| section.get("title").and_then(Value::as_str))
        .map(str::to_string)
        .collect();
    let counts = filters::genre_counts().await;
    for genre_name in filters::get_extra_genre_names(&existing_titles, &counts, 6) {
        let extra = genre_mangas(&genre_name, 10).await;
        if !extra.is_empty() {
            sections.push(json!({
                "title": format!("Komik {genre_name}"),
                "mangas": extra,
            }));
        }
    }

    enrich_sections(&mut sections);
    Ok(sections)
}

pub fn enrich_sections(sections: &mut [Value]) {
    db::enrich_sections(sections);
}

pub async fn genre_mangas(genre_name: &str, limit: usize) -> Vec<Value> {
    let slug = util::genre_slug(genre_name);
    if slug.is_empty() {
        return Vec::new();
    }
    let url = format!(
        "https://api.komiku.org/genre/{}/",
        urlencoding::encode(&slug)
    );
    match fetch_html(&url).await {
        Ok(html) => parse_cards(&html, limit),
        Err(err) => {
            eprintln!("[GENRE FETCH] {genre_name}: {err}");
            Vec::new()
        }
    }
}

fn parse_cards(html: &str, limit: usize) -> Vec<Value> {
    let document = Html::parse_document(html);
    let mut results = Vec::new();
    let mut seen = HashSet::new();
    for div in document.select(&selector("div.bge")) {
        let links: Vec<ElementRef<'_>> = div.select(&selector("a[href]")).collect();
        let Some(link) = links.first() else {
            continue;
        };
        let href = attr(*link, "href");
        let Some((_, tail)) = href.split_once("/manga/") else {
            continue;
        };
        let slug = tail.trim_matches('/').to_string();
        if !valid_slug(&slug) || !seen.insert(slug.clone()) {
            continue;
        }
        let image = div.select(&selector("img")).next();
        let cover = image
            .map(|image| first_attr(image, &["data-src", "src"]))
            .unwrap_or_default();
        let title = div
            .select(&selector("h3"))
            .next()
            .map(text_of)
            .filter(|title| !title.is_empty())
            .unwrap_or_else(|| {
                let fallback = attr(*link, "title");
                if fallback.is_empty() {
                    util::strip_title_prefix(&util::decode_slug(&slug).replace('-', " "))
                } else {
                    fallback
                }
            });
        let manga_type = div
            .select(&selector("b"))
            .next()
            .map(text_of)
            .filter(|value| !value.is_empty())
            .map(|value| value.to_ascii_lowercase())
            .unwrap_or_else(|| "manga".to_string());
        let mut desc = String::new();
        if let Some(judul2) = div.select(&selector("span.judul2")).next() {
            if let Some(bold) = judul2.select(&selector("b")).next() {
                desc = format!("{} views", text_of(bold));
            } else {
                let text = text_of(judul2);
                if let Some((left, _)) = text.split_once('•') {
                    desc = format!("{} views", left.replace('x', "").trim());
                } else if let Some((left, _)) = text.split_once('x') {
                    desc = format!("{} views", left.trim());
                } else {
                    desc = text;
                }
            }
        }
        let mut chapter = String::new();
        for node in div.select(&selector("div.new1")) {
            let spans: Vec<ElementRef<'_>> = node.select(&selector("span")).collect();
            if spans.len() >= 2 {
                let first = text_of(spans[0]).to_ascii_lowercase();
                let second = text_of(spans[1]).to_ascii_lowercase();
                if first.contains("terbaru") || second.contains("chapter") {
                    chapter = text_of(spans[1]);
                }
            }
        }
        results.push(json!({
            "url": if href.starts_with("http") { href } else { format!("https://komiku.org{href}") },
            "title": util::strip_title_prefix(&title),
            "cover": cover,
            "slug": slug,
            "type": manga_type,
            "desc": desc,
            "chapter": chapter,
        }));
        if results.len() >= limit {
            break;
        }
    }
    results
}

pub async fn pustaka_scrape(tipe: &str, genre: &str, page: i64) -> Vec<Value> {
    let target = if genre.contains("populer-update") {
        if page <= 1 {
            "https://api.komiku.org/manga/?orderby=meta_value_num".to_string()
        } else {
            format!("https://api.komiku.org/manga/page/{page}/?orderby=meta_value_num")
        }
    } else if !genre.is_empty() {
        let encoded_genre = urlencoding::encode(genre)
            .replace("%2F", "/")
            .replace("%2f", "/");
        if page <= 1 {
            format!("https://api.komiku.org/{encoded_genre}/")
        } else {
            format!("https://api.komiku.org/{encoded_genre}/page/{page}/")
        }
    } else if page <= 1 {
        format!(
            "https://api.komiku.org/manga/?tipe={}",
            urlencoding::encode(tipe)
        )
    } else {
        format!(
            "https://api.komiku.org/manga/page/{page}/?tipe={}",
            urlencoding::encode(tipe)
        )
    };

    match fetch_html(&target).await {
        Ok(html) => {
            let mut results = parse_cards(&html, 24);
            if tipe.is_empty() {
                return results;
            }
            // When no type tag exists upstream, keep the requested type label.
            for item in results.iter_mut() {
                if let Some(object) = item.as_object_mut() {
                    let current = object
                        .get("type")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    if current.is_empty() || current == "manga" {
                        object.insert("type".to_string(), Value::String(tipe.to_ascii_lowercase()));
                    }
                }
            }
            results
        }
        Err(err) => {
            eprintln!("[PUSTAKA SCRAPE] {err}");
            Vec::new()
        }
    }
}

pub async fn search(query: &str, page: i64, filters: &UserFilters) -> Result<Vec<Value>, String> {
    let encoded = urlencoding::encode(query);
    let url = if page <= 1 {
        format!("https://api.komiku.org/?post_type=manga&s={encoded}")
    } else {
        format!("https://api.komiku.org/page/{page}/?post_type=manga&s={encoded}")
    };
    let html = fetch_html(&url).await?;
    let mut results = parse_cards(&html, 100);

    if page == 1 {
        let (wurmz, cgbum) = tokio::join!(
            crate::external::wurmz_search(query, 1),
            crate::external::cgbum_search(query, 1)
        );
        let mut existing: HashSet<String> = results
            .iter()
            .filter_map(|item| item.get("slug").and_then(Value::as_str))
            .map(str::to_string)
            .collect();
        for item in wurmz.into_iter().chain(cgbum) {
            if let Some(slug) = item.get("slug").and_then(Value::as_str) {
                if existing.insert(slug.to_string()) {
                    results.push(item);
                }
            }
        }
    }

    if page == 1 {
        let mut titles_map: HashMap<String, Value> = HashMap::new();
        if let Some((Value::Array(sections), _)) = db::read_home() {
            for section in sections {
                for key in ["mingguan", "harian", "total", "mangas"] {
                    if let Some(items) = section.get(key).and_then(Value::as_array) {
                        for manga in items {
                            if let Some(title) = manga.get("title").and_then(Value::as_str) {
                                titles_map
                                    .entry(title.to_string())
                                    .or_insert_with(|| manga.clone());
                            }
                        }
                    }
                }
            }
        }
        for row in db::all_details() {
            if !titles_map.contains_key(&row.title) {
                titles_map.insert(
                    row.title.clone(),
                    json!({
                        "slug": row.slug,
                        "title": row.title,
                        "cover": row.cover,
                        "type": "manga",
                    }),
                );
            }
        }

        let query_clean = query.to_ascii_lowercase().replace(' ', "");
        let mut matches: Vec<(Value, f64)> = Vec::new();
        for (title, manga) in titles_map {
            let title_clean = title.to_ascii_lowercase().replace(' ', "");
            let ratio = sequence_ratio(&query_clean, &title_clean);
            if ratio > 0.65 || title_clean.contains(&query_clean) {
                matches.push((manga, ratio));
            }
        }
        matches.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        let mut existing: HashSet<String> = results
            .iter()
            .filter_map(|item| item.get("slug").and_then(Value::as_str))
            .map(str::to_string)
            .collect();
        let mut merged = Vec::new();
        for (manga, _) in matches.into_iter().take(15) {
            if let Some(slug) = manga.get("slug").and_then(Value::as_str) {
                if existing.insert(slug.to_string()) {
                    merged.push(manga);
                }
            }
        }
        merged.extend(results);
        results = merged;
    }

    Ok(filters::filter_manga_list(results, filters))
}

/// `difflib.SequenceMatcher(None, a, b).ratio()` for the short titles used by
/// the fuzzy search. Titles are below difflib's autojunk threshold, so the
/// plain Ratcliff/Obershelp matching-block algorithm is exact.
fn sequence_ratio(a: &str, b: &str) -> f64 {
    let a: Vec<char> = a.chars().collect();
    let b: Vec<char> = b.chars().collect();
    let total = a.len() + b.len();
    if total == 0 {
        return 1.0;
    }
    (2.0 * matching_chars(&a, &b) as f64) / total as f64
}

fn matching_chars(a: &[char], b: &[char]) -> usize {
    if a.is_empty() || b.is_empty() {
        return 0;
    }
    let (start_a, start_b, len) = longest_common_substring(a, b);
    if len == 0 {
        return 0;
    }
    len + matching_chars(&a[..start_a], &b[..start_b])
        + matching_chars(&a[start_a + len..], &b[start_b + len..])
}

/// Longest common contiguous substring, preferring the earliest positions
/// like `difflib.find_longest_match`.
fn longest_common_substring(a: &[char], b: &[char]) -> (usize, usize, usize) {
    let mut best = (0usize, 0usize, 0usize);
    let mut previous = vec![0usize; b.len() + 1];
    let mut current = vec![0usize; b.len() + 1];
    for (i, char_a) in a.iter().enumerate() {
        for (j, char_b) in b.iter().enumerate() {
            if char_a == char_b {
                current[j + 1] = previous[j] + 1;
                if current[j + 1] > best.2 {
                    best = (
                        i + 1 - current[j + 1],
                        j + 1 - current[j + 1],
                        current[j + 1],
                    );
                }
            } else {
                current[j + 1] = 0;
            }
        }
        std::mem::swap(&mut previous, &mut current);
        current.fill(0);
    }
    best
}

pub(crate) fn is_manga_completed(metadata: &BTreeMap<String, String>) -> bool {
    metadata.iter().any(|(key, value)| {
        key.trim().to_ascii_lowercase().starts_with("status")
            && matches!(
                value.trim().to_ascii_lowercase().as_str(),
                "tamat" | "completed" | "complete" | "finished" | "end"
            )
    })
}

fn parse_chapters(html: &str, document: &Html, base: &str) -> Vec<Chapter> {
    let mut chapters: Vec<Chapter> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    if let Some(list) = document.select(&selector("[data-chapter-list]")).next() {
        let mut rows: Vec<ElementRef<'_>> = list.select(&selector("li.chapter-row")).collect();
        if rows.is_empty() {
            rows = list.select(&selector("a[href]")).collect();
        }
        for row in rows {
            let link = row
                .select(&selector("a[href]"))
                .next()
                .unwrap_or(row);
            let href = attr(link, "href");
            if !href.contains("-chapter-") {
                continue;
            }
            let Some(captures) = RE_CHAPTER_NUM.captures(&href) else {
                continue;
            };
            let number = captures.get(1).map(|m| m.as_str()).unwrap_or("");
            if number.is_empty() || !seen.insert(number.to_string()) {
                continue;
            }
            let num = number.trim_matches('.').parse::<f64>().unwrap_or(0.0);
            let mut label = row
                .select(&selector(".visit"))
                .next()
                .map(text_of)
                .unwrap_or_default();
            if label.is_empty() {
                label = format!("Chapter {number}");
            }
            let date = row
                .select(&selector("time"))
                .next()
                .map(|node| {
                    let text = text_of(node);
                    if text.is_empty() {
                        komiku_date_from_iso(&attr(node, "datetime"))
                    } else {
                        text
                    }
                })
                .unwrap_or_default();
            chapters.push(Chapter {
                num,
                url: absolute(base, &href),
                label,
                date,
            });
        }
    }

    if chapters.is_empty() {
        let table = document
            .select(&selector("#Daftar_Chapter"))
            .next()
            .or_else(|| {
                document
                    .select(&selector("td.tanggalseries"))
                    .next()
                    .and_then(|cell| closest_tag(cell, &["table"], 8))
            });

        if let Some(table) = table {
            for row in table.select(&selector("tr")) {
                let Some(link) = row.select(&selector("a[href]")).next() else {
                    continue;
                };
                let href = attr(link, "href");
                if !href.contains("-chapter-") {
                    continue;
                }
                let Some(captures) = RE_CHAPTER_NUM.captures(&href) else {
                    continue;
                };
                let number = captures.get(1).map(|m| m.as_str()).unwrap_or("");
                if number.is_empty() || !seen.insert(number.to_string()) {
                    continue;
                }
                let num = number.trim_matches('.').parse::<f64>().unwrap_or(0.0);
                let date = row
                    .select(&selector("td.tanggalseries"))
                    .next()
                    .map(text_of)
                    .unwrap_or_default();
                let mut label = text_of(link);
                if label.is_empty() || label.eq_ignore_ascii_case("baca") {
                    label = format!("Chapter {number}");
                }
                chapters.push(Chapter {
                    num,
                    url: absolute(base, &href),
                    label,
                    date,
                });
            }
        } else {
            for captures in RE_CHAPTER_HREF.captures_iter(html) {
                let href = captures.get(1).map(|m| m.as_str()).unwrap_or("");
                let number = captures.get(2).map(|m| m.as_str()).unwrap_or("");
                if href.is_empty() || number.is_empty() || !seen.insert(number.to_string()) {
                    continue;
                }
                let num = number.trim_matches('.').parse::<f64>().unwrap_or(0.0);
                chapters.push(Chapter {
                    num,
                    url: absolute(base, href),
                    label: format!("Chapter {number}"),
                    date: String::new(),
                });
            }
        }
    }

    chapters.sort_by(|a, b| {
        b.num
            .partial_cmp(&a.num)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    chapters
}

fn format_chapter_number(number: f64) -> String {
    let mut text = format!("{number:.10}");
    while text.ends_with('0') {
        text.pop();
    }
    if text.ends_with('.') {
        text.pop();
    }
    if text.is_empty() {
        "0".to_string()
    } else {
        text
    }
}

/// Daftar chapter lengkap dari API JSON Komiku. HTML halaman detail hanya
/// merender sebagian chapter terbaru (batas 60 baris).
fn parse_chapters_api(body: &str, manga_slug: &str) -> Vec<Chapter> {
    let Ok(payload) = serde_json::from_str::<Value>(body) else {
        return Vec::new();
    };
    let Some(items) = payload.get("chapters").and_then(Value::as_array) else {
        return Vec::new();
    };
    let manga_slug = manga_slug.trim();
    let mut chapters: Vec<Chapter> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for item in items {
        let Some(number_value) = item.get("number") else {
            continue;
        };
        let number = match number_value {
            Value::Number(value) => value.as_f64(),
            Value::String(raw) => raw.trim().parse::<f64>().ok(),
            _ => None,
        };
        let Some(number) = number.filter(|value| value.is_finite() && *value >= 0.0) else {
            continue;
        };
        let number_text = format_chapter_number(number);
        if !seen.insert(number_text.clone()) {
            continue;
        }
        let chapter_slug = item
            .get("slug")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| format!("chapter-{number_text}"));
        let path = if chapter_slug.starts_with("http://") || chapter_slug.starts_with("https://") {
            chapter_slug
        } else {
            let chapter_slug = chapter_slug.trim_start_matches('/');
            if !manga_slug.is_empty() && !chapter_slug.starts_with(&format!("{manga_slug}-")) {
                format!("{manga_slug}-{chapter_slug}")
            } else {
                chapter_slug.to_string()
            }
        };
        let date = item
            .get("published_at")
            .and_then(Value::as_str)
            .map(komiku_date_from_iso)
            .unwrap_or_default();
        chapters.push(Chapter {
            num: number,
            url: absolute("https://komiku.to/", &path),
            label: format!("Chapter {number_text}"),
            date,
        });
    }
    chapters.sort_by(|a, b| {
        b.num
            .partial_cmp(&a.num)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    chapters
}

fn merge_chapters(api_chapters: Vec<Chapter>, html_chapters: Vec<Chapter>) -> Vec<Chapter> {
    let mut by_num: HashMap<String, Chapter> = HashMap::new();
    for chapter in html_chapters {
        let key = format!("{:.10}", chapter.num);
        by_num.entry(key).or_insert(chapter);
    }
    for mut chapter in api_chapters {
        let key = format!("{:.10}", chapter.num);
        if let Some(fallback) = by_num.get(&key) {
            if chapter.url.is_empty() {
                chapter.url = fallback.url.clone();
            }
            if chapter.label.is_empty() {
                chapter.label = fallback.label.clone();
            }
            if chapter.date.is_empty() {
                chapter.date = fallback.date.clone();
            }
        }
        by_num.insert(key, chapter);
    }
    let mut chapters: Vec<Chapter> = by_num.into_values().collect();
    chapters.sort_by(|a, b| {
        b.num
            .partial_cmp(&a.num)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    chapters
}

fn apply_api_chapters(detail: &mut MangaDetail, api_chapters: Option<Vec<Chapter>>) -> bool {
    let Some(api_chapters) = api_chapters else {
        return false;
    };
    if api_chapters.is_empty() {
        return false;
    }
    let html_chapters = std::mem::take(&mut detail.chapters);
    detail.chapters = merge_chapters(api_chapters, html_chapters);
    detail
        .metadata
        .insert("_chapters_complete".to_string(), "true".to_string());
    true
}

async fn fetch_chapters_api(slug: &str) -> Option<Vec<Chapter>> {
    let url = format!("https://komiku.to/api/comics/{slug}/chapters");
    let response = state()
        .client
        .get(&url)
        .header("Accept", "application/json")
        .header("Referer", format!("https://komiku.to/manga/{slug}"))
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let body = response.text().await.ok()?;
    let chapters = parse_chapters_api(&body, slug);
    if chapters.is_empty() {
        None
    } else {
        Some(chapters)
    }
}

pub(crate) fn parse_detail(html: &str, slug: &str) -> MangaDetail {
    let document = Html::parse_document(html);
    let series = json_ld_series(&document);
    let has_new_dom = document
        .select(&selector(
            "[data-summary-text], [data-summary-details], [data-comic-details], [data-chapter-list]",
        ))
        .next()
        .is_some();
    let series_url = series
        .as_ref()
        .and_then(|value| value.get("@id").or_else(|| value.get("url")))
        .and_then(Value::as_str)
        .unwrap_or("");
    let is_new_markup = has_new_dom || series_url.contains("komiku.to");
    let base = if is_new_markup {
        "https://komiku.to/"
    } else {
        "https://komiku.org/"
    };

    let mut title = series_text(&series, &["name"]);
    if title.is_empty() {
        title = document
            .select(&selector("h1#comic-title"))
            .next()
            .or_else(|| document.select(&selector("h1")).next())
            .map(text_of)
            .unwrap_or_default();
    }
    let title = clean_komiku_title(&title);
    let title = if title.is_empty() {
        util::strip_title_prefix(&util::decode_slug(slug).replace('-', " "))
    } else {
        title
    };

    let mut cover = series
        .as_ref()
        .map(series_image)
        .unwrap_or_default();
    if cover.is_empty() {
        cover = document
            .select(&selector(".comic-cover img"))
            .next()
            .map(|image| first_attr(image, &["src", "data-src"]))
            .unwrap_or_default();
    }
    if cover.is_empty() {
        cover = RE_COVER
            .captures(html)
            .and_then(|captures| captures.get(1))
            .map(|m| m.as_str().trim().to_string())
            .unwrap_or_default();
    }
    if !cover.is_empty() && !cover.starts_with("http://") && !cover.starts_with("https://") {
        cover = absolute(base, &cover);
    }

    let mut desc = series_text(&series, &["description", "abstract"]);
    if desc.is_empty() {
        desc = document
            .select(&selector("[data-summary-text]"))
            .next()
            .map(text_of)
            .unwrap_or_default();
    }
    if desc.is_empty() {
        desc = RE_DESC
            .captures(html)
            .and_then(|captures| captures.get(1))
            .map(|m| RE_TAGS.replace_all(m.as_str(), "").trim().to_string())
            .unwrap_or_default();
    }

    let mut genres = series
        .as_ref()
        .map(series_genres)
        .unwrap_or_default();
    let mut metadata = parse_komiku_definition_details(&document);
    let new_metadata = !metadata.is_empty();
    if metadata.is_empty() {
        for row in document.select(&selector("table.inftable tr")) {
            let cells: Vec<ElementRef<'_>> = row.select(&selector("td")).collect();
            if cells.len() >= 2 {
                let key = text_of(cells[0]);
                let value = text_of(cells[1]);
                if !key.is_empty() {
                    metadata.insert(key, value);
                }
            }
        }
    }
    if genres.is_empty() {
        for genre in document.select(&selector("ul.genre li")) {
            push_unique(&mut genres, &text_of(genre));
        }
    }
    if genres.is_empty() {
        if let Some(raw) = metadata
            .get("Genre:")
            .or_else(|| metadata.get("Genre"))
            .cloned()
        {
            for genre in raw.replace(',', "\n").split('\n') {
                push_unique(&mut genres, genre);
            }
        }
    }
    if new_metadata {
        if !genres.is_empty() {
            metadata.insert("Genre:".to_string(), genres.join(", "));
        }
        if let Some(value) = series.as_ref() {
            let alternate = series_alternate_names(value);
            if !alternate.is_empty()
                && metadata
                    .get("Judul Alternatif:")
                    .map(|current| current.trim().is_empty())
                    .unwrap_or(true)
            {
                metadata.insert("Judul Alternatif:".to_string(), alternate);
            }
        }
        if !title.is_empty() && !metadata.contains_key("Judul:") {
            metadata.insert("Judul:".to_string(), title.clone());
        }
    }

    let chapters = parse_chapters(html, &document, base);
    MangaDetail {
        title,
        cover,
        desc,
        genres,
        chapters,
        metadata,
        ..Default::default()
    }
}

pub(crate) fn has_detail_content(detail: &MangaDetail) -> bool {
    if !detail.cover.trim().is_empty()
        || !detail.desc.trim().is_empty()
        || !detail.genres.is_empty()
        || !detail.chapters.is_empty()
    {
        return true;
    }
    detail
        .metadata
        .iter()
        .any(|(key, value)| !key.starts_with('_') && !value.trim().is_empty())
}

async fn fetch_and_merge(slug: &str) -> Option<MangaDetail> {
    let existing = db::read_detail_exact(slug);
    let url = format!("https://komiku.to/manga/{slug}");
    let html = match fetch_html_status(&url).await {
        Ok(html) => html,
        Err((404, _)) => {
            if let Some(mut detail) = existing {
                detail
                    .metadata
                    .insert("is_deleted".to_string(), "true".to_string());
                let _ = db::write_detail(slug, &detail);
                return Some(detail);
            }
            return None;
        }
        Err(_) => return existing,
    };

    let mut fresh = parse_detail(&html, slug);
    if !has_detail_content(&fresh) {
        return existing;
    }
    let api_chapters = fetch_chapters_api(slug).await;
    apply_api_chapters(&mut fresh, api_chapters);
    if let Some(old) = existing {
        let old_is_adult = old.is_adult;
        let mut fresh_by_num: HashMap<String, Chapter> = HashMap::new();
        for chapter in std::mem::take(&mut fresh.chapters) {
            fresh_by_num.insert(format!("{:.10}", chapter.num), chapter);
        }
        let mut merged: Vec<Chapter> = Vec::with_capacity(old.chapters.len() + fresh_by_num.len());
        for old_chapter in old.chapters {
            let key = format!("{:.10}", old_chapter.num);
            if let Some(mut chapter) = fresh_by_num.remove(&key) {
                if chapter.url.is_empty() {
                    chapter.url = old_chapter.url;
                }
                if chapter.date.is_empty() {
                    chapter.date = old_chapter.date;
                }
                if chapter.label.is_empty() {
                    chapter.label = old_chapter.label;
                }
                merged.push(chapter);
            } else {
                merged.push(old_chapter);
            }
        }
        merged.extend(fresh_by_num.into_values());
        merged.sort_by(|a, b| {
            b.num
                .partial_cmp(&a.num)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        fresh.chapters = merged;
        if fresh.cover.is_empty() {
            fresh.cover = old.cover;
        }
        if fresh.desc.is_empty() {
            fresh.desc = old.desc;
        }
        if fresh.genres.is_empty() {
            fresh.genres = old.genres;
        }
        for (key, value) in old.metadata {
            if key.starts_with('_') || value.trim().is_empty() {
                continue;
            }
            fresh.metadata.entry(key).or_insert(value);
        }
        if fresh.is_adult.is_none() {
            fresh.is_adult = old_is_adult;
        }
    }

    crate::freshness::stamp_fetched(&mut fresh, crate::freshness::now());
    let _ = db::write_detail(slug, &fresh);
    Some(fresh)
}

fn schedule_bg_refresh(slug: String) {
    let mut refreshing = state().detail_refreshing.lock().unwrap();
    if !refreshing.insert(slug.clone()) {
        return;
    }
    drop(refreshing);
    tokio::spawn(async move {
        let _ = fetch_once(&slug, || fetch_and_merge(&slug)).await;
        state().detail_refreshing.lock().unwrap().remove(&slug);
    });
}

/// Removes the in-flight entry and wakes waiters if the leader future is
/// cancelled before finishing (e.g. the HTTP client disconnects).
struct InflightLeader {
    slug: String,
    entry: Arc<state::InflightDetail>,
    completed: bool,
}

impl Drop for InflightLeader {
    fn drop(&mut self) {
        if self.completed {
            return;
        }
        {
            let mut inflight = state().inflight_details.lock().unwrap();
            if let Some(current) = inflight.get(&self.slug) {
                if Arc::ptr_eq(current, &self.entry) {
                    inflight.remove(&self.slug);
                }
            }
        }
        self.entry.done.send_replace(true);
    }
}

/// Ensure only one Komiku fetch runs per slug at a time. Concurrent requests
/// wait up to 20 seconds and then use the same result.
async fn fetch_once<F, Fut>(slug: &str, fetch_fn: F) -> Option<MangaDetail>
where
    F: FnOnce() -> Fut,
    Fut: std::future::Future<Output = Option<MangaDetail>>,
{
    let (is_leader, entry) = {
        let mut inflight = state().inflight_details.lock().unwrap();
        if let Some(entry) = inflight.get(slug) {
            (false, entry.clone())
        } else {
            let entry = Arc::new(state::InflightDetail::new());
            inflight.insert(slug.to_string(), entry.clone());
            (true, entry)
        }
    };

    if !is_leader {
        let mut done = entry.done.subscribe();
        let finished =
            tokio::time::timeout(Duration::from_secs(20), done.wait_for(|value| *value)).await;
        if finished.is_err() {
            return None;
        }
        return entry.result.lock().unwrap().clone();
    }

    let mut leader = InflightLeader {
        slug: slug.to_string(),
        entry: entry.clone(),
        completed: false,
    };

    let result = fetch_fn().await;
    *entry.result.lock().unwrap() = result.clone();
    entry.done.send_replace(true);
    leader.completed = true;

    // Keep sharing the result for a few seconds, then release the entry.
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(5)).await;
        let mut inflight = state().inflight_details.lock().unwrap();
        if let Some(current) = inflight.get(&leader.slug) {
            if Arc::ptr_eq(current, &leader.entry) {
                inflight.remove(&leader.slug);
            }
        }
    });

    result
}

pub fn schedule_home_scrape() {
    if state().home_refreshing.swap(true, Ordering::SeqCst) {
        return;
    }
    tokio::spawn(async {
        match home_sections().await {
            Ok(sections) if !sections.is_empty() => {
                let _ = db::write_home(&Value::Array(sections.clone()));
                let mut names = Vec::new();
                for section in &sections {
                    let title = section
                        .get("title")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    if !title.to_ascii_lowercase().starts_with("komik ") {
                        continue;
                    }
                    let genre_name = title[6..].trim().to_string();
                    if filters::GENRE_SECTION_SKIP_KEYWORDS
                        .iter()
                        .any(|keyword| genre_name.to_ascii_lowercase().contains(keyword))
                    {
                        continue;
                    }
                    names.push(genre_name);
                }
                if !names.is_empty() {
                    crate::external::warm_external_genre_cache(names, 8);
                }
                println!("[BACKGROUND] Successfully scraped and cached home page.");
            }
            Ok(_) => eprintln!("[BACKGROUND] Home scrape produced no sections."),
            Err(err) => eprintln!("[BACKGROUND] Failed to scrape home page: {err}"),
        }
        state().home_refreshing.store(false, Ordering::SeqCst);
    });
}

pub async fn detail(slug: &str, filters: &UserFilters) -> Result<Value, (u16, Value)> {
    if !slug.chars().all(|character| {
        character.is_ascii_alphanumeric() || character == '-' || character == '_' || character == '%'
    }) {
        return Err((400, json!({"error": "Invalid slug"})));
    }

    let db_row = db::read_detail_exact(slug);
    let request_count = state::count_request(slug);
    let completed = db_row
        .as_ref()
        .map(|detail| {
            is_manga_completed(&detail.metadata)
                && crate::freshness::is_detail_complete(detail)
                && crate::freshness::has_complete_chapter_list(detail)
        })
        .unwrap_or(false);

    let detail = if completed {
        db_row.clone().unwrap()
    } else if request_count < 5 {
        match fetch_once(slug, || fetch_and_merge(slug)).await {
            Some(detail) => detail,
            None => db_row.clone().ok_or_else(|| {
                (
                    503,
                    json!({"error": "Gagal mengambil data dari Komiku dan tidak ada cache."}),
                )
            })?,
        }
    } else if let Some(row) = db_row.clone() {
        let last_updated = row
            .metadata
            .get("_last_updated")
            .and_then(|value| value.parse::<f64>().ok())
            .unwrap_or(0.0);
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_secs_f64())
            .unwrap_or(0.0);
        if now - last_updated > 3600.0 {
            schedule_bg_refresh(slug.to_string());
        }
        row
    } else {
        fetch_once(slug, || fetch_and_merge(slug))
            .await
            .ok_or_else(|| (503, json!({"error": "Gagal mengambil data manga."})))?
    };

    if let Some(reason) = util::is_manga_blocked(&detail.genres, &detail.metadata, filters) {
        return Err((
            403,
            crate::blocked_payload(
                &detail.genres,
                &detail.metadata,
                filters,
                &reason,
                crate::blocked_identity(
                    &detail.title,
                    &detail.cover,
                    &detail.desc,
                    &detail.genres,
                    &detail.metadata,
                    &detail.source,
                    &detail.source_label,
                    &[],
                ),
            ),
        ));
    }

    let mut value = detail.to_value();
    crate::util::translate_covers(&mut value);
    Ok(value)
}

/// Fetch a manga detail page and extract its cover URL. Used by the startup
/// resolver for local cover folders whose original URL is unknown.
pub async fn resolve_cover_url(slug: &str) -> Option<String> {
    if slug.is_empty() {
        return None;
    }
    let url = format!("https://komiku.to/manga/{slug}");
    let html = fetch_html(&url).await.ok()?;
    let cover = parse_detail(&html, slug).cover;
    if !cover.trim().is_empty() {
        return Some(cover);
    }
    RE_COVER
        .captures(&html)
        .and_then(|captures| captures.get(1))
        .map(|m| m.as_str().trim().to_string())
        .filter(|cover| !cover.is_empty())
}

fn parse_payload_pages(html: &str) -> Vec<String> {
    let mut pages: Vec<String> = Vec::new();
    let marker = html
        .find("pages:{chapter_id")
        .or_else(|| html.find("\"pages\":{"));
    let Some(index) = marker else {
        return pages;
    };
    let mut tail = &html[index..];
    if let Some(end) = tail
        .find(",locked:")
        .or_else(|| tail.find("\"locked\":"))
    {
        tail = &tail[..end];
    }
    for captures in RE_PAYLOAD_PAGE_ITEM.captures_iter(tail) {
        push_allowed_page(&mut pages, captures.get(1).map(|m| m.as_str()).unwrap_or(""));
    }
    if pages.is_empty() {
        for captures in RE_PAYLOAD_PAGE_SRC.captures_iter(tail) {
            push_allowed_page(&mut pages, captures.get(1).map(|m| m.as_str()).unwrap_or(""));
        }
    }
    pages
}

fn push_allowed_page(pages: &mut Vec<String>, source: &str) {
    if source.is_empty() || pages.iter().any(|page| page == source) {
        return;
    }
    let allowed = Url::parse(source)
        .ok()
        .and_then(|url| url.host_str().map(util::is_allowed_image_host))
        .unwrap_or(false);
    if allowed {
        pages.push(source.to_string());
    }
}

pub async fn chapter_pages(url: &str) -> Result<(String, Vec<String>), String> {
    if let Some(cached) = db::read_chapter_pages(url) {
        return Ok(cached);
    }
    let html = fetch_html(url).await?;
    let title = RE_TITLE_TAG
        .captures(&html)
        .and_then(|captures| captures.get(1))
        .map(|m| m.as_str().replace(" - Komiku", "").trim().to_string())
        .filter(|title| !title.is_empty())
        .unwrap_or_else(|| "Chapter".to_string());
    let document = Html::parse_document(&html);
    let mut pages: Vec<String> = Vec::new();

    // Komiku now places lazy images (often on img.mangaku.top) inside the
    // reader container with class `klazy ww`, and `data-src` may come before
    // `class`. A DOM query handles that order and keeps unrelated images out.
    if let Some(reader) = document.select(&selector("#Baca_Komik")).next() {
        for image in reader.select(&selector("img.klazy, img.ww")) {
            let source = first_attr(image, &["data-src", "src"]);
            if source.starts_with("http") && !pages.iter().any(|page| page == &source) {
                pages.push(source);
            }
        }
    }

    // Legacy Komiku chapter pages used plain <img src="https://img.komiku.org/...">.
    if pages.is_empty() {
        for captures in RE_IMG_KOMIKU.captures_iter(&html) {
            let source = captures.get(1).map(|m| m.as_str()).unwrap_or("");
            if !source.is_empty() && !pages.iter().any(|page| page == source) {
                pages.push(source.to_string());
            }
        }
    }

    // New Komiku chapters are rendered by SvelteKit and embed the page list in
    // the hydration payload as `pages:{... pages:[{src:"https://..."}]}`.
    if pages.is_empty() {
        pages = parse_payload_pages(&html);
    }

    pages.truncate(300);
    if !pages.is_empty() {
        let _ = db::write_chapter_pages(url, &title, &pages);
    }
    Ok((title, pages))
}

pub fn extract_manga_slug(chapter_url: &str) -> String {
    static RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"-ch(?:apter)?-\d+.*$").unwrap());
    let Ok(parsed) = Url::parse(chapter_url) else {
        return String::new();
    };
    let path = parsed.path().trim_matches('/');
    if path.is_empty() {
        return String::new();
    }
    let chapter_slug = path.split('/').next_back().unwrap_or("");
    RE.replace(chapter_slug, "").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn shares_concurrent_detail_fetch() {
        let slug = "toonamora-single-flight-test";
        let calls = Arc::new(AtomicUsize::new(0));

        let mut tasks = Vec::new();
        for _ in 0..8 {
            let calls = calls.clone();
            tasks.push(tokio::spawn(async move {
                fetch_once(slug, || async {
                    calls.fetch_add(1, Ordering::SeqCst);
                    tokio::time::sleep(Duration::from_millis(400)).await;
                    Some(MangaDetail {
                        title: "Single Flight".to_string(),
                        ..Default::default()
                    })
                })
                .await
            }));
        }

        let mut results = Vec::new();
        for task in tasks {
            results.push(task.await.unwrap());
        }

        assert_eq!(calls.load(Ordering::SeqCst), 1);
        assert!(results.iter().all(|result| {
            result.as_ref().map(|detail| detail.title.as_str()) == Some("Single Flight")
        }));
    }

    #[test]
    fn detects_completed_statuses_from_metadata() {
        for status in ["Tamat", "Completed", "complete", "finished", "END"] {
            let metadata = BTreeMap::from([("Status:".to_string(), status.to_string())]);
            assert!(is_manga_completed(&metadata), "{status}");
        }
        for status in ["Ongoing", "Hiatus", ""] {
            let metadata = BTreeMap::from([("Status:".to_string(), status.to_string())]);
            assert!(!is_manga_completed(&metadata), "{status}");
        }
    }

    #[test]
    fn parses_chapters_api_payload() {
        let body = r#"{
            "redirect": null,
            "chapters": [
                {"id": 417099, "number": 1, "slug": "chapter-1", "published_at": "2026-12-17T08:36:36.000Z", "is_premium": false, "page_count": 81},
                {"id": 417100, "number": 2.1, "slug": "chapter-2.1", "published_at": "2026-12-17T08:36:07.000Z", "is_premium": false, "page_count": 28},
                {"id": 417101, "number": 2.2, "slug": "chapter-2.2", "published_at": "2026-12-17T08:35:55.000Z", "is_premium": false, "page_count": 33}
            ],
            "total": 3,
            "upcoming": null
        }"#;
        let chapters = parse_chapters_api(body, "bestia-sanda-makoto");
        assert_eq!(chapters.len(), 3);
        assert_eq!(chapters[0].num, 2.2);
        assert_eq!(chapters[0].label, "Chapter 2.2");
        assert_eq!(chapters[0].date, "17/12/2026");
        assert_eq!(
            chapters[0].url,
            "https://komiku.to/bestia-sanda-makoto-chapter-2.2"
        );
        assert_eq!(chapters[1].num, 2.1);
        assert_eq!(chapters[1].label, "Chapter 2.1");
        assert_eq!(chapters[2].num, 1.0);
        assert_eq!(
            chapters[2].url,
            "https://komiku.to/bestia-sanda-makoto-chapter-1"
        );
    }

    #[test]
    fn malformed_or_empty_api_chapters_are_ignored() {
        assert!(parse_chapters_api("not json", "judul").is_empty());
        assert!(parse_chapters_api(r#"{"chapters":[]}"#, "judul").is_empty());
        assert!(parse_chapters_api(r#"{"chapters":"x"}"#, "judul").is_empty());
        assert!(
            parse_chapters_api(
                r#"{"chapters":[{"number":null,"slug":"chapter-1"}]}"#,
                "judul"
            )
            .is_empty()
        );
    }

    #[test]
    fn merges_api_and_html_chapters_with_fallback() {
        let html_chapters = vec![
            Chapter {
                num: 2.0,
                url: "https://komiku.to/judul-chapter-2".to_string(),
                label: "Chapter 2".to_string(),
                date: "17/12/2026".to_string(),
            },
            Chapter {
                num: 1.0,
                url: "https://komiku.org/judul-chapter-1/".to_string(),
                label: "Chapter 1 HTML".to_string(),
                date: "24/05/2025".to_string(),
            },
        ];
        let api_chapters = vec![Chapter {
            num: 1.0,
            url: "https://komiku.to/judul-chapter-1".to_string(),
            label: "Chapter 1".to_string(),
            date: String::new(),
        }];
        let merged = merge_chapters(api_chapters, html_chapters.clone());
        assert_eq!(merged.len(), 2);
        assert_eq!(merged[0].num, 2.0);
        assert_eq!(merged[0].date, "17/12/2026");
        assert_eq!(merged[1].num, 1.0);
        assert_eq!(merged[1].url, "https://komiku.to/judul-chapter-1");
        assert_eq!(merged[1].label, "Chapter 1");
        assert_eq!(merged[1].date, "24/05/2025");

        let mut detail = MangaDetail {
            chapters: html_chapters,
            ..Default::default()
        };
        assert!(!apply_api_chapters(&mut detail, None));
        assert_eq!(detail.chapters.len(), 2);
        assert!(!detail.metadata.contains_key("_chapters_complete"));
        assert!(!apply_api_chapters(&mut detail, Some(Vec::new())));
        assert!(!detail.metadata.contains_key("_chapters_complete"));

        let api = vec![Chapter {
            num: 3.0,
            url: "https://komiku.to/panjang-chapter-3".to_string(),
            label: "Chapter 3".to_string(),
            date: "20/12/2026".to_string(),
        }];
        assert!(apply_api_chapters(&mut detail, Some(api)));
        assert_eq!(
            detail.metadata.get("_chapters_complete").map(String::as_str),
            Some("true")
        );
        assert_eq!(detail.chapters.len(), 3);
        assert_eq!(detail.chapters[0].num, 3.0);
        assert_eq!(detail.chapters[2].num, 1.0);
    }

    #[test]
    fn parses_nested_h1_title_with_unicode() {
        let html = r#"<html><body><h1><span>Komik <span itemprop="name">Tokyo卍Revengers</span></span></h1><p class="desc">Sinopsis.</p></body></html>"#;
        let detail = parse_detail(html, "tokyo%e5%8d%8drevengers");
        assert_eq!(detail.title, "Tokyo卍Revengers");
    }

    #[test]
    fn parses_new_komiku_markup() {
        let html = r##"
        <html><head>
        <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"ComicSeries",
         "name":"Bestia (SANDA Makoto)","alternateName":["Bestia"],
         "image":"https://image.komiku.to/pub/bestia/cover.webp",
         "description":"Sinopsis Bestia.","genre":["Action","Fantasy"]}
        </script></head><body>
          <h1 id="comic-title">Komik Bestia (SANDA Makoto)</h1>
          <dl data-summary-details>
            <dt>Status</dt><dd>Completed</dd>
            <dt>Genre</dt><dd><a href="/genre/action">Action</a> <a href="/genre/fantasy">Fantasy</a></dd>
            <dt>Tema</dt><dd>Fantasy</dd>
            <dt>Tipe</dt><dd>Manga</dd>
          </dl>
          <dl data-comic-details>
            <dt>Judul Alternatif</dt><dd>Bestia</dd>
            <dt>Terbaru</dt><dd>Chapter 2.2 · 17/12/2026</dd>
          </dl>
          <div data-chapter-list>
            <ol>
              <li class="chapter-row"><a href="/bestia-sanda-makoto-chapter-2.2"><span class="visit">Chapter 2.2</span><time datetime="2026-12-17T08:35:55.000Z">17/12/2026</time></a></li>
              <li class="chapter-row"><a href="/bestia-sanda-makoto-chapter-2"><span class="visit">Chapter 2</span><time datetime="2026-12-17T08:35:55.000Z">17/12/2026</time></a></li>
              <li class="chapter-row"><a href="/bestia-sanda-makoto-chapter-1"><span class="visit">Chapter 1</span><time datetime="2026-12-17T08:35:55.000Z">17/12/2026</time></a></li>
            </ol>
          </div>
        </body></html>
        "##;
        let detail = parse_detail(html, "bestia-sanda-makoto");
        assert_eq!(detail.title, "Bestia (SANDA Makoto)");
        assert_eq!(
            detail.cover,
            "https://image.komiku.to/pub/bestia/cover.webp"
        );
        assert_eq!(detail.desc, "Sinopsis Bestia.");
        assert_eq!(detail.genres, vec!["Action", "Fantasy"]);
        assert_eq!(
            detail.metadata.get("Status:").map(String::as_str),
            Some("Completed")
        );
        assert_eq!(
            detail.metadata.get("Tipe:").map(String::as_str),
            Some("Manga")
        );
        assert_eq!(
            detail.metadata.get("Tema:").map(String::as_str),
            Some("Fantasy")
        );
        assert_eq!(
            detail.metadata.get("Judul Alternatif:").map(String::as_str),
            Some("Bestia")
        );
        assert_eq!(
            detail.metadata.get("Genre:").map(String::as_str),
            Some("Action, Fantasy")
        );
        assert_eq!(detail.chapters.len(), 3);
        assert_eq!(detail.chapters[0].num, 2.2);
        assert_eq!(detail.chapters[0].date, "17/12/2026");
        assert_eq!(
            detail.chapters[0].url,
            "https://komiku.to/bestia-sanda-makoto-chapter-2.2"
        );
    }

    #[test]
    fn parses_new_chapter_payload_pages() {
        let html = r#"<script>
            let data = [{"chapter":{},"pages":{chapter_id:417101,pages:[
              {page_number:1,src:"https://img.mangaku.top/upload5/bestia/2.2/2026-12-17/1.webp"},
              {page_number:2,src:"https://img.mangaku.top/upload5/bestia/2.2/2026-12-17/2.webp"}
            ]}}];
        </script>"#;
        let pages = parse_payload_pages(html);
        assert_eq!(
            pages,
            vec![
                "https://img.mangaku.top/upload5/bestia/2.2/2026-12-17/1.webp",
                "https://img.mangaku.top/upload5/bestia/2.2/2026-12-17/2.webp",
            ]
        );
    }

    #[test]
    fn decodes_percent_encoded_slug_when_h1_missing() {
        let detail = parse_detail("<html><body></body></html>", "tokyo%e5%8d%8drevengers");
        assert_eq!(detail.title, "tokyo卍revengers");
    }

    #[test]
    fn sequence_ratio_matches_reference_values() {
        // Reference values from standard sequence-matcher ratios.
        let cases = [
            ("solo", "solo leveling", 0.4705882353),
            ("one piece", "one peace", 0.8888888889),
            ("naruto", "boruto", 0.6666666667),
            ("tower of god", "tower of god", 1.0),
            ("helmut", "helmut the forsaken child", 0.3870967742),
            (
                "omniscient reader",
                "omniscient readers viewpoint",
                0.7555555556,
            ),
            ("", "", 1.0),
            ("abc", "", 0.0),
        ];
        for (a, b, expected) in cases {
            let ratio = sequence_ratio(a, b);
            assert!(
                (ratio - expected).abs() < 1e-9,
                "ratio({a:?}, {b:?}) = {ratio}, expected {expected}"
            );
        }
    }
}
