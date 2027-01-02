import type {
  AppEntry,
  AssetInfo,
  Catalog,
  InstalledApp,
  Platform,
  ReleaseInfo,
  UpdateInfo,
} from "./types";

export const PLATFORM_ORDER: Platform[] = ["windows", "android", "linux", "macos", "other"];
export const FILTER_PLATFORMS: Array<"all" | "windows" | "android" | "linux" | "macos" | "source"> = [
  "all",
  "windows",
  "android",
  "linux",
  "macos",
  "source",
];
export const CATEGORIES = ["all", "multimedia", "audio", "streaming", "utilities", "games", "development", "other"];
export const PACKAGE_KINDS = new Set([
  "exe",
  "msi",
  "msix",
  "portable_zip",
  "apk",
  "appimage",
  "deb",
  "rpm",
  "flatpak",
  "archive",
  "dmg",
  "pkg",
]);

export type SortMode = "recent" | "name" | "stars";

export interface CatalogFilters {
  query?: string;
  platform?: string;
  category?: string;
  sort?: SortMode;
}

export function normalizeSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export function userApps(catalog: Catalog | null | undefined): AppEntry[] {
  return (catalog?.apps ?? []).filter((a) => !a.isLauncher);
}

export function latestRelease(app: AppEntry): ReleaseInfo | null {
  return app.releases.length > 0 ? app.releases[0] : null;
}

export function visibleAssets(release: ReleaseInfo | null | undefined): AssetInfo[] {
  return (release?.assets ?? []).filter((a) => PACKAGE_KINDS.has(a.kind));
}

// ---------------------------------------------------------------------------
// Compatibilidad de instaladores con el sistema
// ---------------------------------------------------------------------------

export type AssetArch = "x64" | "arm64" | "arm32" | "x86" | "neutral";

let systemArch = "x64";

/** Normaliza la arquitectura que informa Rust (`x86_64`, `aarch64`…) o un nombre libre. */
export function normalizeSystemArch(arch: string | null | undefined): string {
  const value = (arch ?? "").toLowerCase();
  if (["x86_64", "amd64", "x64"].includes(value)) return "x64";
  if (["aarch64", "arm64"].includes(value)) return "arm64";
  if (["x86", "i386", "i686", "ia32"].includes(value)) return "x86";
  return value || "x64";
}

/** Guarda la arquitectura del equipo (se llama al recibir el bootstrap). */
export function setSystemArch(arch: string | null | undefined): void {
  systemArch = normalizeSystemArch(arch);
}

export function getSystemArch(): string {
  return systemArch;
}

/** Arquitectura declarada en el nombre de un activo; `neutral` si no la indica. */
export function assetArch(name: string): AssetArch {
  const lower = name.toLowerCase();
  const tokens = lower.split(/[^a-z0-9]+/).filter(Boolean);
  const has = (candidates: string[]) => tokens.some((token) => candidates.includes(token));
  if (lower.includes("arm64") || lower.includes("aarch64")) return "arm64";
  if (lower.includes("x86_64") || lower.includes("amd64") || has(["x64", "win64", "64bit"])) return "x64";
  if (lower.includes("arm32") || lower.includes("armv7") || has(["arm", "arm32", "armv7", "armhf"])) return "arm32";
  if (has(["x86", "ia32", "i386", "i686", "win32", "32bit"])) return "x86";
  return "neutral";
}

/** Compatibilidad de arquitectura (0 = incompatible con el sistema). */
export function archCompatibilityScore(asset: AssetArch, host: string): number {
  if (host === "x64") {
    if (asset === "x64") return 30;
    if (asset === "neutral") return 28;
    if (asset === "x86") return 12;
    return 0;
  }
  if (host === "arm64") {
    if (asset === "arm64") return 30;
    if (asset === "neutral") return 28;
    if (asset === "x64" || asset === "x86") return 12;
    return 0;
  }
  if (host === "x86") {
    if (asset === "x86") return 30;
    if (asset === "neutral") return 28;
    return 0;
  }
  if (asset === host) return 30;
  if (asset === "neutral") return 28;
  return 0;
}

