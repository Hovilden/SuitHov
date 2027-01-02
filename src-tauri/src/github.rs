//! Cliente público de GitHub para SuitHov.
//!
//! - Solo consulta repositorios públicos de `Hovilden`.
//! - Nunca lee tokens ni credenciales: usa peticiones anónimas con ETag.
//! - Mantiene una caché persistente de respuestas para que los refrescos
//!   normales no consuman cuota (los 304 no cuentan contra el límite).

use crate::catalog::{
    app_id_from_repo, category_for, clean_github_description, curated_description, icon_url_for,
    is_launcher_repo, normalize_version, platform_order, platforms_from_assets,
    sort_and_mark_assets, strip_releases_suffix,
};
use crate::models::{
    AppEntry, AssetInfo, Catalog, ReleaseInfo, OWNER,
};
use reqwest::blocking::Client;
use reqwest::header::{HeaderMap, ACCEPT, ETAG, IF_NONE_MATCH, USER_AGENT};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const USER_AGENT_VALUE: &str = "SuitHov/0.1.4 (+https://github.com/Hovilden/SuitHov)";

pub fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[derive(Clone, Debug)]
pub struct FetchError {
    pub message: String,
    pub rate_limited: bool,
    pub rate_reset: Option<u64>,
}

impl FetchError {
    fn network(msg: impl Into<String>) -> Self {
        Self { message: msg.into(), rate_limited: false, rate_reset: None }
    }
    fn not_found() -> Self {
        Self { message: "No encontrado".to_string(), rate_limited: false, rate_reset: None }
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct HttpCache {
    #[serde(default)]
    pub entries: HashMap<String, CacheEntry>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct CacheEntry {
    pub etag: Option<String>,
    pub body: String,
    pub fetched_at: u64,
}

impl HttpCache {
    pub fn load(path: &Path) -> Self {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|s| serde_json::from_str::<HttpCache>(&s).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, path: &Path) {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(json) = serde_json::to_string(self) {
            let tmp = path.with_extension("json.tmp");
            if std::fs::write(&tmp, json).is_ok() {
                let _ = std::fs::rename(tmp, path);
            }
        }
    }
}

pub fn api_client() -> Result<Client, FetchError> {
    Client::builder()
        .user_agent(USER_AGENT_VALUE)
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|e| FetchError::network(format!("No se pudo preparar la conexión: {e}")))
}

// ---------------------------------------------------------------------------
// Estructuras crudas de la API pública de GitHub
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, Deserialize)]
pub struct GhOwner {
    #[serde(default)]
    pub login: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct GhLicense {
    #[serde(default)]
    pub spdx_id: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct GhRepo {
    pub name: String,
    pub full_name: String,
    #[serde(default)]
    pub html_url: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub language: Option<String>,
    #[serde(default)]
    pub stargazers_count: u32,
    #[serde(default)]
    pub topics: Vec<String>,
    #[serde(default)]
    pub license: Option<GhLicense>,
    #[serde(default)]
    pub homepage: Option<String>,
    #[serde(default = "default_branch_name")]
    pub default_branch: String,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub pushed_at: Option<String>,
    #[serde(default)]
    pub archived: bool,
    #[serde(default)]
    pub fork: bool,
    #[serde(default)]
    pub private: bool,
    #[serde(default)]
    pub owner: Option<GhOwner>,
}

fn default_branch_name() -> String {
    "main".to_string()
}

#[derive(Clone, Debug, Deserialize)]
pub struct GhAsset {
    pub id: u64,
    pub name: String,
    #[serde(default)]
    pub size: u64,
    #[serde(default)]
    pub browser_download_url: String,
    #[serde(default)]
    pub content_type: Option<String>,
    #[serde(default)]
    pub digest: Option<String>,
    #[serde(default)]
    pub download_count: u64,
}

#[derive(Clone, Debug, Deserialize)]
pub struct GhRelease {
    #[serde(default)]
    pub tag_name: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub body: Option<String>,
    #[serde(default)]
    pub html_url: String,
    #[serde(default)]
    pub published_at: Option<String>,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub prerelease: bool,
    #[serde(default)]
    pub draft: bool,
    #[serde(default)]
    pub assets: Vec<GhAsset>,
}

#[derive(Clone, Debug)]
struct HeaderMeta {
    rate_remaining: Option<u32>,
    rate_reset: Option<u64>,
    from_cache: bool,
}

fn header_meta(headers: &HeaderMap) -> HeaderMeta {
    let num = |name: &str| -> Option<u64> {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.trim().parse::<u64>().ok())
    };
    HeaderMeta {
        rate_remaining: num("x-ratelimit-remaining").map(|n| n as u32),
        rate_reset: num("x-ratelimit-reset"),
        from_cache: false,
    }
}

fn rate_error(status: u16, headers: &HeaderMap) -> Option<FetchError> {
    let remaining = headers
        .get("x-ratelimit-remaining")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<u32>().ok());
    let reset = headers
        .get("x-ratelimit-reset")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<u64>().ok());
    if status == 429 || (status == 403 && remaining == Some(0)) {
        return Some(FetchError {
            message: "GitHub limitó temporalmente las peticiones públicas desde esta red (límite de 60/hora). Se mostrará la última copia disponible.".to_string(),
            rate_limited: true,
            rate_reset: reset,
        });
    }
    if status == 403 {
        let body = headers
            .get("x-github-message")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        if body.to_ascii_lowercase().contains("rate limit") {
            return Some(FetchError {
                message: "GitHub limitó temporalmente las peticiones públicas desde esta red. Se mostrará la última copia disponible.".to_string(),
                rate_limited: true,
                rate_reset: reset,
            });
        }
    }
    None
}

