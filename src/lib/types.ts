export type Platform = "windows" | "android" | "linux" | "macos" | "other";
export type SourceChoice = "original" | string;

export interface AssetInfo {
  id: number;
  name: string;
  size: number;
  downloadUrl: string;
  contentType: string | null;
  digest: string | null;
  platform: Platform;
  kind: string;
  installable: boolean;
  preferred: boolean;
  downloadCount: number;
}

export interface ReleaseInfo {
  tag: string;
  version: string;
  name: string;
  body: string;
  htmlUrl: string;
  publishedAt: string;
  prerelease: boolean;
  assets: AssetInfo[];
}

export interface AppEntry {
  id: string;
  name: string;
  displayName: string;
  repo: string;
  releasesRepo: string | null;
  repoUrl: string;
  description: string;
  category: string;
  language: string | null;
  stars: number;
  topics: string[];
  license: string | null;
  homepage: string | null;
  createdAt: string;
  updatedAt: string;
  pushedAt: string;
  defaultBranch: string;
  isLauncher: boolean;
  archived: boolean;
  isReleaseRepo: boolean;
  iconUrl: string | null;
  readme: string;
  readmeUrl: string;
  releases: ReleaseInfo[];
  platforms: Platform[];
}

export interface Catalog {
  owner: string;
  fetchedAt: number;
  checkedAt: number;
  rateRemaining: number | null;
  rateReset: number | null;
  source: "seed" | "cache" | "live" | string;
  warnings: string[];
  apps: AppEntry[];
}

export interface InstalledApp {
  appId: string;
  name: string;
  version: string;
  installedAt: number;
  source: "launcher" | "detected" | "portable" | string;
  assetName: string | null;
  exePath: string | null;
  installDir: string | null;
  uninstallString: string | null;
  portable: boolean;
}

export interface UpdateInfo {
  appId: string;
  name: string;
  installedVersion: string;
  latestVersion: string;
  releaseTag: string;
  publishedAt: string;
  notesExcerpt: string;
  assetId: number | null;
  portable: boolean;
}

export interface Settings {
  startWithWindows: boolean;
  startMinimized: boolean;
  closeToTray: boolean;
  notifyUpdates: boolean;
  notifyNewProjects: boolean;
  autoCheck: boolean;
  checkIntervalHours: number;
  theme: "dark" | "light" | "system" | string;
  colorProfile: ColorProfile | string;
  accent: string;
  uiBrightness: number;
  roundedFrame: boolean;
  bgImage: string;
  bgImageEnabled: boolean;
  bgImageBrightness: number;
  bgCardTransparency: number;
  bgCardBlur: number;
  showCat: boolean;
  reducedMotion: boolean;
  sidebarCollapsed: boolean;
  locale: "es" | "en" | "zh" | string;
  readmeLang: string;
  firstRunDone: boolean;
}

export type ColorProfile =
  | "original"
  | "midnight"
  | "amethyst"
  | "rosewood"
  | "ember"
  | "forest"
  | "abyss"
  | "amber"
  | "creeper";

export interface LangpackInfo {
  code: string;
  name: string;
  nativeName: string;
  version: number;
  builtin: boolean;
  entryCount: number;
  sourceLanguages: string[];
}

export interface Snapshot {
  settings: Settings;
  catalog: Catalog;
  installed: InstalledApp[];
  updates: UpdateInfo[];
  langpacks: LangpackInfo[];
  autostartEnabled: boolean;
  backgroundImage?: string | null;
  /** Repositorios recién descubiertos pendientes de anunciar una sola vez en Inicio. */
  pendingHeroes?: string[];
}

export interface Bootstrap {
  appVersion: string;
  os: string;
  /** Arquitectura del proceso (`x86_64`, `aarch64`, `x86`…). */
  arch?: string;
  dataDir: string;
  localDir: string;
  tempDir: string;
  autostartSupported: boolean;
  snapshot: Snapshot;
}

export interface RefreshResult {
  snapshot: Snapshot;
  ok: boolean;
  message: string | null;
  rateLimited: boolean;
  fromCache: boolean;
  newApps: string[];
  newUpdates: UpdateInfo[];
  checkedAt: number;
}

export interface InstallOutcome {
  appId: string;
  version: string;
  assetName: string;
  checksumVerified: boolean;
  portable: boolean;
  exePath: string | null;
  message: string;
  elapsedMs: number;
  manifestUsed?: boolean;
  versionVerified?: boolean;
}

export interface ProgressEvent {
  appId: string;
  assetId: number;
  assetName: string;
  stage: "downloading" | "installing" | "done" | string;
  downloaded: number;
  total: number;
  percent: number;
  speedBps: number;
  message: string;
  cancelable: boolean;
}

export interface QrResult {
  dataUrl: string;
  /** Contenido real del QR: página de descarga para APK o URL directa para el resto. */
  url: string;
  assetName: string;
  size: number;
  version: string;
  /** Filas de módulos '1'/'0' del QR real, sin zona de silencio. */
  modules: string[];
  moduleCount: number;
}

export interface StorageInfo {
  dataDir: string;
  cacheBytes: number;
  translationsEntries: number;
  stagingEntries: number;
  langpacksDir: string;
}

export interface ActionResult {
  message: string;
  removed: boolean;
}

export interface TranslationResult {
  appId: string;
  markdown: string;
  sourceLang: string;
  targetLang: string;
  translated: boolean;
  reason: string | null;
  engine: string;
  termsTranslated: number;
  cached: boolean;
  label: string;
}

export type Route =
  | { name: "home" }
  | { name: "catalog"; platform?: string; query?: string; reset?: number }
  | { name: "updates" }
  | { name: "installed" }
  | { name: "settings"; tab?: string }
  | { name: "about" }
  | { name: "detail"; appId: string };

export type ToastKind = "success" | "error" | "info" | "update";

export interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  message?: string;
}
