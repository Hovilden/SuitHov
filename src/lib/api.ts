import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen } from "@tauri-apps/api/event";
import { isPermissionGranted, requestPermission } from "@tauri-apps/plugin-notification";
import type {
  ActionResult,
  Bootstrap,
  InstallOutcome,
  LangpackInfo,
  QrResult,
  RefreshResult,
  Settings,
  Snapshot,
  StorageInfo,
  TranslationResult,
} from "./types";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri) {
    throw new Error("Esta interfaz debe ejecutarse dentro de SuitHov (Tauri).");
  }
  return tauriInvoke<T>(command, args);
}

export async function listen<T>(event: string, handler: (payload: T) => void): Promise<() => void> {
  if (!isTauri) return () => {};
  return tauriListen<T>(event, (e) => handler(e.payload));
}

export const backend = {
  bootstrap: () => invoke<Bootstrap>("bootstrap"),
  frontendReady: () => invoke<void>("frontend_ready"),
  refreshCatalog: (force: boolean) => invoke<RefreshResult>("refresh_catalog", { force }),
  saveSettings: (settings: Settings) => invoke<Settings>("save_settings", { settings }),
  getSnapshot: () => invoke<Snapshot>("get_snapshot"),
  setBackgroundImage: (dataUrl: string) => invoke<Snapshot>("set_background_image", { dataUrl }),
  clearBackgroundImage: () => invoke<Snapshot>("clear_background_image"),
  acknowledgeNewRepo: (appId: string) => invoke<Snapshot>("acknowledge_new_repo", { appId }),
  translateReadme: (appId: string, targetLang: string) =>
    invoke<TranslationResult>("translate_readme", { appId, targetLang }),
  generateQr: (appId: string, assetId: number) => invoke<QrResult>("generate_qr", { appId, assetId }),
  installApp: (appId: string, assetId: number) => invoke<InstallOutcome>("install_app", { appId, assetId }),
  cancelInstall: () => invoke<boolean>("cancel_install"),
  installLauncherUpdate: (assetId: number) => invoke<InstallOutcome>("install_launcher_update", { assetId }),
  openExternal: (url: string) => invoke<void>("open_external", { url }),
  openInstalledApp: (appId: string) => invoke<void>("open_installed_app", { appId }),
  openInstalledFolder: (appId: string) => invoke<void>("open_installed_folder", { appId }),
  uninstallApp: (appId: string) => invoke<ActionResult>("uninstall_app", { appId }),
  redetectInstalled: () => invoke<Snapshot>("redetect_installed"),
  reloadLangpacks: () => invoke<LangpackInfo[]>("reload_langpacks"),
  openLangpacksDir: () => invoke<string>("open_langpacks_dir"),
  openDataDir: () => invoke<void>("open_data_dir"),
  getStorageInfo: () => invoke<StorageInfo>("get_storage_info"),
  clearCache: () => invoke<ActionResult>("clear_cache"),
  cleanupTemp: () => invoke<ActionResult>("cleanup_temp"),
  testNotification: () => invoke<string>("test_notification"),
  logFrontendError: (message: string) => invoke<void>("log_frontend_error", { message }),
  hideToTray: () => invoke<void>("hide_to_tray"),
  quitApp: () => invoke<void>("quit_app"),
};

/** Pide permiso de notificaciones una sola vez si el sistema lo permite. */
export async function ensureNotificationPermission(): Promise<boolean> {
  if (!isTauri) return false;
  try {
    if (await isPermissionGranted()) return true;
    const permission = await requestPermission();
    return permission === "granted";
  } catch {
    return false;
  }
}

/** Copia texto al portapapeles con respaldo para WebView2. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // continúa con el respaldo
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