fn cached_get(
    client: &Client,
    cache: &mut HttpCache,
    url: &str,
    accept: &str,
    stale_on_error: bool,
) -> Result<(String, HeaderMeta), FetchError> {
    let cached = cache.entries.get(url).cloned();
    // Petición anónima: nunca se añade cabecera Authorization ni se leen tokens.
    let mut req = client
        .get(url)
        .header(ACCEPT, accept)
        .header(USER_AGENT, USER_AGENT_VALUE);
    if let Some(entry) = &cached {
        if let Some(etag) = &entry.etag {
            req = req.header(IF_NONE_MATCH, etag);
        }
    }
    let response = match req.send() {
        Ok(r) => r,
        Err(err) => {
            if stale_on_error {
                if let Some(entry) = cached {
                    return Ok((
                        entry.body,
                        HeaderMeta { rate_remaining: None, rate_reset: None, from_cache: true },
                    ));
                }
            }
            return Err(FetchError::network(format!("Sin conexión con GitHub: {err}")));
        }
    };
    let status = response.status().as_u16();
    let headers = response.headers().clone();
    if status == 304 {
        if let Some(entry) = cached {
            let mut meta = header_meta(&headers);
            meta.from_cache = true;
            return Ok((entry.body, meta));
        }
        return Err(FetchError::network("GitHub respondió 304 sin copia local"));
    }
    if status == 404 {
        return Err(FetchError::not_found());
    }
    if let Some(err) = rate_error(status, &headers) {
        if stale_on_error {
            if let Some(entry) = cached {
                return Ok((
                    entry.body,
                    HeaderMeta { rate_remaining: err.rate_reset.map(|_| 0), rate_reset: err.rate_reset, from_cache: true },
                ));
            }
        }
        return Err(err);
    }
    if !(200..300).contains(&status) {
        return Err(FetchError::network(format!("GitHub respondió HTTP {status}")));
    }
    let meta = header_meta(&headers);
    let etag = headers.get(ETAG).and_then(|v| v.to_str().ok()).map(|s| s.to_string());
    let body = response
        .text()
        .map_err(|e| FetchError::network(format!("No se pudo leer la respuesta de GitHub: {e}")))?;
    cache.entries.insert(
        url.to_string(),
        CacheEntry { etag, body: body.clone(), fetched_at: now_unix() },
    );
    Ok((body, meta))
}

fn cached_get_json(
    client: &Client,
    cache: &mut HttpCache,
    url: &str,
) -> Result<(Value, HeaderMeta), FetchError> {
    let (body, meta) = cached_get(client, cache, url, "application/vnd.github+json", false)?;
    let value: Value = serde_json::from_str(&body)
        .map_err(|e| FetchError::network(format!("Respuesta JSON inválida de GitHub: {e}")))?;
    Ok((value, meta))
}