/** Preferencia de tipo de instalador: NSIS .exe > MSI > MSIX > ZIP portable. */
export function installerKindScore(kind: string): number {
  switch (kind) {
    case "exe":
      return 10;
    case "msi":
      return 7;
    case "msix":
      return 5;
    case "portable_zip":
      return 3;
    default:
      return 0;
  }
}

/** Puntuación de un instalador de Windows; 0 si es incompatible con el sistema. */
export function windowsAssetScore(asset: AssetInfo, host: string = systemArch): number {
  const arch = archCompatibilityScore(assetArch(asset.name), host);
  if (arch <= 0) return 0;
  return arch + installerKindScore(asset.kind) + (asset.preferred ? 1 : 0);
}

function pickBestWindows(assets: AssetInfo[], host: string, predicate: (asset: AssetInfo) => boolean): AssetInfo | null {
  let best: AssetInfo | null = null;
  let bestScore = 0;
  for (const asset of assets) {
    if (!predicate(asset)) continue;
    const score = windowsAssetScore(asset, host);
    if (score > bestScore) {
      best = asset;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Elige el instalador de Windows más compatible con el sistema: primero la
 * arquitectura (x64/ARM64/x86 o neutral), después el tipo (NSIS > MSI > MSIX
 * > portable). Devuelve null si no hay ninguno compatible.
 */
export function pickWindowsAsset(app: AppEntry, release?: ReleaseInfo | null, arch: string = systemArch): AssetInfo | null {
  const assets = (release ?? latestRelease(app))?.assets ?? [];
  return pickBestWindows(
    assets,
    normalizeSystemArch(arch),
    (asset) => asset.platform === "windows" && asset.installable,
  );
}

export function pickAndroidApk(app: AppEntry, release?: ReleaseInfo | null): AssetInfo | null {
  const assets = (release ?? latestRelease(app))?.assets ?? [];
  return (
    assets.find((a) => a.platform === "android" && a.kind === "apk" && a.preferred) ??
    assets.find((a) => a.platform === "android" && a.kind === "apk") ??
    null
  );
}

export function groupAssetsByPlatform(assets: AssetInfo[]): Array<{ platform: Platform; assets: AssetInfo[] }> {
  const groups: Array<{ platform: Platform; assets: AssetInfo[] }> = [];
  for (const platform of PLATFORM_ORDER) {
    const list = assets.filter((a) => a.platform === platform);
    if (list.length > 0) groups.push({ platform, assets: list });
  }
  return groups;
}

export function assetKindKey(kind: string): string {
  return `asset.${kind}`;
}

export function categoryKey(category: string): string {
  return CATEGORIES.includes(category) && category !== "all" ? `category.${category}` : "category.other";
}

export function appHasPlatform(app: AppEntry, platform: string): boolean {
  if (platform === "all") return true;
  if (platform === "source") return app.releases.length === 0;
  return app.platforms.includes(platform as Platform);
}

export function appMatchesQuery(app: AppEntry, rawQuery: string): boolean {
  const q = normalizeSearch(rawQuery);
  if (!q) return true;
  const tokens = q.split(/\s+/).filter(Boolean);
  const haystack = normalizeSearch(
    [
      app.displayName,
      app.name,
      app.description,
      app.repo,
      app.category,
      app.language ?? "",
      ...app.topics,
      ...app.platforms,
      app.displayName === "Crimson.Hov" ? "crimson hov streamer twitch kick obs" : "",
      app.id === "deskph" ? "huawei stream deck panel tactil" : "",
    ].join(" "),
  );
  return tokens.every((token) => haystack.includes(token));
}

export function sortApps(apps: AppEntry[], mode: SortMode): AppEntry[] {
  const copy = [...apps];
  if (mode === "name") {
    copy.sort((a, b) => a.displayName.localeCompare(b.displayName, "es", { sensitivity: "base" }));
  } else if (mode === "stars") {
    copy.sort((a, b) => b.stars - a.stars || a.displayName.localeCompare(b.displayName));
  } else {
    copy.sort((a, b) => {
      const ad = latestRelease(a)?.publishedAt ?? "";
      const bd = latestRelease(b)?.publishedAt ?? "";
      if (ad !== bd) return bd.localeCompare(ad);
      return (b.pushedAt ?? "").localeCompare(a.pushedAt ?? "");
    });
  }
  return copy;
}

export function filterApps(apps: AppEntry[], filters: CatalogFilters): AppEntry[] {
  const { query = "", platform = "all", category = "all", sort = "recent" } = filters;
  const filtered = apps.filter((app) => {
    if (!appMatchesQuery(app, query)) return false;
    if (!appHasPlatform(app, platform)) return false;
    if (category !== "all" && app.category !== category) return false;
    return true;
  });
  return sortApps(filtered, sort);
}

export function parseVersion(version: string): { nums: number[]; pre: string[] } {
  const cleaned = version.trim().replace(/^[vV]/, "");
  const noBuild = cleaned.split("+")[0] ?? cleaned;
  const dash = noBuild.indexOf("-");
  const core = dash >= 0 ? noBuild.slice(0, dash) : noBuild;
  const preRaw = dash >= 0 ? noBuild.slice(dash + 1) : "";
  const nums = core.split(".").map((p) => {
    const digits = p.match(/^\d+/)?.[0] ?? "0";
    return Number.parseInt(digits, 10) || 0;
  });
  const pre = preRaw ? preRaw.split(".").map((s) => s.toLowerCase()) : [];
  return { nums, pre };
}

/** Devuelve >0 si a>b, <0 si a<b, 0 si equivalen. */
export function compareVersions(a: string, b: string): number {
  const va = parseVersion(a);
  const vb = parseVersion(b);
  const len = Math.max(va.nums.length, vb.nums.length, 1);
  for (let i = 0; i < len; i += 1) {
    const x = va.nums[i] ?? 0;
    const y = vb.nums[i] ?? 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  if (va.pre.length === 0 && vb.pre.length === 0) return 0;
  if (va.pre.length === 0) return 1;
  if (vb.pre.length === 0) return -1;
  const plen = Math.max(va.pre.length, vb.pre.length);
  for (let i = 0; i < plen; i += 1) {
    const x = va.pre[i];
    const y = vb.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) return Number(x) > Number(y) ? 1 : -1;
    if (xn) return -1;
    if (yn) return 1;
    return x > y ? 1 : -1;
  }
  return 0;
}

export function findLauncherUpdate(
  catalog: Catalog | null | undefined,
  currentVersion: string,
): { entry: AppEntry; release: ReleaseInfo; asset: AssetInfo } | null {
  const entry = catalog?.apps.find((a) => a.isLauncher);
  const release = entry?.releases[0];
  if (!entry || !release) return null;
  if (compareVersions(release.version, currentVersion) <= 0) return null;
  const exes = release.assets.filter((a) => a.platform === "windows" && a.kind === "exe" && a.installable);
  // El autoactualizador solo usa instaladores NSIS y elige el más compatible
  // con la arquitectura del equipo (x64, ARM64 o neutral).
  const asset = pickBestWindows(exes, normalizeSystemArch(systemArch), () => true);
  if (!asset) return null;
  return { entry, release, asset };
}

export function installedFor(installed: InstalledApp[], appId: string): InstalledApp | null {
  return installed.find((app) => app.appId === appId) ?? null;
}

export function updateFor(updates: UpdateInfo[], appId: string): UpdateInfo | null {
  return updates.find((u) => u.appId === appId) ?? null;
}

export interface FeedItem {
  app: AppEntry;
  release: ReleaseInfo;
}

export function releaseFeed(catalog: Catalog | null | undefined, limit = 12): FeedItem[] {
  const items: FeedItem[] = [];
  for (const app of userApps(catalog)) {
    for (const release of app.releases) {
      items.push({ app, release });
    }
  }
  items.sort((a, b) => (b.release.publishedAt ?? "").localeCompare(a.release.publishedAt ?? ""));
  return items.slice(0, limit);
}

export function platformCounts(apps: AppEntry[]): Record<string, number> {
  const counts: Record<string, number> = {
    all: apps.length,
    windows: 0,
    android: 0,
    linux: 0,
    macos: 0,
    source: 0,
  };
  for (const app of apps) {
    for (const p of app.platforms) {
      if (p in counts) counts[p] += 1;
    }
    if (app.releases.length === 0) counts.source += 1;
  }
  return counts;
}

const MONOGRAM_PALETTES: Array<[string, string, string]> = [
  ["#8f1418", "#d93a44", "#ffd3cf"],
  ["#6f1d3a", "#c73b68", "#ffd5e3"],
  ["#5e1a1a", "#e0653c", "#ffe1c9"],
  ["#3c1c5c", "#8a4bd1", "#eadcff"],
  ["#173f5f", "#2f82c4", "#d8efff"],
  ["#124a44", "#1fa38e", "#cffff4"],
  ["#4a3a12", "#c7962c", "#fff1c7"],
  ["#26262e", "#565666", "#f0f0f5"],
];

export function monogramPalette(id: string): [string, string, string] {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return MONOGRAM_PALETTES[hash % MONOGRAM_PALETTES.length];
}

export function initialsFor(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ ]/g, " ").trim();
  if (!cleaned) return "?";
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  const single = words[0];
  // CamelCase: MoHov -> MH, DeskPH -> DP
  const caps = single.match(/[A-ZÁÉÍÓÚÑ]/g);
  if (caps && caps.length >= 2) return (caps[0] + caps[caps.length - 1]).toUpperCase();
  return single.slice(0, 2).toUpperCase();
}

export function formatBytes(bytes: number, locale = "es"): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const formatted = new Intl.NumberFormat(locale, {
    maximumFractionDigits: idx === 0 ? 0 : value >= 100 ? 0 : 1,
    minimumFractionDigits: idx === 0 ? 0 : value >= 100 ? 0 : 1,
  }).format(value);
  return `${formatted} ${units[idx]}`;
}

