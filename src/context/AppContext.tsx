import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { backend, ensureNotificationPermission, listen } from "../lib/api";
import { applyAppearance } from "../lib/appearance";
import { translate } from "../lib/i18n";
import { findLauncherUpdate, setSystemArch, userApps } from "../lib/logic";
import type {
  AppEntry,
  Bootstrap,
  Catalog,
  InstallOutcome,
  InstalledApp,
  LangpackInfo,
  ProgressEvent,
  RefreshResult,
  Route,
  Settings,
  Snapshot,
  ToastItem,
  ToastKind,
  UpdateInfo,
} from "../lib/types";

type BannerKind = "offline" | "rateLimit" | null;

interface QrTarget {
  appId: string;
  assetId: number;
}

interface AppContextValue {
  boot: Bootstrap | null;
  loading: boolean;
  fatalError: string | null;
  settings: Settings | null;
  catalog: Catalog | null;
  installed: InstalledApp[];
  updates: UpdateInfo[];
  langpacks: LangpackInfo[];
  apps: AppEntry[];
  backgroundImage: string | null;
  pendingHeroes: string[];
  acknowledgeNewRepo: (appId: string) => Promise<void>;
  launcherUpdate: ReturnType<typeof findLauncherUpdate>;
  checking: boolean;
  banner: BannerKind;
  bannerDetail: string | null;
  lastCheckedAt: number;
  route: Route;
  canGoBack: boolean;
  canGoForward: boolean;
  navigate: (route: Route) => void;
  goBack: () => void;
  goForward: () => void;
  query: string;
  setSearchQuery: (value: string) => void;
  clearSearch: () => void;
  toasts: ToastItem[];
  pushToast: (kind: ToastKind, title: string, message?: string) => number;
  dismissToast: (id: number) => void;
  refresh: (force?: boolean) => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => Promise<boolean>;
  setBackgroundImage: (dataUrl: string) => Promise<boolean>;
  clearBackgroundImage: () => Promise<boolean>;
  installApp: (appId: string, assetId: number) => Promise<InstallOutcome | null>;
  installLauncherUpdate: (assetId: number) => Promise<InstallOutcome | null>;
  activeJob: ProgressEvent | null;
  canceling: boolean;
  cancelInstall: () => Promise<void>;
  qrTarget: QrTarget | null;
  openQr: (appId: string, assetId: number) => void;
  closeQr: () => void;
  openExternal: (url: string) => Promise<void>;
  applySnapshot: (snapshot: Snapshot) => void;
  reloadSnapshot: () => Promise<void>;
  reloadLangpacks: () => Promise<void>;
  firstRunDismiss: (enableAutostart: boolean) => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp debe usarse dentro de AppProvider");
  return ctx;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const snapshotRef = useRef<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const checkingRef = useRef(false);
  const [banner, setBanner] = useState<BannerKind>(null);
  const [bannerDetail, setBannerDetail] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState(0);
  const [nav, setNav] = useState<{ entries: Route[]; index: number }>({
    entries: [{ name: "home" }],
    index: 0,
  });
  const route = nav.entries[nav.index];
  const [query, setQueryState] = useState("");
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(1);
  const [activeJob, setActiveJob] = useState<ProgressEvent | null>(null);
  const activeJobRef = useRef<ProgressEvent | null>(null);
  const [canceling, setCanceling] = useState(false);
  const [qrTarget, setQrTarget] = useState<QrTarget | null>(null);