fn fetch_readme(
    client: &Client,
    cache: &mut HttpCache,
    repo: &GhRepo,
) -> Option<(String, String)> {
    let candidates = ["README.md", "readme.md", "Readme.md", "README.MD", "LEEME.md"];
    for file in candidates {
        let url = format!(
            "https://raw.githubusercontent.com/{}/{}/{}",
            repo.full_name, repo.default_branch, file
        );
        match cached_get(client, cache, &url, "text/plain", true) {
            Ok((body, _)) => return Some((body, url)),
            Err(err) if err.message == "No encontrado" => continue,
            Err(_) => {
                // Si es un error de red pero hay copia en caché, cached_get ya la devolvió.
                continue;
            }
        }
    }
    None
}

// ---------------------------------------------------------------------------
// Construcción del catálogo (lógica pura, testeable)
// ---------------------------------------------------------------------------

/// Ensambla el catálogo a partir de datos ya descargados.
#[allow(clippy::too_many_arguments)]
pub fn assemble_catalog(
    repos: Vec<GhRepo>,
    mut release_results: HashMap<String, Result<Vec<GhRelease>, String>>,
    readmes: HashMap<String, (String, String)>,
    previous: Option<&Catalog>,
    seed_warnings: Vec<String>,
    fetched_at: u64,
    rate_remaining: Option<u32>,
    rate_reset: Option<u64>,
) -> Catalog {
    let mut warnings = seed_warnings;
    let mut groups: Vec<Group> = Vec::new();
    let mut repo_by_name: HashMap<String, GhRepo> = HashMap::new();
    for repo in repos {
        // Solo proyectos propios, públicos y que no sean forks.
        if repo.private || repo.fork {
            continue;
        }
        if let Some(owner) = &repo.owner {
            if !owner.login.eq_ignore_ascii_case(OWNER) {
                continue;
            }
        }
        repo_by_name.insert(repo.full_name.clone(), repo.clone());
        let key = app_id_from_repo(&repo.name);
        let is_rel = strip_releases_suffix(&repo.name).is_some();
        if let Some(group) = groups.iter_mut().find(|g| g.key == key) {
            if is_rel {
                group.release_repos.push(repo);
            } else {
                group.primary = Some(repo);
            }
        } else {
            let mut group = Group { key, primary: None, release_repos: Vec::new() };
            if is_rel {
                group.release_repos.push(repo);
            } else {
                group.primary = Some(repo);
            }
            groups.push(group);
        }
    }

    let previous_app = |id: &str| previous.and_then(|c| c.find_app(id)).cloned();
    let mut apps: Vec<AppEntry> = Vec::new();

    for group in groups {
        let meta_repo = match (&group.primary, group.release_repos.first()) {
            (Some(p), _) => p.clone(),
            (None, Some(r)) => r.clone(),
            (None, None) => continue,
        };
        let id = group.key.clone();
        let display_name = strip_releases_suffix(&meta_repo.name)
            .unwrap_or(&meta_repo.name)
            .to_string();
        let is_release_repo = group.primary.is_none() && !group.release_repos.is_empty();
        let is_launcher = is_launcher_repo(&meta_repo.name);

        // Reunir releases de todos los repositorios del grupo.
        let mut all_releases: Vec<ReleaseInfo> = Vec::new();
        let mut seen_tags: HashSet<String> = HashSet::new();
        let mut releases_from_network_ok = false;
        let mut repos_for_releases: Vec<String> = Vec::new();
        if let Some(p) = &group.primary {
            repos_for_releases.push(p.full_name.clone());
        }
        for r in &group.release_repos {
            if !repos_for_releases.contains(&r.full_name) {
                repos_for_releases.push(r.full_name.clone());
            }
        }
        for repo_name in &repos_for_releases {
            match release_results.remove(repo_name) {
                Some(Ok(raw_releases)) => {
                    releases_from_network_ok = true;
                    for raw in raw_releases {
                        if raw.draft || raw.prerelease {
                            continue;
                        }
                        let release = convert_release(raw);
                        if seen_tags.insert(release.tag.clone()) {
                            all_releases.push(release);
                        }
                    }
                }
                Some(Err(err)) => {
                    warnings.push(format!("No se pudieron actualizar las releases de {repo_name}: {err}"));
                }
                None => {}
            }
        }
        let prev = previous_app(&id);
        all_releases.sort_by(|a, b| b.published_at.cmp(&a.published_at).then(b.tag.cmp(&a.tag)));
        if !repos_for_releases.is_empty() && !releases_from_network_ok {
            if let Some(prev) = &prev {
                if !prev.releases.is_empty() {
                    all_releases = prev.releases.clone();
                }
            }
        }

        // README: primero el repo principal, luego los de releases, luego el anterior.
        let mut readme = String::new();
        let mut readme_url = format!("{}/blob/{}/README.md", meta_repo.html_url, meta_repo.default_branch);
        let mut readme_found = false;
        let mut readme_order: Vec<&GhRepo> = Vec::new();
        if let Some(p) = &group.primary {
            readme_order.push(p);
        }
        for r in &group.release_repos {
            readme_order.push(r);
        }
        for repo in readme_order {
            if let Some((text, url)) = readmes.get(&repo.full_name) {
                readme = text.clone();
                readme_url = url.clone();
                readme_found = true;
                break;
            }
        }
        if !readme_found {
            if let Some(prev) = &prev {
                if !prev.readme.is_empty() {
                    readme = prev.readme.clone();
                    readme_url = prev.readme_url.clone();
                }
            }
        }

        let mut platforms: Vec<String> = Vec::new();
        for rel in &all_releases {
            for p in platforms_from_assets(&rel.assets) {
                if !platforms.contains(&p) {
                    platforms.push(p);
                }
            }
        }
        platforms.sort_by_key(|p| platform_order(p));

        let license = meta_repo
            .license
            .as_ref()
            .and_then(|l| l.spdx_id.clone().filter(|s| s != "NOASSERTION").or_else(|| l.name.clone()));

        let description = curated_description(&id)
            .map(|s| s.to_string())
            .unwrap_or_else(|| {
                let cleaned = clean_github_description(&display_name, meta_repo.description.as_deref().unwrap_or(""));
                if cleaned.is_empty() {
                    format!("Proyecto público de {OWNER}.")
                } else {
                    cleaned
                }
            });

        let topics: Vec<String> = meta_repo
            .topics
            .iter()
            .map(|t| t.trim().to_lowercase())
            .filter(|t| !t.is_empty())
            .take(8)
            .collect();
        let category = category_for(&id, &meta_repo.name, &description, &topics);

        let releases_repo = if is_release_repo {
            None
        } else {
            group
                .release_repos
                .first()
                .map(|r| r.full_name.clone())
                .filter(|r| r != &meta_repo.full_name)
        };

        let pushed_at = meta_repo
            .pushed_at
            .clone()
            .unwrap_or_else(|| meta_repo.updated_at.clone());

        apps.push(AppEntry {
            id: id.clone(),
            name: meta_repo.name.clone(),
            display_name,
            repo: meta_repo.full_name.clone(),
            releases_repo,
            repo_url: if meta_repo.html_url.is_empty() {
                format!("https://github.com/{}", meta_repo.full_name)
            } else {
                meta_repo.html_url.clone()
            },
            description,
            category,
            language: meta_repo.language.clone(),
            stars: meta_repo.stargazers_count,
            topics,
            license,
            homepage: meta_repo.homepage.clone().filter(|h| !h.trim().is_empty()),
            created_at: meta_repo.created_at.clone(),
            updated_at: meta_repo.updated_at.clone(),
            pushed_at,
            default_branch: meta_repo.default_branch.clone(),
            is_launcher,
            archived: meta_repo.archived,
            is_release_repo,
            icon_url: icon_url_for(&id),
            readme,
            readme_url,
            releases: all_releases,
            platforms,
        });
    }

    // Más recientes primero; sin releases van después, por último push.
    apps.sort_by(|a, b| {
        let a_has = a.latest().is_some();
        let b_has = b.latest().is_some();
        match (a_has, b_has) {
            (true, true) => {
                let ad = a.latest().map(|r| r.published_at.as_str()).unwrap_or("");
                let bd = b.latest().map(|r| r.published_at.as_str()).unwrap_or("");
                bd.cmp(ad).then_with(|| a.display_name.to_lowercase().cmp(&b.display_name.to_lowercase()))
            }
            (true, false) => std::cmp::Ordering::Less,
            (false, true) => std::cmp::Ordering::Greater,
            (false, false) => b.pushed_at.cmp(&a.pushed_at),
        }
    });

    Catalog {
        owner: OWNER.to_string(),
        fetched_at,
        checked_at: fetched_at,
        rate_remaining,
        rate_reset,
        source: "live".to_string(),
        warnings,
        apps,
    }
}

