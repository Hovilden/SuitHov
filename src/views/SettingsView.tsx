import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties, type ReactNode } from "react";
import {
  BellRing,
  Check,
  CircleAlert,
  Copy,
  Database,
  FolderOpen,
  Frame,
  Image as ImageIcon,
  ImageOff,
  ImagePlus,
  Language,
  LoaderCircle,
  Monitor,
  Moon,
  Palette,
  PawPrint,
  Pipette,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  SwatchBook,
} from "@keyline-icons/react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Segmented, Toggle } from "../components/Controls";
import { useApp } from "../context/AppContext";
import { backend, copyText } from "../lib/api";
import {
  ACCENT_PRESETS,
  APPEARANCE_DEFAULTS,
  applyAppearance,
  BG_IMAGE_ACCEPT,
  DEFAULT_ACCENT,
  hexToHsl,
  hslToHex,
  MAX_BG_IMAGE_BYTES,
  MAX_BG_IMAGE_BRIGHTNESS,
  MAX_BG_CARD_BLUR,
  MAX_BG_CARD_TRANSPARENCY,
  MAX_BRIGHTNESS,
  MIN_BG_IMAGE_BRIGHTNESS,
  MIN_BG_CARD_BLUR,
  MIN_BG_CARD_TRANSPARENCY,
  MIN_BRIGHTNESS,
  normalizeHex,
  PROFILE_PRESETS,
  PROFILE_TONES,
} from "../lib/appearance";
import { useI18n, UI_LOCALES } from "../lib/i18n";
import { formatBytes, formatDateTime, formatTime } from "../lib/logic";
import type { ColorProfile, Settings, StorageInfo } from "../lib/types";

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
  checkIntervalHours: 12,
  theme: "dark",
  ...APPEARANCE_DEFAULTS,
  bgImageEnabled: false,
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

