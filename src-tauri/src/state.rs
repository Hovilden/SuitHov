//! Estado en memoria y persistencia de SuitHov.

use crate::catalog::{excerpt_markdown, validate_owner_repo, version_gt};
use crate::github::{self, HttpCache};
use crate::installer::{cleanup_dir_contents, remove_dir_all_with_retry};
use crate::models::{
    ActionResult, Bootstrap, Catalog, InstalledApp, LangpackInfo, PersistedState, RefreshResult,
    Settings, Snapshot, StorageInfo, TranslationResult, UpdateInfo, LAUNCHER_ID,
};
use crate::system::{self, DetectedApp};
use crate::translations::{self, LangpackRegistry};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

pub fn now_unix() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

pub fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

#[derive(Clone)]
pub struct ActiveJob {
    /// Identificador de la app en curso (informativo/diagnóstico).
    #[allow(dead_code)]
    pub app_id: String,
    #[allow(dead_code)]
    pub asset_id: u64,
    pub cancel: Arc<AtomicBool>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct CachedTranslation {
    source_lang: String,
    target_lang: String,
    markdown: String,
    translated: bool,
    reason: Option<String>,
    terms_translated: usize,
    label: String,
}

fn write_atomic(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("No se pudo crear {}: {e}", parent.display()))?;
    }
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, content).map_err(|e| format!("No se pudo escribir {}: {e}", tmp.display()))?;
    if path.exists() {
        let _ = fs::remove_file(path);
    }
    fs::rename(&tmp, path).map_err(|e| format!("No se pudo guardar {}: {e}", path.display()))?;
    Ok(())
}

fn read_json<T: for<'de> Deserialize<'de>>(path: &Path) -> Option<T> {
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
}

pub struct AppState {
    pub data_dir: PathBuf,
    pub local_dir: PathBuf,
    pub staging_dir: PathBuf,
    pub updates_dir: PathBuf,
    pub langpacks_dir: PathBuf,
    pub portables_dir: PathBuf,
    settings_path: PathBuf,
    state_path: PathBuf,
    catalog_path: PathBuf,
    http_cache_path: PathBuf,
    pub settings: Mutex<Settings>,
    pub installed: Mutex<HashMap<String, InstalledApp>>,
    pub catalog: Mutex<Catalog>,
    pub http_cache: Mutex<HttpCache>,
    pub persisted: Mutex<PersistedState>,
    pub langpacks: Mutex<LangpackRegistry>,
    pub refresh_lock: Mutex<()>,
    pub active_job: Mutex<Option<ActiveJob>>,
    pub last_live_attempt: Mutex<Option<Instant>>,
    pub last_refresh_failed: AtomicBool,
    pub shutting_down: AtomicBool,
    pub tray_hidden: AtomicBool,
}

impl AppState {
    pub fn initialize(app: &AppHandle) -> Result<Self, String> {
        let data_dir = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("No se pudo resolver la carpeta de datos: {e}"))?;
        let local_dir = app
            .path()
            .app_local_data_dir()
            .unwrap_or_else(|_| data_dir.clone());
        let temp_root = std::env::temp_dir().join("SuitHov");
        let staging_dir = temp_root.join("staging");
        let updates_dir = temp_root.join("updates");
        let langpacks_dir = data_dir.join("langpacks");
        let portables_dir = local_dir.join("portable");

        for dir in [&data_dir, &local_dir, &langpacks_dir, &staging_dir, &updates_dir, &portables_dir] {
            fs::create_dir_all(dir).map_err(|e| format!("No se pudo crear {}: {e}", dir.display()))?;
        }
        // Ningún instalador debe sobrevivir entre ejecuciones.
        cleanup_dir_contents(&staging_dir);
        cleanup_dir_contents(&updates_dir);

        let settings_path = data_dir.join("settings.json");
        let state_path = data_dir.join("state.json");
        let catalog_path = data_dir.join("catalog_cache.json");
        let http_cache_path = data_dir.join("http_cache.json");

        let settings = read_json::<Settings>(&settings_path).map(|s| s.sanitized()).unwrap_or_default();
        let persisted = read_json::<PersistedState>(&state_path).unwrap_or_default();
        let installed = persisted.installed.clone();
        let http_cache = HttpCache::load(&http_cache_path);
        let langpacks = LangpackRegistry::load(&data_dir);