struct Group {
    key: String,
    primary: Option<GhRepo>,
    release_repos: Vec<GhRepo>,
}

fn convert_release(raw: GhRelease) -> ReleaseInfo {
    let tag = raw.tag_name.trim().to_string();
    let name = raw.name.clone().filter(|s| !s.trim().is_empty()).unwrap_or_else(|| tag.clone());
    let version = normalize_version(&tag, &name);
    let published_at = raw
        .published_at
        .clone()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| raw.created_at.clone());
    let mut assets: Vec<AssetInfo> = raw
        .assets
        .into_iter()
        .filter(|a| !a.name.trim().is_empty() && !a.browser_download_url.trim().is_empty())
        .map(|a| {
            let (platform, kind, installable) = crate::catalog::classify_asset(&a.name);
            AssetInfo {
                id: a.id,
                name: a.name,
                size: a.size,
                download_url: a.browser_download_url,
                content_type: a.content_type,
                digest: a.digest,
                platform: platform.to_string(),
                kind: kind.to_string(),
                installable,
                preferred: false,
                download_count: a.download_count,
            }
        })
        .collect();
    sort_and_mark_assets(&mut assets);
    ReleaseInfo {
        tag,
        version,
        name,
        body: raw.body.unwrap_or_default(),
        html_url: raw.html_url,
        published_at,
        prerelease: false,
        assets,
    }
}

