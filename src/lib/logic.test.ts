import { describe, expect, it } from "vitest";
import {
  appMatchesQuery,
  compareVersions,
  filterApps,
  findLauncherUpdate,
  formatBytes,
  initialsFor,
  pickAndroidApk,
  pickWindowsAsset,
  platformCounts,
  releaseExcerpt,
  releaseFeed,
  sortApps,
  userApps,
  visibleAssets,
} from "./logic";
import type { AppEntry, AssetInfo, Catalog, ReleaseInfo } from "./types";

function asset(overrides: Partial<AssetInfo>): AssetInfo {
  return {
    id: 1,
    name: "App_1.0_x64-setup.exe",
    size: 1000,
    downloadUrl: "https://github.com/Hovilden/App/releases/download/v1.0/App_1.0_x64-setup.exe",
    contentType: "application/octet-stream",
    digest: "sha256:" + "a".repeat(64),
    platform: "windows",
    kind: "exe",
    installable: true,
    preferred: true,
    downloadCount: 0,
    ...overrides,
  };
}

function release(version: string, assets: AssetInfo[], publishedAt = "2027-01-01T00:00:00Z"): ReleaseInfo {
  return {
    tag: `v${version}`,
    version,
    name: `App v${version}`,
    body: `## Cambios\n- **Nuevo** en v${version}\n- [ver](https://example.com/x)`,
    htmlUrl: "https://github.com/Hovilden/App/releases/tag/v" + version,
    publishedAt,
    prerelease: false,
    assets,
  };
}

function app(overrides: Partial<AppEntry>): AppEntry {
  return {
    id: "app",
    name: "App",
    displayName: "App",
    repo: "Hovilden/App",
    releasesRepo: null,
    repoUrl: "https://github.com/Hovilden/App",
    description: "Una aplicación de prueba",
    category: "utilities",
    language: "Rust",
    stars: 0,
    topics: [],
    license: "MIT",
    homepage: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2027-01-01T00:00:00Z",
    pushedAt: "2027-01-01T00:00:00Z",
    defaultBranch: "main",
    isLauncher: false,
    archived: false,
    isReleaseRepo: false,
    iconUrl: null,
    readme: "# App",
    readmeUrl: "https://raw.githubusercontent.com/Hovilden/App/main/README.md",
    releases: [],
    platforms: [],
    ...overrides,
  };
}

const mohov = app({
  id: "mohov",
  name: "MoHov",
  displayName: "MoHov",
  description: "Biblioteca multimedia local",
  category: "multimedia",
  platforms: ["windows", "android"],
  stars: 3,
  releases: [
    release("1.1.8", [
      asset({ id: 11, name: "MoHov_1.1.8_x64-setup.exe" }),
      asset({ id: 12, name: "MoHov-android.apk", platform: "android", kind: "apk", installable: false, preferred: true }),
      asset({ id: 13, name: "SHA256SUMS.txt", platform: "other", kind: "checksum", installable: false, preferred: false }),
    ]),
  ],
});
const crimson = app({
  id: "crimson.hov",
  name: "Crimson.Hov-Releases",
  displayName: "Crimson.Hov",
  description: "Centro de control para streamers de Twitch y Kick",
  category: "streaming",
  platforms: ["windows"],
  stars: 10,
  releases: [release("0.99.2", [asset({ id: 21, name: "Crimson.Hov_0.99.2_x64-setup.exe" })], "2026-12-31T17:46:34Z")],
});
const sismos = app({
  id: "sismosmx",
  name: "SismosMX",
  displayName: "SismosMX",
  description: "Monitor de sismos en México para Android",
  category: "utilities",
  stars: 0,
  releases: [],
  platforms: [],
});
const launcher = app({
  id: "suithov",
  name: "SuitHov",
  displayName: "SuitHov",
  isLauncher: true,
  releases: [
    release("0.2.0", [
      asset({ id: 31, name: "SuitHov_0.2.0_x64-setup.exe", downloadUrl: "https://github.com/Hovilden/SuitHov/releases/download/v0.2.0/SuitHov_0.2.0_x64-setup.exe" }),
    ]),
  ],
});

function catalog(apps: AppEntry[]): Catalog {
  return { owner: "Hovilden", fetchedAt: 1, checkedAt: 1, rateRemaining: 40, rateReset: 2, source: "live", warnings: [], apps };
}