export function formatSpeed(bps: number, locale = "es"): string {
  if (!Number.isFinite(bps) || bps <= 0) return "";
  return `${formatBytes(bps, locale)}/s`;
}

function safeLocale(locale: string): string {
  return locale === "en" ? "en-US" : locale === "zh" ? "zh-CN" : "es-MX";
}

export function formatDate(iso: string, locale = "es"): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(safeLocale(locale), { day: "numeric", month: "short", year: "numeric" }).format(date);
  } catch {
    return date.toLocaleDateString();
  }
}

export function formatDateTime(epochSeconds: number, locale = "es"): string {
  if (!epochSeconds) return "—";
  const date = new Date(epochSeconds * 1000);
  try {
    return new Intl.DateTimeFormat(safeLocale(locale), {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export function formatTime(epochSeconds: number, locale = "es"): string {
  if (!epochSeconds) return "—";
  const date = new Date(epochSeconds * 1000);
  try {
    return new Intl.DateTimeFormat(safeLocale(locale), { hour: "2-digit", minute: "2-digit" }).format(date);
  } catch {
    return date.toLocaleTimeString();
  }
}

export type TranslateFn = (key: string, vars?: Record<string, string | number>) => string;

export function formatRelative(iso: string, locale: string, t: TranslateFn): string {
  const date = new Date(iso);
  const diff = Math.max(0, Date.now() - date.getTime());
  if (Number.isNaN(diff)) return "—";
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return t("time.justNow");
  if (mins < 60) return t("time.minutesAgo", { n: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return t("time.hoursAgo", { n: hours });
  const days = Math.floor(hours / 24);
  if (days < 7) return t("time.daysAgo", { n: days });
  return formatDate(iso, locale);
}

export function formatEpochRelative(epochSeconds: number, locale: string, t: TranslateFn): string {
  if (!epochSeconds) return t("time.never");
  return formatRelative(new Date(epochSeconds * 1000).toISOString(), locale, t);
}

export function releaseExcerpt(body: string, max = 170): string {
  const flat = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_`~|-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return flat.length > max ? `${flat.slice(0, max).trimEnd()}…` : flat;
}

export function sortInstalled(installed: InstalledApp[]): InstalledApp[] {
  return [...installed].sort((a, b) => a.name.localeCompare(b.name, "es", { sensitivity: "base" }));
}
