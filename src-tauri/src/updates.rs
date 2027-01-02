//! Sistema de actualizaciones del ecosistema Hovilden.
//!
//! Además del catálogo público (GitHub Releases + `SHA256SUMS.txt`), cada app
//! puede publicar un manifiesto opcional `hovilden-update.json` como activo de
//! su release. El manifiesto describe, para cada plataforma, qué archivo
//! instalar, su SHA-256, el tipo de instalador, argumentos silenciosos,
//! procesos que conviene cerrar antes de actualizar y si se debe relanzar la
//! app al terminar. Si el manifiesto no existe o no es válido se usa el plan
//! por defecto (activo preferido de Windows y `/S` para NSIS), de modo que las
//! apps que todavía no lo publican siguen actualizándose igual que antes.
//!
//! El contrato completo para las apps del ecosistema está en
//! `docs/ACTUALIZACIONES.md`.

use crate::catalog::compare_versions;
use crate::catalog::version_gt;
use crate::installer::{install_mode_for_kind, is_allowed_download_url, InstallMode};
use crate::models::{AssetInfo, ReleaseInfo};
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::collections::HashMap;

pub const MANIFEST_ASSET_NAME: &str = "hovilden-update.json";
pub const MANIFEST_SCHEMA: u32 = 1;
pub const MAX_MANIFEST_BYTES: usize = 64 * 1024;

fn default_schema() -> u32 {
    MANIFEST_SCHEMA
}

/// Manifiesto de actualización publicado como activo del release.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateManifest {
    #[serde(default = "default_schema")]
    pub schema: u32,
    #[serde(default)]
    pub app_id: String,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub channel: Option<String>,
    #[serde(default)]
    pub platforms: HashMap<String, PlatformSpec>,
}

/// Datos de actualización para una plataforma concreta (por ahora `windows`).
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlatformSpec {
    /// Nombre exacto del activo del release que se debe descargar.
    #[serde(default)]
    pub asset: String,
    /// SHA-256 esperado del activo (hex de 64 caracteres; admite prefijo `sha256:`).
    #[serde(default)]
    pub sha256: Option<String>,
    /// `nsis`, `msi`, `msix` o `portable_zip`. Si falta se deduce del activo.
    #[serde(default)]
    pub installer: Option<String>,
    /// Argumentos silenciosos para el instalador (solo NSIS; por defecto `/S`).
    #[serde(default)]
    pub args: Option<Vec<String>>,
    /// Nombres de ejecutables que se deben cerrar antes de actualizar.
    #[serde(default)]
    pub close_processes: Option<Vec<String>>,
    /// Relanzar la app al terminar la actualización.
    #[serde(default)]
    pub relaunch: Option<bool>,
    /// Versión mínima de SuitHov necesaria para aplicar este manifiesto.
    #[serde(default)]
    pub min_launcher_version: Option<String>,
}

/// Plan de instalación/actualización ya resuelto y validado.
#[derive(Clone, Debug, PartialEq)]
pub struct ResolvedPlan {
    pub asset: AssetInfo,
    pub mode: InstallMode,
    pub silent_args: Vec<String>,
    pub expected_sha256: Option<String>,
    pub close_processes: Vec<String>,
    pub relaunch: bool,
    pub used_manifest: bool,
}

/// Busca el activo del manifiesto dentro de un release.
pub fn manifest_asset(release: &ReleaseInfo) -> Option<&AssetInfo> {
    release
        .assets
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case(MANIFEST_ASSET_NAME) && is_allowed_download_url(&a.download_url))
}

/// Valida un SHA-256 (con o sin prefijo `sha256:`) y lo devuelve en minúsculas.
pub fn normalize_sha256(value: &str) -> Option<String> {
    let raw = value.trim();
    let raw = raw
        .strip_prefix("sha256:")
        .or_else(|| raw.strip_prefix("SHA256:"))
        .unwrap_or(raw)
        .trim();
    if raw.len() == 64 && raw.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(raw.to_ascii_lowercase())
    } else {
        None
    }
}