        let catalog = match read_json::<Catalog>(&catalog_path) {
            Some(mut cached) => {
                cached.source = "cache".to_string();
                cached.owner = crate::models::OWNER.to_string();
                cached
            }
            None => github::load_seed(),
        };

        // Nunca confiar en un catálogo cacheado con repositorios de otro dueño.
        let mut catalog = catalog;
        catalog.apps.retain(|a| validate_owner_repo(&a.repo));

        let state = Self {
            data_dir,
            local_dir,
            staging_dir,
            updates_dir,
            langpacks_dir,
            portables_dir,
            settings_path,
            state_path,
            catalog_path,
            http_cache_path,
            settings: Mutex::new(settings),
            installed: Mutex::new(installed),
            catalog: Mutex::new(catalog),
            http_cache: Mutex::new(http_cache),
            persisted: Mutex::new(persisted),
            langpacks: Mutex::new(langpacks),
            refresh_lock: Mutex::new(()),
            active_job: Mutex::new(None),
            last_live_attempt: Mutex::new(None),
            last_refresh_failed: AtomicBool::new(false),
            shutting_down: AtomicBool::new(false),
            tray_hidden: AtomicBool::new(false),
        };

        // Mantener el inicio automático apuntando al ejecutable actual.
        let start_with_windows = lock(&state.settings).start_with_windows;
        if start_with_windows && system::autostart_supported() {
            let _ = system::apply_autostart(true);
        }
        state.sync_installed_from_registry();
        Ok(state)
    }

    pub fn bootstrap(&self, app_version: &str, autostart_supported: bool) -> Bootstrap {
        Bootstrap {
            app_version: app_version.to_string(),
            os: std::env::consts::OS.to_string(),
            data_dir: self.data_dir.to_string_lossy().to_string(),
            local_dir: self.local_dir.to_string_lossy().to_string(),
            temp_dir: self.staging_dir.parent().unwrap_or(&self.staging_dir).to_string_lossy().to_string(),
            autostart_supported,
            snapshot: self.snapshot(),
        }
    }

    pub fn save_settings(&self, next: Settings) -> Result<Settings, String> {
        let next = next.sanitized();
        let old = lock(&self.settings).clone();
        if next.start_with_windows != old.start_with_windows {
            if next.start_with_windows && !system::autostart_supported() {
                return Err("El inicio automático solo está disponible en Windows.".to_string());
            }
            system::apply_autostart(next.start_with_windows)?;
        }
        let json = serde_json::to_string_pretty(&next).map_err(|e| format!("No se pudo serializar la configuración: {e}"))?;
        write_atomic(&self.settings_path, &json)?;
        *lock(&self.settings) = next.clone();
        Ok(next)
    }

    pub fn save_persisted(&self) {
        let json = match serde_json::to_string_pretty(&*lock(&self.persisted)) {
            Ok(j) => j,
            Err(_) => return,
        };
        let _ = write_atomic(&self.state_path, &json);
    }

    pub fn save_catalog(&self) {
        let json = match serde_json::to_string(&*lock(&self.catalog)) {
            Ok(j) => j,
            Err(_) => return,
        };
        let _ = write_atomic(&self.catalog_path, &json);
    }

    pub fn save_http_cache(&self) {
        let cache = lock(&self.http_cache);
        cache.save(&self.http_cache_path);
    }

    // -----------------------------------------------------------------------
    // Apps instaladas
    // -----------------------------------------------------------------------

    pub fn sync_installed_from_registry(&self) {
        let catalog = lock(&self.catalog).clone();
        let existing = lock(&self.installed).clone();
        let candidates = system::detection_candidates(&catalog, &existing);
        let detected: Option<Vec<DetectedApp>> = if system::autostart_supported() {
            Some(system::detect_installed(&candidates))
        } else {
            None
        };
        let catalog_names: HashMap<String, String> = catalog
            .apps
            .iter()
            .filter(|a| !a.is_launcher)
            .map(|a| (a.id.clone(), a.display_name.clone()))
            .collect();
        let merged = system::merge_installed(existing, detected.as_deref(), &catalog_names, now_unix());
        *lock(&self.installed) = merged.clone();
        {
            let mut persisted = lock(&self.persisted);
            persisted.installed = merged;
        }
        self.save_persisted();
    }

    pub fn record_installed(&self, app: InstalledApp) {
        let app_id = app.app_id.clone();
        {
            let mut installed = lock(&self.installed);
            installed.insert(app_id.clone(), app);
        }
        {
            let mut persisted = lock(&self.persisted);
            persisted.installed = lock(&self.installed).clone();
            persisted.notified_updates.remove(&app_id);
        }
        self.save_persisted();
    }

    pub fn remove_installed(&self, app_id: &str) {
        {
            let mut installed = lock(&self.installed);
            installed.remove(app_id);
        }
        {
            let mut persisted = lock(&self.persisted);
            persisted.installed = lock(&self.installed).clone();
        }
        self.save_persisted();
    }

    // -----------------------------------------------------------------------
    // Snapshot / actualizaciones disponibles
    // -----------------------------------------------------------------------

    pub fn compute_updates(catalog: &Catalog, installed: &[InstalledApp]) -> Vec<UpdateInfo> {
        let mut updates = Vec::new();
        for app in installed {
            if app.app_id == LAUNCHER_ID {
                continue;
            }
            let Some(entry) = catalog.find_app(&app.app_id) else { continue };
            let Some(latest) = entry.releases.first() else { continue };
            if !version_gt(&latest.version, &app.version) {
                continue;
            }
            let preferred = latest
                .assets
                .iter()
                .find(|a| a.platform == "windows" && a.installable && a.preferred)
                .or_else(|| latest.assets.iter().find(|a| a.platform == "windows" && a.installable));
            updates.push(UpdateInfo {
                app_id: entry.id.clone(),
                name: entry.display_name.clone(),
                installed_version: app.version.clone(),
                latest_version: latest.version.clone(),
                release_tag: latest.tag.clone(),
                published_at: latest.published_at.clone(),
                notes_excerpt: excerpt_markdown(&latest.body, 180),
                asset_id: preferred.map(|a| a.id),
                portable: app.portable,
            });
        }
        updates.sort_by_key(|a| a.name.to_lowercase());
        updates
    }

    pub fn snapshot(&self) -> Snapshot {
        let settings = lock(&self.settings).clone();
        let catalog = lock(&self.catalog).clone();
        let mut installed: Vec<InstalledApp> = lock(&self.installed).values().cloned().collect();
        installed.sort_by_key(|a| a.name.to_lowercase());
        let updates = Self::compute_updates(&catalog, &installed);
        let langpacks = lock(&self.langpacks).list();
        Snapshot {
            settings,
            catalog,
            installed,
            updates,
            langpacks,
            autostart_enabled: system::is_autostart_enabled(),
        }
    }

    // -----------------------------------------------------------------------
    // Refresco del catálogo público
    // -----------------------------------------------------------------------

    fn cached_result(&self, catalog: Catalog, message: Option<String>, ok: bool, rate_limited: bool) -> RefreshResult {
        let checked_at = catalog.checked_at;
        let snapshot = self.snapshot();
        RefreshResult {
            snapshot,
            ok,
            message,
            rate_limited,
            from_cache: true,
            new_apps: Vec::new(),
            new_updates: Vec::new(),
            checked_at,
        }
    }

    /// Refresca el catálogo desde la API pública de GitHub.
    ///
    /// `force = false` respeta una ventana de 10 minutos para evitar ráfagas;
    /// `force = true` (botón «Comprobar ahora») siempre consulta, aunque usa ETag.
    pub fn refresh_catalog(&self, app: Option<&AppHandle>, force: bool) -> RefreshResult {
        let _refresh_guard = lock(&self.refresh_lock);
        let now = now_unix();
        let prev = lock(&self.catalog).clone();
        let settings = lock(&self.settings).clone();

        if !force {
            let age = now.saturating_sub(prev.fetched_at);
            let checked_age = now.saturating_sub(prev.checked_at);
            if prev.fetched_at > 0 && age < 600 && checked_age < 600 {
                return self.cached_result(prev, None, true, false);
            }
            if checked_age < 15 {
                let recent = lock(&self.last_live_attempt).map(|t| t.elapsed() < Duration::from_secs(15)).unwrap_or(false);
                if recent {
                    return self.cached_result(prev, None, true, false);
                }
            }
        }
        *lock(&self.last_live_attempt) = Some(Instant::now());

        let fetch_result = {
            let mut cache = lock(&self.http_cache);
            github::fetch_catalog_with_meta(&mut cache, Some(&prev))
        };

        match fetch_result {
            Ok((mut catalog, from_cache)) => {
                catalog.fetched_at = now;
                catalog.checked_at = now;
                catalog.source = "live".to_string();
                *lock(&self.catalog) = catalog;
                self.save_http_cache();
                self.last_refresh_failed.store(false, Ordering::SeqCst);
                // Sincroniza apps detectadas usando el catálogo nuevo.
                self.sync_installed_from_registry();
                self.save_catalog();

                let snapshot = self.snapshot();
                let prev_ids: HashSet<&str> = prev
                    .apps
                    .iter()
                    .filter(|a| !a.is_launcher)
                    .map(|a| a.id.as_str())
                    .collect();

                let mut new_apps: Vec<String> = Vec::new();
                let mut new_updates: Vec<UpdateInfo> = Vec::new();
                {
                    let mut persisted = lock(&self.persisted);
                    if !prev_ids.is_empty() {
                        for a in snapshot.catalog.apps.iter().filter(|a| !a.is_launcher) {
                            if !prev_ids.contains(a.id.as_str()) && !persisted.notified_projects.contains(&a.id) {
                                persisted.notified_projects.push(a.id.clone());
                                new_apps.push(a.display_name.clone());
                            }
                        }
                    }
                    for u in &snapshot.updates {
                        let already = persisted
                            .notified_updates
                            .get(&u.app_id)
                            .map(|v| v == &u.latest_version)
                            .unwrap_or(false);
                        if !already {
                            persisted.notified_updates.insert(u.app_id.clone(), u.latest_version.clone());
                            new_updates.push(u.clone());
                        }
                    }
                }
                self.save_persisted();

                if let Some(handle) = app {
                    if settings.notify_updates {
                        for u in &new_updates {
                            let (title, body) = update_notification(&settings.locale, u);
                            system::send_notification(handle, &title, &body);
                        }
                    }
                    if settings.notify_new_projects {
                        for name in &new_apps {
                            let (title, body) = new_project_notification(&settings.locale, name);
                            system::send_notification(handle, &title, &body);
                        }
                    }
                }

                RefreshResult {
                    snapshot,
                    ok: true,
                    message: None,
                    rate_limited: false,
                    from_cache,
                    new_apps,
                    new_updates,
                    checked_at: now,
                }
            }
            Err(err) => {
                self.last_refresh_failed.store(true, Ordering::SeqCst);
                let mut catalog = prev;
                catalog.checked_at = now;
                if err.rate_limited {
                    catalog.rate_remaining = Some(0);
                    catalog.rate_reset = err.rate_reset;
                }
                *lock(&self.catalog) = catalog;
                self.save_catalog();
                let snapshot = self.snapshot();
                RefreshResult {
                    snapshot,
                    ok: false,
                    message: Some(err.message),
                    rate_limited: err.rate_limited,
                    from_cache: true,
                    new_apps: Vec::new(),
                    new_updates: Vec::new(),
                    checked_at: now,
                }
            }
        }
    }

    // -----------------------------------------------------------------------
    // Traducciones offline
    // -----------------------------------------------------------------------

    pub fn reload_langpacks(&self) -> Vec<LangpackInfo> {
        let fresh = LangpackRegistry::load(&self.data_dir);
        let infos = fresh.list();
        *lock(&self.langpacks) = fresh;
        infos
    }

    pub fn translate_readme(&self, app_id: &str, target_lang: &str) -> Result<TranslationResult, String> {
        let target = target_lang.trim().to_lowercase();
        let (app_name, readme) = {
            let catalog = lock(&self.catalog);
            let Some(app) = catalog.find_app(app_id) else {
                return Err("La aplicación no está en el catálogo.".to_string());
            };
            (app.display_name.clone(), app.readme.clone())
        };
        if !lock(&self.langpacks).has(&target) {
            return Err(format!("El paquete de idioma «{target}» no está instalado."));
        }
        if readme.trim().is_empty() {
            return Ok(TranslationResult {
                app_id: app_id.to_string(),
                markdown: String::new(),
                source_lang: "und".to_string(),
                target_lang: target,
                translated: false,
                reason: Some("no_readme".to_string()),
                engine: translations::ENGINE_NAME.to_string(),
                terms_translated: 0,
                cached: false,
                label: format!("{app_name} no tiene README"),
            });
        }

        let signature = lock(&self.langpacks).signature(&target);
        let mut hasher = Sha256::new();
        hasher.update(target.as_bytes());
        hasher.update([0u8]);
        hasher.update(signature.as_bytes());
        hasher.update([0u8]);
        hasher.update(readme.as_bytes());
        let key = hex::encode(hasher.finalize());
        let cache_path = self.data_dir.join("cache").join("translations").join(format!("{key}.json"));

        if let Some(cached) = read_json::<CachedTranslation>(&cache_path) {
            return Ok(TranslationResult {
                app_id: app_id.to_string(),
                markdown: cached.markdown,
                source_lang: cached.source_lang,
                target_lang: cached.target_lang,
                translated: cached.translated,
                reason: cached.reason,
                engine: translations::ENGINE_NAME.to_string(),
                terms_translated: cached.terms_translated,
                cached: true,
                label: cached.label,
            });
        }

        let output = {
            let registry = lock(&self.langpacks);
            translations::translate_with_registry(&registry, &readme, &target)
        };
        let cached = CachedTranslation {
            source_lang: output.source_lang.clone(),
            target_lang: output.target_lang.clone(),
            markdown: output.markdown.clone(),
            translated: output.translated,
            reason: output.reason.clone(),
            terms_translated: output.terms_translated,
            label: output.label.clone(),
        };
        if let Ok(json) = serde_json::to_string(&cached) {
            let _ = write_atomic(&cache_path, &json);
        }
        Ok(TranslationResult {
            app_id: app_id.to_string(),
            markdown: output.markdown,
            source_lang: output.source_lang,
            target_lang: output.target_lang,
            translated: output.translated,
            reason: output.reason,
            engine: translations::ENGINE_NAME.to_string(),
            terms_translated: output.terms_translated,
            cached: false,
            label: output.label,
        })
    }

    // -----------------------------------------------------------------------
    // Datos y caché
    // -----------------------------------------------------------------------

    pub fn storage_info(&self) -> StorageInfo {
        let cache_dir = self.data_dir.join("cache");
        let translations_dir = cache_dir.join("translations");
        StorageInfo {
            data_dir: self.data_dir.to_string_lossy().to_string(),
            cache_bytes: dir_size(&cache_dir) + dir_size(&self.staging_dir) + dir_size(&self.updates_dir),
            translations_entries: fs::read_dir(&translations_dir)
                .map(|rd| rd.filter_map(|e| e.ok()).count())
                .unwrap_or(0),
            staging_entries: fs::read_dir(&self.staging_dir)
                .map(|rd| rd.filter_map(|e| e.ok()).count())
                .unwrap_or(0),
            langpacks_dir: self.langpacks_dir.to_string_lossy().to_string(),
        }
    }

    pub fn clear_cache(&self) -> ActionResult {
        let cache_dir = self.data_dir.join("cache");
        let before = dir_size(&cache_dir) + dir_size(&self.staging_dir) + dir_size(&self.updates_dir);
        remove_dir_all_with_retry(&cache_dir);
        let _ = fs::remove_file(&self.http_cache_path);
        {
            let mut cache = lock(&self.http_cache);
            cache.entries.clear();
        }
        cleanup_dir_contents(&self.staging_dir);
        cleanup_dir_contents(&self.updates_dir);
        let _ = fs::create_dir_all(self.staging_dir.clone());
        let after = dir_size(&cache_dir) + dir_size(&self.staging_dir) + dir_size(&self.updates_dir);
        ActionResult {
            message: format!("Caché y traducciones eliminadas ({} liberados).", human_bytes(before.saturating_sub(after))),
            removed: true,
        }
    }

    pub fn cleanup_staging_now(&self) -> ActionResult {
        let before = dir_size(&self.staging_dir) + dir_size(&self.updates_dir);
        cleanup_dir_contents(&self.staging_dir);
        cleanup_dir_contents(&self.updates_dir);
        ActionResult {
            message: format!("Descargas temporales limpiadas ({} liberados).", human_bytes(before)),
            removed: before > 0,
        }
    }
}