// ---------------------------------------------------------------------------
// Descarga en vivo
// ---------------------------------------------------------------------------

fn fetch_repos(client: &Client, cache: &mut HttpCache) -> Result<(Vec<GhRepo>, HeaderMeta), FetchError> {
    let mut all: Vec<GhRepo> = Vec::new();
    let mut last_meta = HeaderMeta { rate_remaining: None, rate_reset: None, from_cache: false };
    for page in 1..=5 {
        let url = format!(
            "https://api.github.com/users/{OWNER}/repos?per_page=100&type=owner&sort=updated&page={page}"
        );
        let (value, meta) = cached_get_json(client, cache, &url)?;
        last_meta = meta;
        let page_repos: Vec<GhRepo> = serde_json::from_value(value)
            .map_err(|e| FetchError::network(format!("No se pudo interpretar la lista de repositorios: {e}")))?;
        let count = page_repos.len();
        all.extend(page_repos);
        if count < 100 {
            break;
        }
    }
    Ok((all, last_meta))
}

fn fetch_releases_for(
    client: &Client,
    cache: &mut HttpCache,
    repo_full_name: &str,
) -> Result<Vec<GhRelease>, FetchError> {
    let url = format!("https://api.github.com/repos/{repo_full_name}/releases?per_page=5");
    let (value, _) = cached_get_json(client, cache, &url)?;
    serde_json::from_value(value)
        .map_err(|e| FetchError::network(format!("No se pudieron interpretar las releases: {e}")))
}

/// Descarga el catálogo en vivo usando la caché HTTP persistente.
pub fn fetch_catalog(
    cache: &mut HttpCache,
    previous: Option<&Catalog>,
) -> Result<Catalog, FetchError> {
    let client = api_client()?;
    let (repos, meta) = fetch_repos(&client, cache)?;
    let mut release_results: HashMap<String, Result<Vec<GhRelease>, String>> = HashMap::new();
    let mut readmes: HashMap<String, (String, String)> = HashMap::new();
    let now = now_unix();

    for repo in &repos {
        if repo.private || repo.fork {
            continue;
        }
        if let Some(owner) = &repo.owner {
            if !owner.login.eq_ignore_ascii_case(OWNER) {
                continue;
            }
        }
        if !release_results.contains_key(&repo.full_name) {
            let result = match fetch_releases_for(&client, cache, &repo.full_name) {
                Ok(list) => Ok(list),
                // Si la cuota pública se agota a mitad de la sincronización se
                // conserva el catálogo anterior completo y se avisa del límite,
                // en lugar de refrescar unas apps y otras no a medias.
                Err(err) if err.rate_limited => return Err(err),
                Err(err) if err.message == "No encontrado" => Ok(Vec::new()),
                Err(err) => Err(err.message),
            };
            release_results.insert(repo.full_name.clone(), result);
        }
        if !readmes.contains_key(&repo.full_name) {
            if let Some(found) = fetch_readme(&client, cache, repo) {
                readmes.insert(repo.full_name.clone(), found);
            }
        }
    }

    let catalog = assemble_catalog(
        repos,
        release_results,
        readmes,
        previous,
        Vec::new(),
        now,
        meta.rate_remaining,
        meta.rate_reset,
    );
    Ok(catalog)
}

