import { useEffect, useState, type ReactNode } from "react";
import {
  BellRing,
  CircleAlert,
  Copy,
  Database,
  FolderOpen,
  Language,
  LoaderCircle,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from "@keyline-icons/react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Segmented, Toggle } from "../components/Controls";
import { useApp } from "../context/AppContext";
import { backend, copyText } from "../lib/api";
import { useI18n, UI_LOCALES } from "../lib/i18n";
import { formatBytes, formatDateTime, formatTime } from "../lib/logic";
import type { Settings, StorageInfo } from "../lib/types";

const TABS = [
  { id: "general", labelKey: "settings.tabs.general", icon: <SlidersHorizontal size={17} /> },
  { id: "updates", labelKey: "settings.tabs.updates", icon: <RefreshCw size={17} /> },
  { id: "appearance", labelKey: "settings.tabs.appearance", icon: <Palette size={17} /> },
  { id: "language", labelKey: "settings.tabs.language", icon: <Language size={17} /> },
  { id: "data", labelKey: "settings.tabs.data", icon: <Database size={17} /> },
];

const RESET_PATCH: Partial<Settings> = {
  startWithWindows: false,
  startMinimized: false,
  closeToTray: true,
  notifyUpdates: true,
  notifyNewProjects: true,
  autoCheck: true,
  checkIntervalHours: 6,
  theme: "dark",
  reducedMotion: false,
  sidebarCollapsed: false,
  locale: "es",
  readmeLang: "original",
  firstRunDone: true,
};

function Row({
  title,
  desc,
  icon,
  children,
}: {
  title: string;
  desc?: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="setting-row">
      {icon && <span className="setting-row__icon">{icon}</span>}
      <div className="setting-row__text">
        <strong>{title}</strong>
        {desc && <span>{desc}</span>}
      </div>
      <div className="setting-row__control">{children}</div>
    </div>
  );
}

export function SettingsView() {
  const { t, locale } = useI18n();
  const {
    settings,
    boot,
    catalog,
    lastCheckedAt,
    checking,
    refresh,
    updateSettings,
    langpacks,
    reloadLangpacks,
    pushToast,
  } = useApp();

  const [tab, setTab] = useState("general");
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [storageLoading, setStorageLoading] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [reloadingPacks, setReloadingPacks] = useState(false);
  const [testing, setTesting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    if (tab !== "data") return;
    let alive = true;
    setStorageLoading(true);
    backend
      .getStorageInfo()
      .then((info) => {
        if (alive) setStorage(info);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setStorageLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [tab]);

  if (!settings) return null;

  const refreshStorage = async () => {
    try {
      setStorage(await backend.getStorageInfo());
    } catch {
      // sin datos
    }
  };

  const testNotification = async () => {
    setTesting(true);
    try {
      await backend.testNotification();
      pushToast("success", t("settings.testNotificationDone"));
    } catch (err) {
      pushToast("error", t("error.notification"), String(err));
    } finally {
      setTesting(false);
    }
  };

  const openLangpacksDir = async () => {
    try {
      await backend.openLangpacksDir();
    } catch (err) {
      pushToast("error", t("error.langpacks"), String(err));
    }
  };

  const doReloadPacks = async () => {
    setReloadingPacks(true);
    try {
      await reloadLangpacks();
      pushToast("success", t("settings.langpacks.reloaded"));
    } catch (err) {
      pushToast("error", t("error.langpacks"), String(err));
    } finally {
      setReloadingPacks(false);
    }
  };

  const doClearCache = async () => {
    setClearing(true);
    try {
      const res = await backend.clearCache();
      await refreshStorage();
      pushToast("success", t("settings.data.cleaned"), res.message);
    } catch (err) {
      pushToast("error", t("error.clearCache"), String(err));
    } finally {
      setClearing(false);
    }
  };

  const copyPath = async (value: string) => {
    const ok = await copyText(value);
    pushToast(ok ? "success" : "error", ok ? t("common.copied") : t("common.copyFailed"));
  };

  const doReset = async () => {
    const ok = await updateSettings(RESET_PATCH);
    setConfirmReset(false);
    if (ok) {
      setTab("general");
      pushToast("success", t("settings.data.reset.done"));
    }
  };

  const checkedAt = lastCheckedAt || catalog?.checkedAt || 0;
  const rateRemaining = catalog?.rateRemaining ?? null;
  const rateReset = catalog?.rateReset ?? null;

  return (
    <div className="view settings-view">
      <div className="settings-layout">
        <nav className="settings-tabs" aria-label={t("settings.title")}>
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`settings-tab ${tab === item.id ? "is-active" : ""}`}
              onClick={() => setTab(item.id)}
              aria-current={tab === item.id ? "page" : undefined}
            >
              {item.icon}
              <span>{t(item.labelKey)}</span>
            </button>
          ))}
        </nav>

        <div className="settings-content">
          {tab === "general" && (
            <section className="panel settings-panel">
              <header className="settings-panel__head">
                <h3>{t("settings.general.title")}</h3>
                <p>{t("settings.general.subtitle")}</p>
              </header>
              <div className="settings-group">
                <Row title={t("settings.startWithWindows.title")} desc={t("settings.startWithWindows.desc")}>
                  <Toggle
                    checked={settings.startWithWindows}
                    onChange={(v) => void updateSettings({ startWithWindows: v })}
                    label={t("settings.startWithWindows.title")}
                    disabled={!boot?.autostartSupported}
                  />
                </Row>
                <Row title={t("settings.startMinimized.title")} desc={t("settings.startMinimized.desc")}>
                  <Toggle
                    checked={settings.startMinimized}
                    onChange={(v) => void updateSettings({ startMinimized: v })}
                    label={t("settings.startMinimized.title")}
                  />
                </Row>
                <Row title={t("settings.closeToTray.title")} desc={t("settings.closeToTray.desc")}>
                  <Toggle
                    checked={settings.closeToTray}
                    onChange={(v) => void updateSettings({ closeToTray: v })}
                    label={t("settings.closeToTray.title")}
                  />
                </Row>
              </div>
              <div className="settings-divider" />
              <div className="settings-group">
                <Row title={t("settings.notifyUpdates.title")} desc={t("settings.notifyUpdates.desc")}>
                  <Toggle
                    checked={settings.notifyUpdates}
                    onChange={(v) => void updateSettings({ notifyUpdates: v })}
                    label={t("settings.notifyUpdates.title")}
                  />
                </Row>
                <Row title={t("settings.notifyProjects.title")} desc={t("settings.notifyProjects.desc")}>
                  <Toggle
                    checked={settings.notifyNewProjects}
                    onChange={(v) => void updateSettings({ notifyNewProjects: v })}
                    label={t("settings.notifyProjects.title")}
                  />
                </Row>
              </div>
              <div className="settings-actions">
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => void testNotification()} disabled={testing}>
                  {testing ? <LoaderCircle size={14} className="spin" /> : <BellRing size={15} />}
                  {t("settings.testNotification")}
                </button>
              </div>
            </section>
          )}

          {tab === "updates" && (
            <section className="panel settings-panel">
              <header className="settings-panel__head">
                <h3>{t("settings.updates.title")}</h3>
                <p>{t("settings.updates.subtitle")}</p>
              </header>
              <div className="settings-group">
                <Row title={t("settings.autoCheck.title")} desc={t("settings.autoCheck.desc")}>
                  <Toggle
                    checked={settings.autoCheck}
                    onChange={(v) => void updateSettings({ autoCheck: v })}
                    label={t("settings.autoCheck.title")}
                  />
                </Row>
                <div className="setting-block">
                  <div className="setting-block__text">
                    <strong>{t("settings.interval.title")}</strong>
                    <span>{t("settings.interval.desc")}</span>
                  </div>
                  <Segmented
                    label={t("settings.interval.title")}
                    value={settings.checkIntervalHours}
                    onChange={(v) => void updateSettings({ checkIntervalHours: v })}
                    options={[1, 3, 6, 12, 24].map((h) => ({ value: h, label: t(`settings.interval.hour${h}`) }))}
                  />
                </div>
              </div>
              <div className="settings-divider" />
              <dl className="settings-stats">
                <div>
                  <dt>{t("settings.updates.last")}</dt>
                  <dd>{checkedAt ? formatDateTime(checkedAt, locale) : t("time.never")}</dd>
                </div>
                <div>
                  <dt>{t("settings.updates.quota")}</dt>
                  <dd>
                    {rateRemaining !== null
                      ? t("settings.updates.quotaValue", { remaining: rateRemaining })
                      : t("settings.updates.quotaUnknown")}
                    {rateReset && rateRemaining !== null && rateRemaining <= 5 && (
                      <span className="settings-stats__sub">{t("settings.updates.reset", { time: formatTime(rateReset, locale) })}</span>
                    )}
                  </dd>
                </div>
              </dl>
              <p className="settings-note">
                <CircleAlert size={14} />
                {t("settings.updates.trayNote")}
              </p>
              <div className="settings-actions">
                <button type="button" className="btn btn--primary btn--sm" onClick={() => void refresh(true)} disabled={checking}>
                  <RefreshCw size={14} className={checking ? "spin" : ""} />
                  {checking ? t("refresh.checking") : t("settings.updates.checkNow")}
                </button>
              </div>
            </section>
          )}

          {tab === "appearance" && (
            <section className="panel settings-panel">
              <header className="settings-panel__head">
                <h3>{t("settings.appearance.title")}</h3>
                <p>{t("settings.appearance.subtitle")}</p>
              </header>
              <div className="setting-block">
                <div className="setting-block__text">
                  <strong>{t("settings.theme.title")}</strong>
                  <span>{t("settings.theme.desc")}</span>
                </div>
                <Segmented
                  label={t("settings.theme.title")}
                  value={settings.theme}
                  onChange={(v) => void updateSettings({ theme: v })}
                  options={[
                    { value: "dark", label: t("settings.theme.dark"), icon: <Moon size={15} /> },
                    { value: "light", label: t("settings.theme.light"), icon: <Sun size={15} /> },
                    { value: "system", label: t("settings.theme.system"), icon: <Monitor size={15} /> },
                  ]}
                />
              </div>
              <div className="settings-divider" />
              <div className="settings-group">
                <Row title={t("settings.motion.title")} desc={t("settings.motion.desc")}>
                  <Toggle
                    checked={settings.reducedMotion}
                    onChange={(v) => void updateSettings({ reducedMotion: v })}
                    label={t("settings.motion.title")}
                  />
                </Row>
                <Row title={t("settings.sidebar.title")} desc={t("settings.sidebar.desc")}>
                  <Toggle
                    checked={settings.sidebarCollapsed}
                    onChange={(v) => void updateSettings({ sidebarCollapsed: v })}
                    label={t("settings.sidebar.title")}
                  />
                </Row>
              </div>
            </section>
          )}

          {tab === "language" && (
            <section className="panel settings-panel">
              <header className="settings-panel__head">
                <h3>{t("settings.language.title")}</h3>
                <p>{t("settings.language.subtitle")}</p>
              </header>
              <div className="setting-block">
                <div className="setting-block__text">
                  <strong>{t("settings.uiLocale.title")}</strong>
                  <span>{t("settings.uiLocale.desc")}</span>
                </div>
                <Segmented
                  label={t("settings.uiLocale.title")}
                  value={settings.locale}
                  onChange={(v) => void updateSettings({ locale: v })}
                  options={UI_LOCALES.map((l) => ({ value: l.code, label: l.label }))}
                />
              </div>
              <div className="settings-divider" />
              <div className="engine-card">
                <span className="engine-card__icon">
                  <Sparkles size={20} />
                </span>
                <div>
                  <strong>{t("settings.readmeEngine.title")}</strong>
                  <p>{t("settings.readmeEngine.desc")}</p>
                </div>
              </div>
              <div className="langpack-head">
                <h4>{t("settings.langpacks.title")}</h4>
                <div className="langpack-actions">
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => void openLangpacksDir()}>
                    <FolderOpen size={14} />
                    {t("settings.langpacks.open")}
                  </button>
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => void doReloadPacks()} disabled={reloadingPacks}>
                    <RefreshCw size={14} className={reloadingPacks ? "spin" : ""} />
                    {t("settings.langpacks.reload")}
                  </button>
                </div>
              </div>
              <div className="langpack-list">
                {langpacks.map((pack) => (
                  <div key={pack.code} className="langpack-row">
                    <div className="langpack-row__main">
                      <strong>
                        {pack.nativeName} <span className="langpack-row__code">{pack.code}</span>
                      </strong>
                      <span>{t("settings.langpacks.usedFor", { sources: pack.sourceLanguages.join(", ") || "—" })}</span>
                    </div>
                    <div className="langpack-row__meta">
                      <span className="chip chip--muted chip--xs">{t("settings.langpacks.entries", { count: pack.entryCount })}</span>
                      <span className={`chip chip--xs ${pack.builtin ? "chip--installed" : "chip--update"}`}>
                        {pack.builtin ? t("settings.langpacks.builtin") : t("settings.langpacks.custom")}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              <p className="settings-note">{t("settings.langpacks.hint")}</p>
            </section>
          )}

          {tab === "data" && (
            <section className="panel settings-panel">
              <header className="settings-panel__head">
                <h3>{t("settings.data.title")}</h3>
                <p>{t("settings.data.subtitle")}</p>
              </header>
              <div className="data-path">
                <div className="data-path__text">
                  <strong>{t("settings.data.dir")}</strong>
                  <code title={boot?.dataDir}>{boot?.dataDir ?? "—"}</code>
                </div>
                <div className="data-path__actions">
                  <button type="button" className="icon-btn icon-btn--sm" onClick={() => void copyPath(boot?.dataDir ?? "")} title={t("common.copy")} aria-label={t("common.copy")}>
                    <Copy size={15} />
                  </button>
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => void backend.openDataDir().catch(() => {})}>
                    <FolderOpen size={14} />
                    {t("settings.data.open")}
                  </button>
                </div>
              </div>

              <dl className="settings-stats settings-stats--cards">
                <div>
                  <dt>{t("settings.data.cache")}</dt>
                  <dd>{storageLoading ? <LoaderCircle size={15} className="spin" /> : formatBytes(storage?.cacheBytes ?? 0, locale)}</dd>
                </div>
                <div>
                  <dt>{t("settings.data.translations")}</dt>
                  <dd>{t("settings.data.count", { count: storage?.translationsEntries ?? 0 })}</dd>
                </div>
                <div>
                  <dt>{t("settings.data.staging")}</dt>
                  <dd>{t("settings.data.count", { count: storage?.stagingEntries ?? 0 })}</dd>
                </div>
              </dl>

              <p className="settings-note">
                <CircleAlert size={14} />
                {t("settings.data.tempNote")}
              </p>

              <div className="settings-actions settings-actions--split">
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => void doClearCache()} disabled={clearing}>
                  {clearing ? <LoaderCircle size={14} className="spin" /> : <Database size={14} />}
                  {t("settings.data.clean")}
                </button>
              </div>

              <div className="settings-divider" />
              <Row title={t("settings.data.reset.title")} desc={t("settings.data.reset.desc")}>
                <button type="button" className="btn btn--danger-ghost btn--sm" onClick={() => setConfirmReset(true)}>
                  {t("settings.data.reset.button")}
                </button>
              </Row>
            </section>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmReset}
        title={t("settings.data.resetConfirm")}
        text={t("settings.data.reset.desc")}
        confirmLabel={t("settings.data.reset.button")}
        cancelLabel={t("common.cancel")}
        danger
        onConfirm={() => void doReset()}
        onCancel={() => setConfirmReset(false)}
      />
    </div>
  );
}