/// Los argumentos del manifiesto se pasan como argv al instalador, nunca a
/// través de un shell; aun así se limita su longitud y su juego de caracteres.
pub fn validate_args(args: &[String]) -> Result<(), String> {
    if args.len() > 12 {
        return Err("El manifiesto tiene demasiados argumentos.".to_string());
    }
    for arg in args {
        if arg.is_empty() || arg.len() > 64 {
            return Err("Argumento del manifiesto con longitud no válida.".to_string());
        }
        let ok = arg
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '=' | '/' | '.' | ':' | ',' | '+'));
        if !ok {
            return Err(format!("Argumento del manifiesto no permitido: {arg}"));
        }
    }
    Ok(())
}

/// Nombres de proceso aceptados para cerrar antes de actualizar.
pub fn valid_process_name(name: &str) -> bool {
    let trimmed = name.trim();
    if trimmed.len() < 5 || trimmed.len() > 64 {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    if !lower.ends_with(".exe") {
        return false;
    }
    if lower == "suithov.exe" || lower == "explorer.exe" || lower == "svchost.exe" || lower == "lsass.exe" {
        return false;
    }
    trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | ' '))
}

pub fn parse_installer_name(name: &str) -> Option<InstallMode> {
    match name.trim().to_ascii_lowercase().as_str() {
        "nsis" | "exe" | "setup" => Some(InstallMode::Nsis),
        "msi" => Some(InstallMode::Msi),
        "msix" | "appx" => Some(InstallMode::Msix),
        "portable_zip" | "portable" | "zip" => Some(InstallMode::PortableZip),
        _ => None,
    }
}

/// Parsea y valida un manifiesto `hovilden-update.json`.
pub fn parse_update_manifest(bytes: &[u8]) -> Result<UpdateManifest, String> {
    if bytes.is_empty() || bytes.len() > MAX_MANIFEST_BYTES {
        return Err("El manifiesto está vacío o supera el tamaño máximo.".to_string());
    }
    let manifest: UpdateManifest =
        serde_json::from_slice(bytes).map_err(|e| format!("El manifiesto no es JSON válido: {e}"))?;
    if manifest.schema != MANIFEST_SCHEMA {
        return Err(format!("Versión de manifiesto no soportada: {}", manifest.schema));
    }
    let app_id = manifest.app_id.trim();
    if app_id.is_empty() || app_id.len() > 64 || !app_id.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_')) {
        return Err("Identificador de app no válido en el manifiesto.".to_string());
    }
    let version = manifest.version.trim();
    if version.is_empty() || version.len() > 48 {
        return Err("Versión no válida en el manifiesto.".to_string());
    }
    if let Some(spec) = manifest.platforms.get("windows") {
        if !spec.asset.trim().is_empty() && (spec.asset.len() > 160 || spec.asset.contains('/') || spec.asset.contains('\\')) {
            return Err("Nombre de activo no válido en el manifiesto.".to_string());
        }
        if let Some(args) = &spec.args {
            validate_args(args)?;
        }
        if let Some(close) = &spec.close_processes {
            if close.len() > 16 {
                return Err("Demasiados procesos en el manifiesto.".to_string());
            }
            for name in close {
                if !valid_process_name(name) {
                    return Err(format!("Proceso no permitido en el manifiesto: {name}"));
                }
            }
        }
        if let Some(min) = &spec.min_launcher_version {
            if min.len() > 48 || min.is_empty() {
                return Err("Versión mínima de SuitHov no válida en el manifiesto.".to_string());
            }
        }
    }
    Ok(manifest)
}

fn default_plan(release: &ReleaseInfo, fallback_asset_id: u64) -> Result<ResolvedPlan, String> {
    let allowed = |a: &&AssetInfo| {
        a.platform == "windows" && a.installable && is_allowed_download_url(&a.download_url)
    };
    let asset = release
        .assets
        .iter()
        .find(|a| a.id == fallback_asset_id && allowed(a))
        .or_else(|| {
            // Sin id explícito: instalador más compatible con la arquitectura del sistema.
            let host = crate::catalog::host_arch();
            let mut best: Option<(i32, &AssetInfo)> = None;
            for candidate in release.assets.iter().filter(allowed) {
                let score = crate::catalog::windows_asset_score(candidate, host);
                if score > 0 && best.map(|(s, _)| score > s).unwrap_or(true) {
                    best = Some((score, candidate));
                }
            }
            best.map(|(_, a)| a)
        })
        .ok_or_else(|| "No hay un instalador de Windows compatible con este equipo en el release.".to_string())?;
    let mode = install_mode_for_kind(&asset.kind)
        .ok_or_else(|| "Tipo de instalador no compatible.".to_string())?;
    Ok(ResolvedPlan {
        asset: asset.clone(),
        mode,
        silent_args: Vec::new(),
        expected_sha256: None,
        close_processes: Vec::new(),
        relaunch: false,
        used_manifest: false,
    })
}