describe("catálogo y filtros", () => {
  const all = [mohov, crimson, sismos];
  const cat = { ...catalog(all), apps: [mohov, crimson, sismos, launcher] };

  it("oculta el propio lanzador del catálogo de apps", () => {
    expect(userApps(cat).map((a) => a.id)).toEqual(["mohov", "crimson.hov", "sismosmx"]);
    expect(userApps(null)).toEqual([]);
  });

  it("busca sin distinguir mayúsculas ni acentos y por varias palabras", () => {
    expect(appMatchesQuery(sismos, "mexico")).toBe(true);
    expect(appMatchesQuery(sismos, "SISMOS android")).toBe(true);
    expect(appMatchesQuery(crimson, "streamer twitch")).toBe(true);
    expect(appMatchesQuery(mohov, "streamer")).toBe(false);
    expect(appMatchesQuery(mohov, "")).toBe(true);
  });

  it("filtra por plataforma, categoría y ordena", () => {
    expect(filterApps(all, { platform: "android" }).map((a) => a.id)).toEqual(["mohov"]);
    expect(filterApps(all, { platform: "source" }).map((a) => a.id)).toEqual(["sismosmx"]);
    expect(filterApps(all, { category: "streaming" }).map((a) => a.id)).toEqual(["crimson.hov"]);
    expect(filterApps(all, { query: "multimedia" }).map((a) => a.id)).toEqual(["mohov"]);
    expect(filterApps(all, { sort: "stars" }).map((a) => a.id)).toEqual(["crimson.hov", "mohov", "sismosmx"]);
    expect(filterApps(all, { sort: "name" }).map((a) => a.id)).toEqual(["crimson.hov", "mohov", "sismosmx"]);
    expect(sortApps(all, "recent").map((a) => a.id)).toEqual(["mohov", "crimson.hov", "sismosmx"]);
    expect(filterApps(all, { platform: "linux" })).toEqual([]);
  });

  it("cuenta plataformas y fuentes", () => {
    expect(platformCounts(all)).toEqual({ all: 3, windows: 2, android: 1, linux: 0, macos: 0, source: 1 });
  });

  it("elige instalador de Windows y APK y oculta archivos auxiliares", () => {
    expect(pickWindowsAsset(mohov)?.id).toBe(11);
    expect(pickAndroidApk(mohov)?.id).toBe(12);
    expect(pickWindowsAsset(crimson)?.id).toBe(21);
    expect(pickWindowsAsset(sismos)).toBeNull();
    expect(pickAndroidApk(crimson)).toBeNull();
    const visible = visibleAssets(mohov.releases[0]).map((a) => a.id);
    expect(visible).toEqual([11, 12]);
    expect(visibleAssets(null)).toEqual([]);
  });

  it("genera el feed de lanzamientos sin el lanzador y ordenado por fecha", () => {
    const feed = releaseFeed(cat, 10);
    expect(feed.map((f) => f.app.id)).toEqual(["mohov", "crimson.hov"]);
    expect(feed[0].release.version).toBe("1.1.8");
    expect(feed.some((f) => f.app.isLauncher)).toBe(false);
  });
});

describe("versiones y actualización del lanzador", () => {
  it("compara versiones con tolerancia", () => {
    expect(compareVersions("1.1.8", "1.1.7")).toBe(1);
    expect(compareVersions("0.100.0", "0.99.2")).toBe(1);
    expect(compareVersions("0.9.10", "0.99.2")).toBe(-1);
    expect(compareVersions("1.0.0", "1.0.0-rc.1")).toBe(1);
    expect(compareVersions("1.0.0-rc.2", "1.0.0-rc.1")).toBe(1);
    expect(compareVersions("1.0.0-rc.1", "1.0.0-beta.9")).toBe(1);
    expect(compareVersions("1.2", "1.2.0")).toBe(0);
    expect(compareVersions("v2.0", "2.0.0")).toBe(0);
    expect(compareVersions("1.0.0-1", "1.0.0-alpha")).toBe(-1);
  });

  it("detecta actualización de SuitHov solo si la versión publicada es mayor y hay EXE", () => {
    const found = findLauncherUpdate(catalog([launcher, mohov]), "0.1.0");
    expect(found?.release.version).toBe("0.2.0");
    expect(found?.asset.id).toBe(31);
    expect(findLauncherUpdate(catalog([launcher, mohov]), "0.2.0")).toBeNull();
    expect(findLauncherUpdate(catalog([launcher, mohov]), "0.3.0")).toBeNull();
    expect(findLauncherUpdate(catalog([mohov]), "0.1.0")).toBeNull();
    expect(findLauncherUpdate(null, "0.1.0")).toBeNull();
    const noExe = { ...launcher, releases: [release("0.3.0", [asset({ id: 40, kind: "msi", name: "x.msi" })])] };
    expect(findLauncherUpdate(catalog([noExe]), "0.1.0")).toBeNull();
  });
});

describe("utilidades de formato", () => {
  it("formatea bytes de forma legible", () => {
    expect(formatBytes(0, "es")).toBe("0 B");
    expect(formatBytes(1024, "en")).toBe("1.0 KB");
    expect(formatBytes(61951434, "es")).toMatch(/^59[,.]1 MB$/);
    expect(formatBytes(115431928, "en")).toMatch(/^110([.,]1)? MB$/);
    expect(formatBytes(-1)).toBe("—");
  });

  it("genera iniciales razonables para monogramas", () => {
    expect(initialsFor("MoHov")).toBe("MH");
    expect(initialsFor("DeskPH")).toBe("DH");
    expect(initialsFor("Crimson.Hov")).toBe("CH");
    expect(initialsFor("AudioH")).toBe("AH");
    expect(initialsFor("SuitHov")).toBe("SH");
    expect(initialsFor("")).toBe("?");
  });

  it("resume notas de versión en texto plano", () => {
    const excerpt = releaseExcerpt("## Novedades\n- **Nueva** función\n- Corrige [error](https://example.com/bug)\n\n```js\nnoise()\n```", 120);
    expect(excerpt).toContain("Nueva");
    expect(excerpt).toContain("función");
    expect(excerpt).toContain("error");
    expect(excerpt).not.toContain("noise");
    expect(excerpt).not.toContain("https://");
  });
});