/// Textos de notificación del sistema en el idioma de la interfaz.
pub fn update_notification(locale: &str, u: &UpdateInfo) -> (String, String) {
    match locale {
        "en" => (
            "Update available in SuitHov".to_string(),
            format!("{} {} → {}. Open SuitHov to update.", u.name, u.installed_version, u.latest_version),
        ),
        "zh" => (
            "SuitHov 有可用更新".to_string(),
            format!("{} {} → {}。打开 SuitHov 进行更新。", u.name, u.installed_version, u.latest_version),
        ),
        _ => (
            "Actualización disponible en SuitHov".to_string(),
            format!("{} {} → {}. Ábrelo para actualizar.", u.name, u.installed_version, u.latest_version),
        ),
    }
}

pub fn new_project_notification(locale: &str, name: &str) -> (String, String) {
    match locale {
        "en" => (
            "New Hovilden project".to_string(),
            format!("{name} is now available in SuitHov."),
        ),
        "zh" => (
            "Hovilden 新项目".to_string(),
            format!("{name} 现已在 SuitHov 中提供。"),
        ),
        _ => (
            "Nuevo proyecto de Hovilden".to_string(),
            format!("{name} ya está disponible en SuitHov."),
        ),
    }
}

pub fn human_bytes(bytes: u64) -> String {
    const UNITS: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
    let mut value = bytes as f64;
    let mut idx = 0;
    while value >= 1024.0 && idx < UNITS.len() - 1 {
        value /= 1024.0;
        idx += 1;
    }
    if idx == 0 {
        format!("{} {}", bytes, UNITS[0])
    } else {
        format!("{value:.1} {}", UNITS[idx])
    }
}