  const pushToast = useCallback((kind: ToastKind, title: string, message?: string): number => {
    const id = toastIdRef.current;
    toastIdRef.current += 1;
    setToasts((prev) => [...prev.slice(-3), { id, kind, title, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, kind === "error" ? 7000 : kind === "update" ? 6500 : 4500);
    return id;
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const applySnapshot = useCallback((next: Snapshot) => {
    snapshotRef.current = next;
    setSnapshot(next);
  }, []);

  const applyRefreshResult = useCallback(
    (res: RefreshResult, manual: boolean) => {
      applySnapshot(res.snapshot);
      const s = res.snapshot.settings;
      setLastCheckedAt(res.checkedAt);
      setBanner(res.ok ? null : res.rateLimited ? "rateLimit" : "offline");
      setBannerDetail(res.ok ? null : res.message);
      if (res.ok) {
        for (const name of res.newApps) {
          pushToast("info", translate(s.locale, "updates.newApp", { name }));
        }
        for (const u of res.newUpdates) {
          pushToast("update", translate(s.locale, "updates.newUpdate", { name: u.name, version: u.latestVersion }));
        }
        if (manual && res.newApps.length === 0 && res.newUpdates.length === 0) {
          pushToast("success", translate(s.locale, res.fromCache ? "refresh.cached" : "refresh.updated"));
        }
      } else if (manual) {
        pushToast("error", translate(s.locale, "error.refresh"), res.message ?? undefined);
      }
    },
    [applySnapshot, pushToast],
  );

  const refresh = useCallback(
    async (force = false) => {
      if (checkingRef.current) return;
      checkingRef.current = true;
      setChecking(true);
      try {
        const res = await backend.refreshCatalog(force);
        applyRefreshResult(res, force);
      } catch (err) {
        setBanner("offline");
        setBannerDetail(String(err));
        if (force) {
          const locale = snapshotRef.current?.settings.locale ?? "es";
          pushToast("error", translate(locale, "error.refresh"), String(err));
        }
      } finally {
        checkingRef.current = false;
        setChecking(false);
      }
    },
    [applyRefreshResult, pushToast],
  );

  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);
  const applyRefreshRef = useRef(applyRefreshResult);
  useEffect(() => {
    applyRefreshRef.current = applyRefreshResult;
  }, [applyRefreshResult]);

  // Arranque y listeners de eventos del backend.
  useEffect(() => {
    let alive = true;
    const unlisteners: Array<() => void> = [];
    const wire = async () => {
      const u1 = await listen<RefreshResult>("catalog://updated", (res) => {
        if (alive) applyRefreshRef.current(res, false);
      });
      const u2 = await listen<ProgressEvent>("install://progress", (p) => {
        if (!alive) return;
        activeJobRef.current = p;
        setActiveJob(p);
      });
      const u3 = await listen("suithov://window-shown", () => {
        if (alive) void refreshRef.current(false);
      });
      unlisteners.push(u1, u2, u3);
    };
    void wire();

    (async () => {
      try {
        const b = await backend.bootstrap();
        if (!alive) return;
        // Arquitectura real del equipo para elegir el instalador más compatible.
        setSystemArch(b.arch ?? "x64");
        setBoot(b);
        applySnapshot(b.snapshot);
        setLastCheckedAt(b.snapshot.catalog.checkedAt);
        setLoading(false);
        try {
          await backend.frontendReady();
        } catch {
          // la ventana ya está visible o se está cerrando
        }
        if (b.snapshot.settings.notifyUpdates || b.snapshot.settings.notifyNewProjects) {
          void ensureNotificationPermission();
        }
        if (alive) void refreshRef.current(false);
      } catch (err) {
        if (!alive) return;
        setFatalError(String(err));
        setLoading(false);
      }
    })();

    return () => {
      alive = false;
      for (const un of unlisteners) {
        try {
          un();
        } catch {
          // ignorar
        }
      }
    };
  }, [applySnapshot]);

  // Apariencia: tema, perfil de color, acento, brillo, fondo, marco y movimiento.
  const settingsForAppearance = snapshot?.settings;
  const backgroundForAppearance = snapshot?.backgroundImage ?? null;
  useEffect(() => {
    if (!settingsForAppearance) return;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const apply = () => {
      const resolved =
        settingsForAppearance.theme === "system"
          ? media.matches
            ? "light"
            : "dark"
          : settingsForAppearance.theme === "light"
            ? "light"
            : "dark";
      applyAppearance(settingsForAppearance, resolved, Boolean(backgroundForAppearance));
    };
    apply();
    const onChange = () => {
      if (settingsForAppearance.theme === "system") apply();
    };
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, [settingsForAppearance, backgroundForAppearance]);

  // Botones laterales del ratón para atrás/adelante.
  useEffect(() => {
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        setNav((prev) => (prev.index > 0 ? { ...prev, index: prev.index - 1 } : prev));
      } else if (e.button === 4) {
        e.preventDefault();
        setNav((prev) => (prev.index < prev.entries.length - 1 ? { ...prev, index: prev.index + 1 } : prev));
      }
    };
    window.addEventListener("mouseup", onMouseUp);
    return () => window.removeEventListener("mouseup", onMouseUp);
  }, []);

  const navigate = useCallback((next: Route) => {
    setQrTarget(null);
    setNav((prev) => {
      const current = prev.entries[prev.index];
      if (JSON.stringify(current) === JSON.stringify(next)) return prev;
      return {
        entries: [...prev.entries.slice(0, prev.index + 1), next],
        index: prev.index + 1,
      };
    });
  }, []);

  const goBack = useCallback(() => {
    setNav((prev) => (prev.index > 0 ? { ...prev, index: prev.index - 1 } : prev));
  }, []);

  const goForward = useCallback(() => {
    setNav((prev) => (prev.index < prev.entries.length - 1 ? { ...prev, index: prev.index + 1 } : prev));
  }, []);

  const setSearchQuery = useCallback((value: string) => {
    setQueryState(value);
    if (value.trim()) {
      setNav((prev) => {
        const cur = prev.entries[prev.index];
        if (cur.name === "catalog") return prev;
        return {
          entries: [...prev.entries.slice(0, prev.index + 1), { name: "catalog" }],
          index: prev.index + 1,
        };
      });
    }
  }, []);

  const clearSearch = useCallback(() => {
    setQueryState("");
  }, []);

  const updateSettings = useCallback(
    async (patch: Partial<Settings>): Promise<boolean> => {
      const current = snapshotRef.current;
      if (!current) return false;
      const next = { ...current.settings, ...patch };
      try {
        const saved = await backend.saveSettings(next);
        const base = snapshotRef.current;
        if (!base) return true;
        applySnapshot({
          ...base,
          settings: saved,
          autostartEnabled: saved.startWithWindows,
        });
        return true;
      } catch (err) {
        pushToast("error", translate(current.settings.locale, "settings.saveError", { error: String(err) }));
        return false;
      }
    },
    [applySnapshot, pushToast],
  );

  const setBackgroundImage = useCallback(
    async (dataUrl: string): Promise<boolean> => {
      try {
        const fresh = await backend.setBackgroundImage(dataUrl);
        applySnapshot(fresh);
        return true;
      } catch (err) {
        const locale = snapshotRef.current?.settings.locale ?? "es";
        pushToast("error", translate(locale, "settings.bg.error"), String(err));
        return false;
      }
    },
    [applySnapshot, pushToast],
  );

  const clearBackgroundImage = useCallback(async (): Promise<boolean> => {
    try {
      const fresh = await backend.clearBackgroundImage();
      applySnapshot(fresh);
      return true;
    } catch (err) {
      const locale = snapshotRef.current?.settings.locale ?? "es";
      pushToast("error", translate(locale, "settings.bg.error"), String(err));
      return false;
    }
  }, [applySnapshot, pushToast]);

  const acknowledgeNewRepo = useCallback(
    async (appId: string) => {
      try {
        const fresh = await backend.acknowledgeNewRepo(appId);
        applySnapshot(fresh);
      } catch (err) {
        const locale = snapshotRef.current?.settings.locale ?? "es";
        pushToast("error", translate(locale, "error.generic"), String(err));
      }
    },
    [applySnapshot, pushToast],
  );

  const reloadSnapshot = useCallback(async () => {
    const fresh = await backend.getSnapshot();
    applySnapshot(fresh);
  }, [applySnapshot]);

  const reloadLangpacks = useCallback(async () => {
    const packs = await backend.reloadLangpacks();
    const base = snapshotRef.current;
    if (base) applySnapshot({ ...base, langpacks: packs });
  }, [applySnapshot]);

  const installApp = useCallback(
    async (appId: string, assetId: number): Promise<InstallOutcome | null> => {
      const snap = snapshotRef.current;
      if (!snap) return null;
      const locale = snap.settings.locale;
      if (activeJobRef.current) {
        pushToast("info", translate(locale, "install.busy"));
        return null;
      }
      const app = snap.catalog.apps.find((a) => a.id === appId);
      const release = app?.releases.find((r) => r.assets.some((a) => a.id === assetId));
      const asset = release?.assets.find((a) => a.id === assetId);
      const optimistic: ProgressEvent = {
        appId,
        assetId,
        assetName: asset?.name ?? "",
        stage: "downloading",
        downloaded: 0,
        total: asset?.size ?? 0,
        percent: 0,
        speedBps: 0,
        message: translate(locale, "install.started"),
        cancelable: true,
      };
      activeJobRef.current = optimistic;
      setActiveJob(optimistic);
      setCanceling(false);
      try {
        const outcome = await backend.installApp(appId, assetId);
        const fresh = await backend.getSnapshot();
        applySnapshot(fresh);
        const name = fresh.catalog.apps.find((a) => a.id === appId)?.displayName ?? app?.displayName ?? appId;
        const suffix = outcome.checksumVerified ? ` · ${translate(locale, "install.checksum")}` : "";
        pushToast(
          "success",
          translate(locale, "install.success"),
          `${translate(locale, "install.successDetail", { name, version: outcome.version })}${suffix}`,
        );
        return outcome;
      } catch (err) {
        const message = typeof err === "string" ? err : String(err);
        if (/cancelada|cancelled|canceled/i.test(message)) {
          pushToast("info", translate(locale, "install.canceled"));
        } else {
          pushToast("error", translate(locale, "error.install"), message);
        }
        return null;
      } finally {
        activeJobRef.current = null;
        setActiveJob(null);
        setCanceling(false);
      }
    },
    [applySnapshot, pushToast],
  );

  const installLauncherUpdate = useCallback(
    async (assetId: number): Promise<InstallOutcome | null> => {
      const snap = snapshotRef.current;
      if (!snap) return null;
      const locale = snap.settings.locale;
      if (activeJobRef.current) {
        pushToast("info", translate(locale, "install.busy"));
        return null;
      }
      const launcher = snap.catalog.apps.find((a) => a.isLauncher);
      const release = launcher?.releases.find((r) => r.assets.some((a) => a.id === assetId));
      const asset = release?.assets.find((a) => a.id === assetId);
      const optimistic: ProgressEvent = {
        appId: "suithov",
        assetId,
        assetName: asset?.name ?? "",
        stage: "downloading",
        downloaded: 0,
        total: asset?.size ?? 0,
        percent: 0,
        speedBps: 0,
        message: translate(locale, "install.started"),
        cancelable: true,
      };
      activeJobRef.current = optimistic;
      setActiveJob(optimistic);
      setCanceling(false);
      try {
        const outcome = await backend.installLauncherUpdate(assetId);
        pushToast("update", translate(locale, "updates.launcher.title"), outcome.message);
        return outcome;
      } catch (err) {
        pushToast("error", translate(locale, "error.install"), String(err));
        return null;
      } finally {
        activeJobRef.current = null;
        setActiveJob(null);
        setCanceling(false);
      }
    },
    [pushToast],
  );

  const cancelInstall = useCallback(async () => {
    if (!activeJobRef.current) return;
    setCanceling(true);
    try {
      const ok = await backend.cancelInstall();
      if (!ok) setCanceling(false);
    } catch {
      setCanceling(false);
    }
  }, []);

  const openQr = useCallback((appId: string, assetId: number) => {
    setQrTarget({ appId, assetId });
  }, []);
  const closeQr = useCallback(() => setQrTarget(null), []);

  const openExternal = useCallback(
    async (url: string) => {
      const locale = snapshotRef.current?.settings.locale ?? "es";
      try {
        await backend.openExternal(url);
      } catch (err) {
        pushToast("error", translate(locale, "error.openExternal"), String(err));
      }
    },
    [pushToast],
  );

  const firstRunDismiss = useCallback(
    async (enableAutostart: boolean) => {
      let ok = true;
      if (enableAutostart) {
        ok = await updateSettings({ startWithWindows: true, firstRunDone: true });
        if (!ok) {
          // Aunque falle el inicio con Windows, el aviso de primer uso no debe repetirse.
          await updateSettings({ firstRunDone: true });
        }
      } else {
        ok = await updateSettings({ firstRunDone: true });
      }
      const locale = snapshotRef.current?.settings.locale ?? "es";
      if (enableAutostart) {
        pushToast(
          ok ? "success" : "error",
          ok ? translate(locale, "home.firstRun.done") : translate(locale, "home.firstRun.failed"),
        );
      }
    },
    [pushToast, updateSettings],
  );

  const apps = useMemo(() => userApps(snapshot?.catalog), [snapshot?.catalog]);
  const launcherUpdate = useMemo(
    () => (boot ? findLauncherUpdate(snapshot?.catalog, boot.appVersion) : null),
    [boot, snapshot?.catalog],
  );

  const value: AppContextValue = {
    boot,
    loading,
    fatalError,
    settings: snapshot?.settings ?? null,
    catalog: snapshot?.catalog ?? null,
    installed: snapshot?.installed ?? [],
    updates: snapshot?.updates ?? [],
    langpacks: snapshot?.langpacks ?? [],
    apps,
    backgroundImage: snapshot?.backgroundImage ?? null,
    pendingHeroes: snapshot?.pendingHeroes ?? [],
    acknowledgeNewRepo,
    launcherUpdate,
    checking,
    banner,
    bannerDetail,
    lastCheckedAt,
    route,
    canGoBack: nav.index > 0,
    canGoForward: nav.index < nav.entries.length - 1,
    navigate,
    goBack,
    goForward,
    query,
    setSearchQuery,
    clearSearch,
    toasts,
    pushToast,
    dismissToast,
    refresh,
    updateSettings,
    setBackgroundImage,
    clearBackgroundImage,
    installApp,
    installLauncherUpdate,
    activeJob,
    canceling,
    cancelInstall,
    qrTarget,
    openQr,
    closeQr,
    openExternal,
    applySnapshot,
    reloadSnapshot,
    reloadLangpacks,
    firstRunDismiss,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