/// Descarga en vivo devolviendo también metadatos de cuota.
pub fn fetch_catalog_with_meta(
    cache: &mut HttpCache,
    previous: Option<&Catalog>,
) -> Result<(Catalog, bool), FetchError> {
    // `fetch_catalog` ya actualiza la caché; el indicador de "desde caché" se
    // deriva comparando si la caché HTTP tenía entradas antes/después.
    let before_entries = cache.entries.len();
    let before_bodies: HashMap<String, u64> = cache
        .entries
        .iter()
        .map(|(k, v)| (k.clone(), v.fetched_at))
        .collect();
    let catalog = fetch_catalog(cache, previous)?;
    let changed = cache.entries.len() != before_entries
        || cache.entries.iter().any(|(k, v)| before_bodies.get(k) != Some(&v.fetched_at));
    Ok((catalog, !changed))
}

pub fn load_seed() -> Catalog {
    let raw = include_str!("../resources/seed_catalog.json");
    let mut seed: Catalog = serde_json::from_str(raw).unwrap_or_else(|_| Catalog::empty_seed());
    seed.source = "seed".to_string();
    if seed.owner.is_empty() {
        seed.owner = OWNER.to_string();
    }
    seed
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::{classify_asset, version_gt};

    fn repo_json(name: &str, full_name: &str, desc: &str, pushed: &str) -> GhRepo {
        let value = serde_json::json!({
            "name": name,
            "full_name": full_name,
            "html_url": format!("https://github.com/{full_name}"),
            "description": desc,
            "language": "Rust",
            "stargazers_count": 3,
            "topics": ["tauri", "rust"],
            "license": {"spdx_id": "MIT"},
            "homepage": "",
            "default_branch": "main",
            "created_at": "2026-01-01T00:00:00Z",
            "updated_at": pushed,
            "pushed_at": pushed,
            "archived": false,
            "fork": false,
            "private": false,
            "owner": {"login": "Hovilden"}
        });
        serde_json::from_value(value).unwrap()
    }

    fn release_json(tag: &str, published: &str, assets: &[(&str, u64)]) -> GhRelease {
        let assets: Vec<Value> = assets
            .iter()
            .enumerate()
            .map(|(i, (name, size))| {
                serde_json::json!({
                    "id": 100 + i as u64,
                    "name": name,
                    "size": size,
                    "browser_download_url": format!("https://github.com/Hovilden/X/releases/download/{tag}/{name}"),
                    "content_type": "application/octet-stream",
                    "digest": null,
                    "download_count": 5
                })
            })
            .collect();
        let value = serde_json::json!({
            "tag_name": tag,
            "name": format!("App {tag}"),
            "body": "## Novedades\n- **Algo** nuevo",
            "html_url": format!("https://github.com/Hovilden/X/releases/tag/{tag}"),
            "published_at": published,
            "created_at": published,
            "prerelease": false,
            "draft": false,
            "assets": assets
        });
        serde_json::from_value(value).unwrap()
    }

    #[test]
    fn merges_release_repo_into_primary_app() {
        let repos = vec![
            repo_json("Crimson.Hov", "Hovilden/Crimson.Hov", "Crimson.Hov: suite privada", "2026-12-20T00:00:00Z"),
            repo_json("Crimson.Hov-Releases", "Hovilden/Crimson.Hov-Releases", "Instaladores oficiales", "2026-12-31T00:00:00Z"),
            repo_json("MoHov", "Hovilden/MoHov", "MoHov: reproductor", "2027-01-01T00:00:00Z"),
        ];
        let mut releases = HashMap::new();
        releases.insert(
            "Hovilden/Crimson.Hov-Releases".to_string(),
            Ok(vec![release_json("v0.99.2", "2026-12-31T17:46:34Z", &[
                ("Crimson.Hov_0.99.2_x64-setup.exe", 100),
                ("SHA256SUMS.txt", 10),
            ])]),
        );
        releases.insert(
            "Hovilden/MoHov".to_string(),
            Ok(vec![release_json("v1.1.7", "2027-01-01T00:00:00Z", &[
                ("MoHov_1.1.7_x64-setup.exe", 100),
                ("MoHov-android.apk", 50),
            ])]),
        );
        let mut readmes = HashMap::new();
        readmes.insert("Hovilden/Crimson.Hov".to_string(), ("# Crimson privado".to_string(), "https://raw/Crimson".to_string()));
        readmes.insert("Hovilden/Crimson.Hov-Releases".to_string(), ("# Crimson descargas".to_string(), "https://raw/Releases".to_string()));
        readmes.insert("Hovilden/MoHov".to_string(), ("# MoHov".to_string(), "https://raw/MoHov".to_string()));

        let catalog = assemble_catalog(repos, releases, readmes, None, vec![], 1000, Some(55), Some(2000));
        assert_eq!(catalog.apps.len(), 2, "Crimson no debe duplicarse");
        let crimson = catalog.find_app("crimson.hov").unwrap();
        assert_eq!(crimson.display_name, "Crimson.Hov");
        assert_eq!(crimson.repo, "Hovilden/Crimson.Hov");
        assert_eq!(crimson.releases_repo.as_deref(), Some("Hovilden/Crimson.Hov-Releases"));
        assert_eq!(crimson.releases.len(), 1);
        assert_eq!(crimson.releases[0].version, "0.99.2");
        assert!(crimson.readme.contains("privado"));
        assert_eq!(crimson.platforms, vec!["windows"]);
        assert!(!crimson.is_release_repo);
        let mohov = catalog.find_app("mohov").unwrap();
        assert_eq!(mohov.platforms, vec!["windows", "android"]);
        assert!(mohov.releases[0].assets[0].preferred);
        assert_eq!(catalog.apps[0].id, "mohov", "más reciente primero");
    }

    #[test]
    fn release_only_repo_synthesizes_app() {
        let repos = vec![repo_json("Crimson.Hov-Releases", "Hovilden/Crimson.Hov-Releases", "Instaladores oficiales de Crimson.Hov", "2026-12-31T00:00:00Z")];
        let mut releases = HashMap::new();
        releases.insert(
            "Hovilden/Crimson.Hov-Releases".to_string(),
            Ok(vec![release_json("v0.99.2", "2026-12-31T17:46:34Z", &[("Crimson.Hov_0.99.2_x64_en-US.msi", 100), ("Crimson.Hov_0.99.2_x64-setup.exe", 120)])]),
        );
        let mut readmes = HashMap::new();
        readmes.insert("Hovilden/Crimson.Hov-Releases".to_string(), ("# Descargas".to_string(), "https://raw/rel".to_string()));
        let catalog = assemble_catalog(repos, releases, readmes, None, vec![], 1000, None, None);
        let app = catalog.find_app("crimson.hov").unwrap();
        assert_eq!(app.display_name, "Crimson.Hov");
        assert_eq!(app.repo, "Hovilden/Crimson.Hov-Releases");
        assert_eq!(app.releases_repo, None);
        assert!(app.is_release_repo);
        assert_eq!(app.readme, "# Descargas");
        assert!(app.description.contains("streamers"));
        assert!(app.releases[0].assets[0].preferred);
        assert_eq!(app.releases[0].assets[0].kind, "exe");
    }

    #[test]
    fn filters_forks_private_and_other_owners_and_keeps_new_empty_repo() {
        let mut private = repo_json("Secreto", "Hovilden/Secreto", "no", "2026-01-01T00:00:00Z");
        private.private = true;
        let mut fork = repo_json("ForkAjeno", "Hovilden/ForkAjeno", "no", "2026-01-01T00:00:00Z");
        fork.fork = true;
        let mut other = repo_json("Ajeno", "OtraCuenta/Ajeno", "no", "2026-01-01T00:00:00Z");
        other.owner = Some(GhOwner { login: "OtraCuenta".to_string() });
        let nuevo = repo_json("SismosMX", "Hovilden/SismosMX", "Monitor de sismos en México para Android", "2026-12-24T00:00:00Z");
        let mut releases = HashMap::new();
        releases.insert("Hovilden/SismosMX".to_string(), Ok(vec![]));
        let catalog = assemble_catalog(vec![private, fork, other, nuevo], releases, HashMap::new(), None, vec![], 1000, None, None);
        assert_eq!(catalog.apps.len(), 1);
        let app = catalog.find_app("sismosmx").unwrap();
        assert!(app.releases.is_empty());
        assert_eq!(app.platforms, Vec::<String>::new());
        assert_eq!(app.category, "utilities");
        assert!(app.description.contains("Monitor de sismos"));
        assert_eq!(app.readme_url, "https://github.com/Hovilden/SismosMX/blob/main/README.md");
        assert_eq!(app.icon_url, None);
    }

    #[test]
    fn uses_previous_releases_and_readme_when_fetch_fails() {
        let repos = vec![repo_json("MoHov", "Hovilden/MoHov", "x", "2027-01-01T00:00:00Z")];
        let mut releases = HashMap::new();
        releases.insert("Hovilden/MoHov".to_string(), Ok(vec![release_json("v1.1.8", "2027-01-01T00:00:00Z", &[("MoHov_1.1.8_x64-setup.exe", 100)])]));
        let mut readmes = HashMap::new();
        readmes.insert("Hovilden/MoHov".to_string(), ("# Original".to_string(), "https://raw/orig".to_string()));
        let first = assemble_catalog(repos.clone(), releases, readmes, None, vec![], 1000, None, None);
        assert_eq!(first.apps[0].releases[0].tag, "v1.1.8");

        let mut failed = HashMap::new();
        failed.insert("Hovilden/MoHov".to_string(), Err("HTTP 500".to_string()));
        let second = assemble_catalog(repos, failed, HashMap::new(), Some(&first), vec![], 2000, None, None);
        assert_eq!(second.apps[0].releases[0].tag, "v1.1.8");
        assert_eq!(second.apps[0].readme, "# Original");
        assert!(second.warnings.iter().any(|w| w.contains("MoHov")));
    }

    #[test]
    fn skips_prereleases_and_sorts_assets() {
        let repos = vec![repo_json("AudioH", "Hovilden/AudioH", "x", "2026-12-17T00:00:00Z")];
        let mut rel = release_json("v2.0.0-beta.1", "2026-12-18T00:00:00Z", &[("AudioH-setup.exe", 10)]);
        rel.prerelease = true;
        let stable = release_json("v1.6.0", "2026-12-17T00:00:00Z", &[
            ("AudioH-android-debug.apk", 20),
            ("AudioH-linux-x64.tar.gz", 30),
            ("AudioH-setup.exe", 40),
            ("AudioH-windows-x64.zip", 50),
            ("AudioH-x86_64.AppImage", 60),
            ("AudioH-icon.png", 5),
        ]);
        let mut releases = HashMap::new();
        releases.insert("Hovilden/AudioH".to_string(), Ok(vec![rel, stable]));
        let catalog = assemble_catalog(repos, releases, HashMap::new(), None, vec![], 1000, None, None);
        let app = catalog.find_app("audioh").unwrap();
        assert_eq!(app.releases.len(), 1);
        assert_eq!(app.releases[0].version, "1.6.0");
        let kinds: Vec<&str> = app.releases[0].assets.iter().map(|a| a.kind.as_str()).collect();
        assert_eq!(kinds[0], "exe");
        assert_eq!(kinds[1], "portable_zip");
        assert_eq!(kinds[2], "apk");
        assert_eq!(app.platforms, vec!["windows", "android", "linux"]);
        assert!(version_gt("1.6.0", "1.5.9"));
        assert_eq!(classify_asset("AudioH-x86_64.AppImage").0, "linux");
    }

    #[test]
    fn marks_launcher_entry() {
        let repos = vec![repo_json("SuitHov", "Hovilden/SuitHov", "SuitHov: lanzador", "2027-01-01T00:00:00Z")];
        let catalog = assemble_catalog(repos, HashMap::new(), HashMap::new(), None, vec![], 1000, None, None);
        let app = catalog.find_app("suithov").unwrap();
        assert!(app.is_launcher);
        assert_eq!(app.description, "El lanzador de aplicaciones de Hovilden. Descubre, instala, actualiza y explora todos mis proyectos desde un solo lugar.");
    }
}