/// Decide qué activo y cómo instalarlo. Usa el manifiesto si existe, coincide
/// con la app/versión del release y la versión de SuitHov lo admite; en caso
/// contrario cae al plan por defecto.
pub fn resolve_plan(
    release: &ReleaseInfo,
    manifest: Option<&UpdateManifest>,
    app_id: &str,
    launcher_version: &str,
    fallback_asset_id: u64,
) -> Result<ResolvedPlan, String> {
    let default = default_plan(release, fallback_asset_id)?;
    let Some(m) = manifest else { return Ok(default) };
    if m.schema != MANIFEST_SCHEMA
        || !m.app_id.eq_ignore_ascii_case(app_id)
        || compare_versions(&m.version, &release.version) != Ordering::Equal
    {
        return Ok(default);
    }
    let Some(spec) = m.platforms.get("windows") else { return Ok(default) };
    if let Some(min) = spec.min_launcher_version.as_deref() {
        if !launcher_version.is_empty() && version_gt(min, launcher_version) {
            return Ok(default);
        }
    }
    let wanted = spec.asset.trim();
    if wanted.is_empty() {
        return Ok(default);
    }
    let Some(asset) = release.assets.iter().find(|a| {
        a.name.eq_ignore_ascii_case(wanted)
            && a.platform == "windows"
            && a.installable
            && is_allowed_download_url(&a.download_url)
    }) else {
        return Ok(default);
    };
    let mode = spec
        .installer
        .as_deref()
        .and_then(parse_installer_name)
        .or_else(|| install_mode_for_kind(&asset.kind));
    let Some(mode) = mode else { return Ok(default) };
    let args = spec.args.clone().unwrap_or_default();
    if validate_args(&args).is_err() {
        return Ok(default);
    }
    let close_processes = spec
        .close_processes
        .clone()
        .unwrap_or_default()
        .into_iter()
        .filter(|n| valid_process_name(n))
        .collect();
    Ok(ResolvedPlan {
        asset: asset.clone(),
        mode,
        silent_args: args,
        expected_sha256: spec.sha256.as_deref().and_then(normalize_sha256),
        close_processes,
        relaunch: spec.relaunch.unwrap_or(false),
        used_manifest: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn asset(id: u64, name: &str, kind: &str, preferred: bool) -> AssetInfo {
        AssetInfo {
            id,
            name: name.into(),
            size: 1000,
            download_url: format!("https://github.com/Hovilden/MoHov/releases/download/v2.0.0/{name}"),
            content_type: None,
            digest: None,
            platform: "windows".into(),
            kind: kind.into(),
            installable: true,
            preferred,
            download_count: 0,
        }
    }

    fn release() -> ReleaseInfo {
        ReleaseInfo {
            tag: "v2.0.0".into(),
            version: "2.0.0".into(),
            name: "MoHov 2.0.0".into(),
            body: String::new(),
            html_url: String::new(),
            published_at: "2027-01-01T00:00:00Z".into(),
            prerelease: false,
            assets: vec![
                asset(1, "MoHov_2.0.0_x64-setup.exe", "exe", true),
                asset(2, "MoHov_2.0.0_x64-msi.msi", "msi", false),
                asset(3, MANIFEST_ASSET_NAME, "metadata", false),
            ],
        }
    }

    const GOOD_MANIFEST: &str = r#"{
        "schema": 1,
        "appId": "mohov",
        "version": "2.0.0",
        "channel": "stable",
        "platforms": {
            "windows": {
                "asset": "MoHov_2.0.0_x64-msi.msi",
                "sha256": "sha256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
                "installer": "msi",
                "args": ["/qn"],
                "closeProcesses": ["mohov.exe"],
                "relaunch": true,
                "minLauncherVersion": "0.1.0"
            }
        }
    }"#;

    #[test]
    fn manifest_parses_and_validates() {
        let m = parse_update_manifest(GOOD_MANIFEST.as_bytes()).unwrap();
        assert_eq!(m.schema, 1);
        assert_eq!(m.app_id, "mohov");
        assert_eq!(m.version, "2.0.0");
        assert_eq!(m.platforms["windows"].close_processes.as_deref(), Some(&["mohov.exe".to_string()][..]));
        assert_eq!(
            normalize_sha256("sha256:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"),
            Some("a".repeat(64))
        );
        assert_eq!(normalize_sha256("abc"), None);

        // Esquema incorrecto, proceso peligroso o argumentos raros se rechazan.
        assert!(parse_update_manifest(b"{}").is_err());
        assert!(parse_update_manifest(b"no es json").is_err());
        assert!(parse_update_manifest(br#"{"schema":2,"appId":"x","version":"1.0.0"}"#).is_err());
        let bad_proc = GOOD_MANIFEST.replace("mohov.exe", "explorer.exe");
        assert!(parse_update_manifest(bad_proc.as_bytes()).is_err());
        let bad_arg = GOOD_MANIFEST.replace("\"/qn\"", "\"; rm -rf\"");
        assert!(parse_update_manifest(bad_arg.as_bytes()).is_err());
    }

    #[test]
    fn manifest_plan_overrides_asset_and_options() {
        let rel = release();
        let manifest = parse_update_manifest(GOOD_MANIFEST.as_bytes()).unwrap();
        let plan = resolve_plan(&rel, Some(&manifest), "mohov", "0.1.3", 1).unwrap();
        assert!(plan.used_manifest);
        assert_eq!(plan.asset.name, "MoHov_2.0.0_x64-msi.msi");
        assert_eq!(plan.mode, InstallMode::Msi);
        assert_eq!(plan.silent_args, vec!["/qn".to_string()]);
        assert_eq!(plan.expected_sha256, Some("a".repeat(64)));
        assert_eq!(plan.close_processes, vec!["mohov.exe".to_string()]);
        assert!(plan.relaunch);
    }

    #[test]
    fn manifest_falls_back_when_not_applicable() {
        let rel = release();
        let manifest = parse_update_manifest(GOOD_MANIFEST.as_bytes()).unwrap();
        // Otra app.
        let other = resolve_plan(&rel, Some(&manifest), "audih", "0.1.3", 1).unwrap();
        assert!(!other.used_manifest);
        assert_eq!(other.asset.id, 1);
        // Otra versión de release.
        let mut rel2 = rel.clone();
        rel2.version = "2.0.1".into();
        let mismatch = resolve_plan(&rel2, Some(&manifest), "mohov", "0.1.3", 1).unwrap();
        assert!(!mismatch.used_manifest);
        assert_eq!(mismatch.asset.id, 1);
        // SuitHov demasiado antiguo para el manifiesto.
        let old_launcher = resolve_plan(&rel, Some(&manifest), "mohov", "0.0.9", 1).unwrap();
        assert!(!old_launcher.used_manifest);
        // Activo que no existe en el release.
        let missing = GOOD_MANIFEST.replace("MoHov_2.0.0_x64-msi.msi", "no-existe.exe");
        let m2 = parse_update_manifest(missing.as_bytes()).unwrap();
        let fallback = resolve_plan(&rel, Some(&m2), "mohov", "0.1.3", 1).unwrap();
        assert!(!fallback.used_manifest);
        assert_eq!(fallback.asset.id, 1);
    }

    #[test]
    fn default_plan_prefers_fallback_id_then_preferred_windows_asset() {
        let rel = release();
        let plan = resolve_plan(&rel, None, "mohov", "0.1.3", 1).unwrap();
        assert_eq!(plan.asset.id, 1);
        assert_eq!(plan.mode, InstallMode::Nsis);
        assert!(plan.silent_args.is_empty());
        // Si el id solicitado no es de Windows/instalable, se elige el preferido.
        let manifest = release().assets.into_iter().find(|a| a.id == 3);
        let mut rel_no_exe = release();
        rel_no_exe.assets = vec![asset(2, "MoHov_2.0.0_x64-msi.msi", "msi", false), manifest.unwrap()];
        let plan2 = default_plan(&rel_no_exe, 99).unwrap();
        assert_eq!(plan2.asset.id, 2);
        assert_eq!(plan2.mode, InstallMode::Msi);
    }
}
