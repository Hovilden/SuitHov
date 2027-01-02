import {
  ArrowUpRight,
  BellRing,
  ChevronRight,
  CodeXml,
  Download,
  Grid2x2,
  Laptop,
  Play,
  QrCode,
  Rocket,
  Smartphone,
  Sparkles,
  Terminal,
  Monitor,
  X,
} from "@keyline-icons/react";
import type { ComponentType } from "react";
import { AppCard } from "../components/AppCard";
import { AppIcon } from "../components/AppIcon";
import { PlatformIcon } from "../components/PlatformIcon";
import { useApp } from "../context/AppContext";
import { backend } from "../lib/api";
import { useI18n } from "../lib/i18n";
import {
  categoryKey,
  formatEpochRelative,
  installedFor,
  latestRelease,
  pickAndroidApk,
  pickWindowsAsset,
  platformCounts,
  updateFor,
} from "../lib/logic";

interface DockTile {
  key: string;
  labelKey: string;
  count: number;
  icon: ComponentType<{ size?: number }>;
  tone: string;
}

export function HomeView() {
  const { t, locale } = useI18n();
  const {
    boot,
    apps,
    settings,
    installed,
    updates,
    launcherUpdate,
    pendingHeroes,
    acknowledgeNewRepo,
    navigate,
    installApp,
    activeJob,
    openQr,
    openExternal,
    pushToast,
    firstRunDismiss,
  } = useApp();

  // El héroe «Nuevo en Hovilden» solo aparece cuando el catálogo descubre un
  // repositorio nuevo que aún no se ha anunciado, y desaparece para siempre
  // en cuanto se cierra o se abre su ficha/instalación.
  const featured = pendingHeroes.map((id) => apps.find((a) => a.id === id)).find((a) => Boolean(a)) ?? null;
  const latest = featured ? latestRelease(featured) : null;
  const installedApp = featured ? installedFor(installed, featured.id) : null;
  const update = featured ? updateFor(updates, featured.id) : null;
  const winAsset = featured ? pickWindowsAsset(featured, latest) : null;
  const apk = featured ? pickAndroidApk(featured, latest) : null;

  const totalUpdates = updates.length + (launcherUpdate ? 1 : 0);
  const counts = platformCounts(apps);

  const tiles: DockTile[] = [
    { key: "windows", labelKey: "platform.windows", count: counts.windows ?? 0, icon: Monitor, tone: "blue" },
    { key: "android", labelKey: "platform.android", count: counts.android ?? 0, icon: Smartphone, tone: "green" },
    { key: "linux", labelKey: "platform.linux", count: counts.linux ?? 0, icon: Terminal, tone: "amber" },
    { key: "macos", labelKey: "platform.macos", count: counts.macos ?? 0, icon: Laptop, tone: "violet" },
    { key: "all", labelKey: "nav.catalog", count: apps.length, icon: Grid2x2, tone: "crimson" },
  ];

  const heroBusy = Boolean(activeJob && featured && activeJob.appId === featured.id);
  const anyJob = Boolean(activeJob);

  const openInstalled = async (appId: string) => {
    try {
      await backend.openInstalledApp(appId);
    } catch (err) {
      pushToast("error", t("installed.openFailed"), String(err));
    }
  };

  let primaryLabel = t("home.hero.view");
  let PrimaryIcon: ComponentType<{ size?: number }> = ChevronRight;
  let primaryAction = () => featured && navigate({ name: "detail", appId: featured.id });
  let primaryDisabled = false;

  if (featured) {
    if (heroBusy) {
      primaryLabel = t("common.installing");
      PrimaryIcon = Sparkles;
      primaryDisabled = true;
      primaryAction = () => {};
    } else if (installedApp && !update && installedApp.exePath) {
      primaryLabel = t("home.hero.open");
      PrimaryIcon = Play;
      primaryAction = () => void openInstalled(featured.id);
    } else if (update && winAsset) {
      primaryLabel = t("home.hero.update", { version: update.latestVersion });
      PrimaryIcon = Download;
      primaryDisabled = anyJob;
      primaryAction = () => void installApp(featured.id, winAsset.id);
    } else if (winAsset && latest && !installedApp) {
      primaryLabel = t("home.hero.install");
      PrimaryIcon = Download;
      primaryDisabled = anyJob;
      primaryAction = () => void installApp(featured.id, winAsset.id);
    } else if (!latest) {
      primaryLabel = t("home.hero.soon");
      PrimaryIcon = ArrowUpRight;
      primaryAction = () => void openExternal(featured.repoUrl);
    } else {
      primaryLabel = t("home.hero.view");
      PrimaryIcon = ChevronRight;
      primaryAction = () => navigate({ name: "detail", appId: featured.id });
    }
  }

  const dismissHero = () => {
    if (featured) void acknowledgeNewRepo(featured.id);
  };
  const openDetail = () => {
    if (!featured) return;
    const id = featured.id;
    dismissHero();
    navigate({ name: "detail", appId: id });
  };

  return (
    <div className="view home-view">
      {settings && !settings.firstRunDone && !settings.startWithWindows && boot?.autostartSupported !== false && (
        <section className="firstrun" aria-label={t("home.firstRun.title")}>
          <span className="firstrun__icon">
            <Rocket size={20} />
          </span>
          <div className="firstrun__text">
            <strong>{t("home.firstRun.title")}</strong>
            <span>{t("home.firstRun.text")}</span>
          </div>
          <div className="firstrun__actions">
            <button type="button" className="btn btn--primary btn--sm" onClick={() => void firstRunDismiss(true)}>
              {t("home.firstRun.enable")}
            </button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => void firstRunDismiss(false)}>
              {t("home.firstRun.later")}
            </button>
          </div>
        </section>
      )}

      {featured && (
        <section className="hero hero--new" aria-labelledby="hero-title">
          <button type="button" className="hero__close" onClick={dismissHero} aria-label={t("common.close")} title={t("common.close")}>
            <X size={16} />
          </button>
          <div className="hero__icon">
            <AppIcon app={featured} size={68} eager />
          </div>
          <div className="hero__content">
            <div className="hero__topline">
              <span className="hero__eyebrow">
                <Sparkles size={12} />
                {t("home.hero.newRepo")}
              </span>
              {latest && (
                <>
                  <span className="hero__version">v{latest.version}</span>
                  {latest.publishedAt && (
                    <span className="hero__when">
                      {t("home.updated", {
                        time: formatEpochRelative(Math.floor(new Date(latest.publishedAt).getTime() / 1000), locale, t),
                      })}
                    </span>
                  )}
                </>
              )}
              {!latest && <span className="chip chip--soon">{t("card.soon")}</span>}
              {installedApp && !update && (
                <span className="hero__status">
                  <span className="status-dot status-dot--ok" />
                  {t("home.installedStatus", { version: installedApp.version })}
                </span>
              )}
              {update && (
                <span className="hero__status">
                  <span className="status-dot status-dot--warn" />
                  {t("home.updateStatus", { version: update.latestVersion })}
                </span>
              )}
            </div>
            <div className="hero__title-row">
              <h2 id="hero-title" className="hero__title">
                {featured.displayName}
              </h2>
            </div>
            <p className="hero__lead">{featured.description}</p>
            <div className="hero__meta">
              <span className={`platform-tag platform-tag--${featured.platforms[0] ?? "other"}`}>
                <PlatformIcon platform={featured.platforms[0] ?? "other"} size={13} />
                {t(categoryKey(featured.category))}
              </span>
              {featured.platforms.map((platform) => (
                <span key={platform} className="hero__platform">
                  <PlatformIcon platform={platform} size={13} />
                  {t(`platform.${platform}`)}
                </span>
              ))}
            </div>
          </div>
          <div className="hero__side">
            <div className="hero__actions">
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => {
                  const action = primaryAction;
                  dismissHero();
                  action();
                }}
                disabled={primaryDisabled}
              >
                <PrimaryIcon size={15} />
                {primaryLabel}
              </button>
              <button type="button" className="btn btn--ghost" onClick={openDetail}>
                {t("home.hero.view")}
                <ChevronRight size={15} />
              </button>
              {apk && !update && !installedApp && (
                <button
                  type="button"
                  className="btn btn--ghost hero__qr"
                  onClick={() => openQr(featured.id, apk.id)}
                  title={t("detail.qr")}
                  aria-label={t("detail.qr")}
                >
                  <QrCode size={15} />
                  <span>APK</span>
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {totalUpdates > 0 && (
        <button type="button" className="updates-strip" onClick={() => navigate({ name: "updates" })}>
          <span className="updates-strip__icon">
            <BellRing size={18} />
          </span>
          <span className="updates-strip__text">
            {totalUpdates === 1 ? t("home.updates.titleOne") : t("home.updates.title", { count: totalUpdates })}
          </span>
          <span className="updates-strip__cta">
            {t("home.updates.cta")}
            <ChevronRight size={15} />
          </span>
        </button>
      )}

      <section className="section">
        <div className="section__head">
          <div>
            <h3 className="section__title">{t("home.platforms.title")}</h3>
            <p className="section__subtitle">{t("home.platforms.subtitle")}</p>
          </div>
        </div>
        <div className="dock-grid">
          {tiles.map((tile) => {
            const Icon = tile.icon;
            return (
              <button
                key={tile.key}
                type="button"
                className={`dock-tile dock-tile--${tile.tone}`}
                onClick={() => navigate({ name: "catalog", platform: tile.key === "all" ? undefined : tile.key })}
              >
                <span className="dock-tile__icon">
                  <Icon size={20} />
                </span>
                <span className="dock-tile__body">
                  <strong>{tile.count}</strong>
                  <span>{t(tile.labelKey)}</span>
                </span>
                <span className="dock-tile__hint" aria-hidden="true">
                  <ChevronRight size={16} />
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="section">
        <div className="section__head">
          <div>
            <h3 className="section__title">{t("home.catalog.title")}</h3>
            <p className="section__subtitle">{t("home.catalog.subtitle")}</p>
          </div>
          {apps.length > 0 && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => navigate({ name: "catalog" })}>
              {t("home.catalog.all")}
              <ChevronRight size={15} />
            </button>
          )}
        </div>
        {apps.length > 0 ? (
          <div className="card-grid">
            {apps.map((app) => (
              <AppCard key={app.id} app={app} onOpen={(appId) => navigate({ name: "detail", appId })} />
            ))}
          </div>
        ) : (
          <div className="empty-panel">
            <CodeXml size={24} />
            <strong>{t("home.empty.title")}</strong>
            <span>{t("home.empty.text")}</span>
          </div>
        )}
      </section>
    </div>
  );
}