fn dir_size(path: &Path) -> u64 {
    let Ok(meta) = fs::symlink_metadata(path) else { return 0 };
    if meta.is_file() {
        return meta.len();
    }
    if !meta.is_dir() {
        return 0;
    }
    fs::read_dir(path)
        .map(|rd| rd.filter_map(|e| e.ok()).map(|e| dir_size(&e.path())).sum())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{AppEntry, AssetInfo, ReleaseInfo};

    fn installed(id: &str, version: &str, portable: bool) -> InstalledApp {
        InstalledApp {
            app_id: id.into(),
            name: id.into(),
            version: version.into(),
            installed_at: 0,
            source: "detected".into(),
            asset_name: None,
            exe_path: None,
            install_dir: None,
            uninstall_string: None,
            portable,
        }
    }

    fn catalog_with(version: &str) -> Catalog {
        Catalog {
            owner: "Hovilden".into(),
            fetched_at: 1,
            checked_at: 1,
            rate_remaining: None,
            rate_reset: None,
            source: "cache".into(),
            warnings: vec![],
            apps: vec![AppEntry {
                id: "mohov".into(),
                name: "MoHov".into(),
                display_name: "MoHov".into(),
                repo: "Hovilden/MoHov".into(),
                releases_repo: None,
                repo_url: "https://github.com/Hovilden/MoHov".into(),
                description: "x".into(),
                category: "multimedia".into(),
                language: None,
                stars: 0,
                topics: vec![],
                license: None,
                homepage: None,
                created_at: String::new(),
                updated_at: String::new(),
                pushed_at: String::new(),
                default_branch: "main".into(),
                is_launcher: false,
                archived: false,
                is_release_repo: false,
                icon_url: None,
                readme: String::new(),
                readme_url: String::new(),
                platforms: vec!["windows".into()],
                releases: vec![ReleaseInfo {
                    tag: format!("v{version}"),
                    version: version.into(),
                    name: format!("MoHov v{version}"),
                    body: "## Cambios\n- **Mejora** de rendimiento\n- Corrección [enlace](https://x.test)".into(),
                    html_url: String::new(),
                    published_at: "2027-01-01T00:00:00Z".into(),
                    prerelease: false,
                    assets: vec![
                        AssetInfo {
                            id: 10,
                            name: "MoHov_x64-setup.exe".into(),
                            size: 100,
                            download_url: "https://github.com/Hovilden/MoHov/releases/download/v/setup.exe".into(),
                            content_type: None,
                            digest: Some(format!("sha256:{}", "a".repeat(64))),
                            platform: "windows".into(),
                            kind: "exe".into(),
                            installable: true,
                            preferred: true,
                            download_count: 0,
                        },
                        AssetInfo {
                            id: 11,
                            name: "MoHov-android.apk".into(),
                            size: 50,
                            download_url: "https://github.com/Hovilden/MoHov/releases/download/v/app.apk".into(),
                            content_type: None,
                            digest: None,
                            platform: "android".into(),
                            kind: "apk".into(),
                            installable: false,
                            preferred: true,
                            download_count: 0,
                        },
                    ],
                }],
            }],
        }
    }

    #[test]
    fn computes_updates_only_for_newer_versions() {
        let catalog = catalog_with("1.2.0");
        let up_to_date = vec![installed("mohov", "1.2.0", false)];
        assert!(AppState::compute_updates(&catalog, &up_to_date).is_empty());
        let older = vec![installed("mohov", "1.1.8", false)];
        let updates = AppState::compute_updates(&catalog, &older);
        assert_eq!(updates.len(), 1);
        let u = &updates[0];
        assert_eq!(u.latest_version, "1.2.0");
        assert_eq!(u.installed_version, "1.1.8");
        assert_eq!(u.asset_id, Some(10));
        assert!(u.notes_excerpt.contains("Mejora"));
        assert!(!u.notes_excerpt.contains("https://"));
        // Apps desconocidas o el propio launcher se ignoran.
        let others = vec![installed("desconocida", "0.1.0", false), installed("suithov", "0.0.1", false)];
        assert!(AppState::compute_updates(&catalog, &others).is_empty());
        // Una versión instalada más nueva no genera "actualización" hacia atrás.
        let newer = vec![installed("mohov", "2.0.0", false)];
        assert!(AppState::compute_updates(&catalog, &newer).is_empty());
    }

    #[test]
    fn notifications_follow_interface_language() {
        let update = UpdateInfo {
            app_id: "mohov".into(),
            name: "MoHov".into(),
            installed_version: "1.1.7".into(),
            latest_version: "1.1.8".into(),
            release_tag: "v1.1.8".into(),
            published_at: String::new(),
            notes_excerpt: String::new(),
            asset_id: None,
            portable: false,
        };
        let (t_es, b_es) = update_notification("es", &update);
        let (t_en, b_en) = update_notification("en", &update);
        let (t_zh, b_zh) = update_notification("zh", &update);
        assert!(t_es.contains("Actualización") && b_es.contains("1.1.7 → 1.1.8"));
        assert!(t_en.contains("Update") && b_en.contains("MoHov 1.1.7 → 1.1.8"));
        assert!(t_zh.contains("更新") && b_zh.contains("MoHov 1.1.7 → 1.1.8"));
        assert_ne!(t_es, t_en);
        assert_ne!(t_en, t_zh);
        let (_, n_es) = new_project_notification("es", "SismosMX");
        let (_, n_en) = new_project_notification("en", "SismosMX");
        assert!(n_es.contains("SismosMX") && n_es.contains("SuitHov"));
        assert!(n_en.contains("SismosMX") && n_en.contains("now available"));
    }

    #[test]
    fn human_bytes_formats() {
        assert_eq!(human_bytes(0), "0 B");
        assert_eq!(human_bytes(512), "512 B");
        assert_eq!(human_bytes(2048), "2.0 KB");
        assert_eq!(human_bytes(5 * 1024 * 1024), "5.0 MB");
    }

    #[test]
    fn translator_cache_roundtrip_shape() {
        let c = CachedTranslation {
            source_lang: "es".into(),
            target_lang: "en".into(),
            markdown: "# Hello".into(),
            translated: true,
            reason: None,
            terms_translated: 2,
            label: "x".into(),
        };
        let json = serde_json::to_string(&c).unwrap();
        let back: CachedTranslation = serde_json::from_str(&json).unwrap();
        assert_eq!(back.markdown, "# Hello");
        assert!(back.translated);
    }
}