function SliderRow({
  title,
  desc,
  value,
  min,
  max,
  suffix,
  onChange,
  onReset,
  disabled = false,
}: {
  title: string;
  desc?: string;
  value: number;
  min: number;
  max: number;
  suffix: string;
  onChange: (value: number) => void;
  onReset?: () => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  return (
    <div className={`setting-block slider-row ${disabled ? "is-disabled" : ""}`}>
      <div className="slider-row__head">
        <div className="setting-block__text">
          <strong>{title}</strong>
          {desc && <span>{desc}</span>}
        </div>
        <div className="slider-row__value">
          <span className="slider-row__num">
            {value}
            {suffix}
          </span>
          {onReset && (
            <button
              type="button"
              className="icon-btn icon-btn--sm"
              onClick={onReset}
              title={t("settings.appearance.reset")}
              aria-label={t("settings.appearance.reset")}
              disabled={disabled}
            >
              <RotateCcw size={14} />
            </button>
          )}
        </div>
      </div>
      <input
        type="range"
        className="range-input"
        min={min}
        max={max}
        step={1}
        value={value}
        disabled={disabled}
        aria-label={title}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ "--fill": `${pct}%` } as CSSProperties}
      />
      <div className="slider-row__scale" aria-hidden="true">
        <span>
          {min}
          {suffix}
        </span>
        <span>
          {max}
          {suffix}
        </span>
      </div>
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
    setBackgroundImage,
    clearBackgroundImage,
    backgroundImage,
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
  const [bgBusy, setBgBusy] = useState(false);

  // Cambios de apariencia: los deslizadores se previsualizan al instante y se
  // guardan con un pequeño retardo para no lanzar un IPC por cada píxel.
  const [draft, setDraft] = useState<Partial<Settings>>({});
  const pendingRef = useRef<Partial<Settings>>({});
  const timerRef = useRef<number | null>(null);
  const updateSettingsRef = useRef(updateSettings);
  updateSettingsRef.current = updateSettings;

  const [hexDraft, setHexDraft] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [hueDraft, setHueDraft] = useState<number | null>(null);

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

  // Al salir de Ajustes se guarda cualquier cambio pendiente de los deslizadores.
  useEffect(
    () => () => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
        const pending = pendingRef.current;
        pendingRef.current = {};
        if (Object.keys(pending).length > 0) void updateSettingsRef.current(pending);
      }
    },
    [],
  );

  const appearance = settings ? ({ ...settings, ...draft } as Settings) : null;

  useEffect(() => {
    if (!settings || !appearance) return;
    if (Object.keys(draft).length === 0) return;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const resolved =
      appearance.theme === "system" ? (media.matches ? "light" : "dark") : appearance.theme === "light" ? "light" : "dark";
    applyAppearance(appearance, resolved, Boolean(backgroundImage));
  }, [draft, settings, appearance, backgroundImage]);

  const accent = normalizeHex(appearance?.accent) ?? DEFAULT_ACCENT;
  useEffect(() => {
    setHexDraft(accent);
  }, [accent]);

  if (!settings || !appearance) return null;

  const change = (patch: Partial<Settings>, immediate = false) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    if (immediate) {
      const merged = { ...pendingRef.current, ...patch };
      pendingRef.current = {};
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setDraft((prev) => {
        const rest = { ...prev };
        for (const key of Object.keys(merged)) delete rest[key as keyof Settings];
        return rest;
      });
      void updateSettings(merged);
    } else {
      pendingRef.current = { ...pendingRef.current, ...patch };
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        const pending = pendingRef.current;
        pendingRef.current = {};
        setDraft({});
        void updateSettings(pending);
      }, 180);
    }
  };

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
    if (ok) await clearBackgroundImage();
    setConfirmReset(false);
    if (ok) {
      setTab("general");
      pushToast("success", t("settings.data.reset.done"));
    }
  };

  // --- Apariencia -----------------------------------------------------------

  const profile = (PROFILE_PRESETS.some((p) => p.value === appearance.colorProfile)
    ? appearance.colorProfile
    : "original") as ColorProfile;
  const resolvedLight =
    appearance.theme === "light" ||
    (appearance.theme === "system" && window.matchMedia("(prefers-color-scheme: light)").matches);
  const tonesKey: "dark" | "light" = resolvedLight ? "light" : "dark";
  const accentHsl = hexToHsl(accent);
  const hue = Math.round(accentHsl.h);
  const hasBgFile = Boolean(backgroundImage || settings.bgImage);

  const commitHex = () => {
    const norm = normalizeHex(hexDraft);
    if (norm && norm !== accent) {
      change({ accent: norm }, true);
    } else {
      setHexDraft(accent);
    }
  };

  const applyHue = (value: number) => {
    setHueDraft(value);
    const s = accentHsl.s < 0.2 ? 0.7 : Math.min(1, Math.max(0.45, accentHsl.s));
    const l = Math.min(0.62, Math.max(0.34, accentHsl.l));
    change({ accent: hslToHex(value, s, l) }, false);
  };

  const onPickBackground = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const allowed = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/bmp"];
    if (!allowed.includes(file.type)) {
      pushToast("error", t("settings.bg.badType"));
      return;
    }
    if (file.size > MAX_BG_IMAGE_BYTES) {
      pushToast("error", t("settings.bg.tooBig"));
      return;
    }
    setBgBusy(true);
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      const ok = dataUrl ? await setBackgroundImage(dataUrl) : false;
      setBgBusy(false);
      if (ok) pushToast("success", t("settings.bg.done"));
    };
    reader.onerror = () => {
      setBgBusy(false);
      pushToast("error", t("settings.bg.error"), String(reader.error ?? ""));
    };
    reader.readAsDataURL(file);
  };

  const removeBackground = async () => {
    const ok = await clearBackgroundImage();
    if (ok) pushToast("success", t("settings.bg.removed"));
  };

  const testCat = () => {
    const controller = (window as unknown as { __suithovCat?: { playNow: () => boolean } }).__suithovCat;
    controller?.playNow();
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
            <div className="appearance-stack">
              <section className="panel settings-panel appearance-card">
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
                    value={appearance.theme}
                    onChange={(v) => change({ theme: v }, true)}
                    options={[
                      { value: "dark", label: t("settings.theme.dark"), icon: <Moon size={15} /> },
                      { value: "light", label: t("settings.theme.light"), icon: <Sun size={15} /> },
                      { value: "system", label: t("settings.theme.system"), icon: <Monitor size={15} /> },
                    ]}
                  />
                </div>

                <div className="settings-divider" />

                <div className="setting-block">
                  <div className="setting-block__text">
                    <strong>
                      <SwatchBook size={14} /> {t("settings.profile.title")}
                    </strong>
                    <span>{t("settings.profile.desc")}</span>
                  </div>
                  <div className="profile-grid" role="radiogroup" aria-label={t("settings.profile.title")}>
                    {PROFILE_PRESETS.map((p) => {
                      const active = profile === p.value;
                      const tones = PROFILE_TONES[p.value][tonesKey];
                      return (
                        <button
                          key={p.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`profile-option ${active ? "is-active" : ""}`}
                          onClick={() => {
                            if (!active) change({ colorProfile: p.value }, true);
                          }}
                          title={t(p.hintKey)}
                        >
                          <span className="profile-option__dots" aria-hidden="true">
                            {tones.map((tone) => (
                              <span key={tone} style={{ background: tone }} />
                            ))}
                          </span>
                          <span className="profile-option__name">{p.value.charAt(0).toUpperCase() + p.value.slice(1)}</span>
                          {active && <Check size={13} className="profile-option__check" />}
                        </button>
                      );
                    })}
                  </div>
                  <p className="setting-hint">{t(PROFILE_PRESETS.find((p) => p.value === profile)?.hintKey ?? "settings.profile.original")}</p>
                </div>

                <div className="settings-divider" />

                <div className="setting-block">
                  <div className="setting-block__text">
                    <strong>
                      <Pipette size={14} /> {t("settings.accent.title")}
                    </strong>
                    <span>{t("settings.accent.desc")}</span>
                  </div>
                  <div className="accent-presets" role="group" aria-label={t("settings.accent.title")}>
                    {ACCENT_PRESETS.map((preset) => {
                      const active = preset.value.toLowerCase() === accent.toLowerCase();
                      return (
                        <button
                          key={preset.key}
                          type="button"
                          className={`accent-swatch ${active ? "is-active" : ""}`}
                          style={{ background: preset.value }}
                          onClick={() => {
                            setHueDraft(null);
                            change({ accent: preset.value }, true);
                          }}
                          title={t(preset.labelKey)}
                          aria-label={t(preset.labelKey)}
                          aria-pressed={active}
                        >
                          {active && <Check size={13} />}
                        </button>
                      );
                    })}
                  </div>
                  <div className="accent-custom">
                    <label className="accent-picker" title={t("settings.accent.pick")}>
                      <input
                        type="color"
                        value={accent}
                        onChange={(e) => {
                          setHueDraft(null);
                          change({ accent: e.target.value }, true);
                        }}
                        aria-label={t("settings.accent.pick")}
                      />
                      <span className="accent-picker__chip" style={{ background: accent }} />
                      <span className="accent-picker__label">{t("settings.accent.pick")}</span>
                    </label>
                    <div className="accent-hex">
                      <span>#</span>
                      <input
                        type="text"
                        value={hexDraft.replace(/^#/, "")}
                        maxLength={6}
                        spellCheck={false}
                        autoComplete="off"
                        aria-label={t("settings.accent.hex")}
                        onChange={(e) => setHexDraft(e.target.value.replace(/[^0-9a-fA-F]/g, "").slice(0, 6))}
                        onBlur={commitHex}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            commitHex();
                            (e.target as HTMLInputElement).blur();
                          }
                        }}
                      />
                    </div>
                  </div>
                  <div className="accent-hue-row">
                    <span className="accent-hue-row__label">{t("settings.accent.hue")}</span>
                    <input
                      type="range"
                      className="range-input"
                      min={0}
                      max={359}
                      step={1}
                      value={hueDraft ?? hue}
                      aria-label={t("settings.accent.hue")}
                      onChange={(e) => applyHue(Number(e.target.value))}
                      onPointerUp={() => setHueDraft(null)}
                      onKeyUp={() => setHueDraft(null)}
                      onBlur={() => setHueDraft(null)}
                      style={
                        {
                          "--fill": `${((hueDraft ?? hue) / 359) * 100}%`,
                          "--hue-track":
                            "linear-gradient(90deg, #ff4d4d 0%, #ffd24d 17%, #6fe36f 33%, #4dd9e6 50%, #4d7dff 67%, #b04dff 83%, #ff4d9d 100%)",
                        } as CSSProperties
                      }
                    />
                  </div>
                </div>

                <div className="settings-divider" />

                <SliderRow
                  title={t("settings.brightness.title")}
                  desc={t("settings.brightness.desc")}
                  value={appearance.uiBrightness}
                  min={MIN_BRIGHTNESS}
                  max={MAX_BRIGHTNESS}
                  suffix="%"
                  onChange={(v) => change({ uiBrightness: v })}
                  onReset={() => change({ uiBrightness: 100 })}
                />

                <div className="settings-divider" />

                <Row title={t("settings.frame.title")} desc={t("settings.frame.desc")} icon={<Frame size={16} />}>
                  <Toggle
                    checked={appearance.roundedFrame !== false}
                    onChange={(v) => change({ roundedFrame: v }, true)}
                    label={t("settings.frame.title")}
                  />
                </Row>
              </section>

              <section className="panel settings-panel appearance-card">
                <header className="settings-panel__head">
                  <h3>{t("settings.bg.title")}</h3>
                  <p>{t("settings.bg.subtitle")}</p>
                </header>

                <div className="bg-picker">
                  <div className="bg-picker__preview" aria-hidden="true">
                    {hasBgFile && backgroundImage ? (
                      <img src={backgroundImage} alt="" draggable={false} />
                    ) : (
                      <ImageIcon size={20} />
                    )}
                  </div>
                  <div className="bg-picker__text">
                    <strong>{t("settings.bg.image.title")}</strong>
                    <span>{hasBgFile ? t("settings.bg.image.ready") : t("settings.bg.image.desc")}</span>
                  </div>
                  <div className="bg-picker__actions">
                    <input
                      ref={fileRef}
                      type="file"
                      accept={BG_IMAGE_ACCEPT}
                      className="sr-only"
                      onChange={onPickBackground}
                      tabIndex={-1}
                    />
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => fileRef.current?.click()}
                      disabled={bgBusy}
                    >
                      {bgBusy ? <LoaderCircle size={14} className="spin" /> : <ImagePlus size={14} />}
                      {hasBgFile ? t("settings.bg.image.change") : t("settings.bg.image.pick")}
                    </button>
                    {hasBgFile && (
                      <button type="button" className="btn btn--danger-ghost btn--sm" onClick={() => void removeBackground()} disabled={bgBusy}>
                        <ImageOff size={14} />
                        {t("settings.bg.image.remove")}
                      </button>
                    )}
                  </div>
                </div>

                <Row title={t("settings.bg.enable.title")} desc={t("settings.bg.enable.desc")}>
                  <Toggle
                    checked={Boolean(settings.bgImageEnabled) && hasBgFile}
                    onChange={(v) => change({ bgImageEnabled: v }, true)}
                    label={t("settings.bg.enable.title")}
                    disabled={!hasBgFile}
                  />
                </Row>

                <SliderRow
                  title={t("settings.bg.brightness.title")}
                  desc={t("settings.bg.brightness.desc")}
                  value={appearance.bgImageBrightness}
                  min={MIN_BG_IMAGE_BRIGHTNESS}
                  max={MAX_BG_IMAGE_BRIGHTNESS}
                  suffix="%"
                  onChange={(v) => change({ bgImageBrightness: v })}
                  onReset={() => change({ bgImageBrightness: 100 })}
                  disabled={!hasBgFile}
                />
                <SliderRow
                  title={t("settings.bg.transparency.title")}
                  desc={t("settings.bg.transparency.desc")}
                  value={appearance.bgCardTransparency}
                  min={MIN_BG_CARD_TRANSPARENCY}
                  max={MAX_BG_CARD_TRANSPARENCY}
                  suffix="%"
                  onChange={(v) => change({ bgCardTransparency: v })}
                  onReset={() => change({ bgCardTransparency: 12 })}
                  disabled={!hasBgFile}
                />
                <SliderRow
                  title={t("settings.bg.blur.title")}
                  desc={t("settings.bg.blur.desc")}
                  value={appearance.bgCardBlur}
                  min={MIN_BG_CARD_BLUR}
                  max={MAX_BG_CARD_BLUR}
                  suffix=" px"
                  onChange={(v) => change({ bgCardBlur: v })}
                  onReset={() => change({ bgCardBlur: 8 })}
                  disabled={!hasBgFile}
                />
                <p className="settings-note">
                  <CircleAlert size={14} />
                  {t("settings.bg.note")}
                </p>

                <div className="settings-divider" />

                <Row title={t("settings.cat.title")} desc={t("settings.cat.desc")} icon={<PawPrint size={16} />}>
                  <div className="row-inline-controls">
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={testCat}
                      disabled={!appearance.showCat || appearance.reducedMotion}
                    >
                      <Sparkles size={14} />
                      {t("settings.cat.test")}
                    </button>
                    <Toggle
                      checked={appearance.showCat !== false}
                      onChange={(v) => change({ showCat: v }, true)}
                      label={t("settings.cat.title")}
                    />
                  </div>
                </Row>

                <div className="settings-divider" />

                <div className="settings-group">
                  <Row title={t("settings.motion.title")} desc={t("settings.motion.desc")}>
                    <Toggle
                      checked={appearance.reducedMotion}
                      onChange={(v) => change({ reducedMotion: v }, true)}
                      label={t("settings.motion.title")}
                    />
                  </Row>
                  <Row title={t("settings.sidebar.title")} desc={t("settings.sidebar.desc")}>
                    <Toggle
                      checked={appearance.sidebarCollapsed}
                      onChange={(v) => void updateSettings({ sidebarCollapsed: v })}
                      label={t("settings.sidebar.title")}
                    />
                  </Row>
                </div>
              </section>
            </div>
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
