import {
  ArrowUpRight,
  BellRing,
  Calendar,
  CircleCheck,
  Download,
  LoaderCircle,
  PackageCheck,
  RefreshCw,
  Rss,
  Sparkles,
} from "@keyline-icons/react";
import { useState } from "react";
import { AppIcon } from "../components/AppIcon";
import { useApp } from "../context/AppContext";
import { useI18n } from "../lib/i18n";
import {
  formatDate,
  formatEpochRelative,
  formatTime,
  latestRelease,
  pickWindowsAsset,
  releaseExcerpt,
  releaseFeed,
  sortInstalled,
  updateFor,
} from "../lib/logic";

export function UpdatesView() {
  const { t, locale } = useI18n();
  const {
    boot,
    catalog,
    settings,
    installed,
    updates,
    launcherUpdate,
    refresh,
    checking,
    lastCheckedAt,
    navigate,
    installApp,
    installLauncherUpdate,
    activeJob,
    pushToast,
  } = useApp();
  const [bulkRunning, setBulkRunning] = useState(false);

  const checkedAt = lastCheckedAt || catalog?.checkedAt || 0;
  const rateRemaining = catalog?.rateRemaining ?? null;
  const rateReset = catalog?.rateReset ?? null;
  const feed = releaseFeed(catalog, 10);
  const sorted = sortInstalled(installed);
  const anyJob = Boolean(activeJob);
  const launcherBusy = activeJob?.appId === "suithov";
  const launcherEntry = catalog?.apps.find((a) => a.isLauncher) ?? null;
  const launcherIconApp = launcherEntry ?? {
    id: "suithov",
    displayName: "SuitHov",
    iconUrl: null,
  };
  const launcherLatest = launcherEntry ? latestRelease(launcherEntry) : null;
  const appVersion = boot?.appVersion ?? "0.0.0";

  // Actualiza una a una las apps con actualización disponible. Cada paso usa
  // el mismo motor verificado (manifiesto, hash, cierre y verificación).
  const updateAll = async () => {
    if (bulkRunning || anyJob) return;
    setBulkRunning(true);
    let done = 0;
    try {
      for (const u of [...updates]) {
        if (u.assetId === null) continue;
        const ok = await installApp(u.appId, u.assetId);
        if (ok) done += 1;
        else break;
      }
    } finally {
      setBulkRunning(false);
    }
    if (done > 0) pushToast("success", t("updates.installed.bulkDone", { count: done }));
  };

  return (
    <div className="view updates-view">
      <div className="updates-top">
        <section className="panel launcher-card">
          <div className="launcher-card__top">
            <div className="launcher-card__id">
              <AppIcon app={launcherIconApp} size={64} eager />
              <div>
                <h3>{t("updates.launcher.title")}</h3>
                <p>{t("updates.launcher.current", { version: appVersion })}</p>
              </div>
            </div>
            <span className={`chip ${launcherUpdate ? "chip--update" : "chip--installed"}`}>
              {launcherUpdate ? <Sparkles size={12} /> : <CircleCheck size={12} />}
              {launcherUpdate ? t("updates.launcher.badgeNew") : t("updates.launcher.badgeOk")}
            </span>
          </div>
          {launcherUpdate ? (
            <>
              <div className="launcher-card__versions">
                <span className="version-pill">v{appVersion}</span>
                <span className="version-arrow" aria-hidden="true">
                  →
                </span>
                <span className="version-pill version-pill--accent">v{launcherUpdate.release.version}</span>
                <span className="launcher-card__available">{t("updates.launcher.available")}</span>
              </div>
              {launcherUpdate.release.body.trim() && (
                <p className="launcher-card__notes">{releaseExcerpt(launcherUpdate.release.body, 200)}</p>
              )}
              <p className="launcher-card__note">{t("updates.launcher.note")}</p>
              <div className="launcher-card__actions">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => void installLauncherUpdate(launcherUpdate.asset.id)}
                  disabled={anyJob}
                >
                  {launcherBusy ? <LoaderCircle size={16} className="spin" /> : <Download size={16} />}
                  {launcherBusy ? t("updates.launcher.updating") : t("updates.launcher.update")}
                </button>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => navigate({ name: "about" })}
                >
                  {t("nav.about")}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="launcher-card__ok">{t("updates.launcher.upToDate")}</p>
              {launcherLatest?.body.trim() && (
                <p className="launcher-card__notes">
                  <strong>v{launcherLatest.version} · </strong>
                  {releaseExcerpt(launcherLatest.body, 170)}
                </p>
              )}
              <p className="launcher-card__note">{t("updates.launcher.note")}</p>
            </>
          )}
        </section>

        <section className="panel check-card">
          <header className="panel__head">
            <div className="panel__title">
              <span className="panel-icon">
                <BellRing size={17} />
              </span>
              <div>
                <h3>{t("updates.check.title")}</h3>
                <span>{t("updates.check.auto", { hours: settings?.checkIntervalHours ?? 6 })}</span>
              </div>
            </div>
          </header>
          <dl className="check-list">
            <div>
              <dt>
                <Calendar size={14} />
                {t("updates.check.last")}
              </dt>
              <dd>{checkedAt ? formatEpochRelative(checkedAt, locale, t) : t("time.never")}</dd>
            </div>
            <div>
              <dt>{t("updates.check.quota")}</dt>
              <dd>
                {rateRemaining !== null
                  ? t("updates.check.quotaValue", { remaining: rateRemaining })
                  : t("updates.check.quotaUnknown")}
                {rateReset && rateRemaining !== null && rateRemaining <= 5 && (
                  <span className="check-list__reset">{t("updates.check.reset", { time: formatTime(rateReset, locale) })}</span>
                )}
              </dd>
            </div>
          </dl>
          <p className="check-card__note">{t("updates.check.trayNote")}</p>
          <div className="check-card__actions">
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => void refresh(true)} disabled={checking}>
              <RefreshCw size={14} className={checking ? "spin" : ""} />
              {checking ? t("refresh.checking") : t("updates.check.now")}
            </button>
          </div>
        </section>
      </div>

      <section className="section">
        <div className="section__head">
          <div>
            <h3 className="section__title">{t("updates.installed.title")}</h3>
            <p className="section__subtitle">{t("updates.installed.subtitle")}</p>
          </div>
          {updates.length > 0 && (
            <button
              type="button"
              className="btn btn--primary btn--sm"
              disabled={anyJob || bulkRunning}
              onClick={() => void updateAll()}
            >
              {bulkRunning ? <LoaderCircle size={14} className="spin" /> : <Download size={14} />}
              {t("updates.installed.updateAll", { count: updates.length })}
            </button>
          )}
        </div>
        {sorted.length === 0 ? (
          <div className="empty-panel">
            <PackageCheck size={24} />
            <strong>{t("updates.installed.empty")}</strong>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => navigate({ name: "catalog" })}>
              {t("updates.installed.emptyCta")}
            </button>
          </div>
        ) : (
          <div className="update-list">
            {sorted.map((item) => {
              const entry = catalog?.apps.find((a) => a.id === item.appId);
              const update = updateFor(updates, item.appId);
              const busyHere = activeJob?.appId === item.appId;
              const iconApp = entry ?? { id: item.appId, displayName: item.name, iconUrl: null };
              return (
                <article key={item.appId} className={`update-row ${update ? "has-update" : ""}`}>
                  <AppIcon app={iconApp} size={48} />
                  <div className="update-row__info">
                    <div className="update-row__title">
                      <button
                        type="button"
                        className="name-btn"
                        onClick={() => entry && navigate({ name: "detail", appId: item.appId })}
                        disabled={!entry}
                      >
                        {entry?.displayName ?? item.name}
                      </button>
                      {update ? (
                        <span className="chip chip--update">
                          <Sparkles size={12} />
                          {t("updates.installed.new")}
                        </span>
                      ) : (
                        <span className="chip chip--installed">
                          <CircleCheck size={12} />
                          {t("updates.installed.upToDate")}
                        </span>
                      )}
                    </div>
                    {update ? (
                      <>
                        <p className="update-row__versions">{t("updates.installed.from", { old: update.installedVersion, new: update.latestVersion })}</p>
                        {update.notesExcerpt && <p className="update-row__notes">{update.notesExcerpt}</p>}
                      </>
                    ) : (
                      <p className="update-row__versions">
                        v{item.version}
                        {entry && latestRelease(entry) ? ` · ${t("installed.latest", { version: latestRelease(entry)?.version ?? "" })}` : ""}
                      </p>
                    )}
                  </div>
                  <div className="update-row__actions">
                    {update && (
                      <button
                        type="button"
                        className="btn btn--primary btn--sm"
                        disabled={anyJob || bulkRunning || update.assetId === null}
                        onClick={() => {
                          const release = entry?.releases.find((r) => r.tag === update.releaseTag);
                          const asset =
                            release?.assets.find((a) => a.id === update.assetId) ??
                            (entry ? pickWindowsAsset(entry, release) : null);
                          if (asset) void installApp(item.appId, asset.id);
                        }}
                      >
                        {busyHere ? <LoaderCircle size={14} className="spin" /> : <Download size={14} />}
                        {busyHere ? t("updates.installed.updating") : t("updates.installed.update")}
                      </button>
                    )}
                    {entry && (
                      <button type="button" className="btn btn--ghost btn--sm" onClick={() => navigate({ name: "detail", appId: item.appId })}>
                        {t("common.viewDetails")}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="section">
        <div className="section__head">
          <div>
            <h3 className="section__title">{t("updates.feed.title")}</h3>
            <p className="section__subtitle">{t("updates.feed.subtitle")}</p>
          </div>
          <Rss size={18} className="section__decor" />
        </div>
        {feed.length === 0 ? (
          <div className="empty-panel">
            <Rss size={24} />
            <span>{t("updates.feed.empty")}</span>
          </div>
        ) : (
          <div className="feed-list">
            {feed.map(({ app, release }) => (
              <article key={`${app.id}-${release.tag}`} className="feed-row">
                <div className="feed-row__time">
                  <span>{formatDate(release.publishedAt, locale)}</span>
                </div>
                <div className="feed-row__dot" aria-hidden="true" />
                <div className="feed-row__card">
                  <div className="feed-row__head">
                    <AppIcon app={app} size={40} />
                    <div className="feed-row__titles">
                      <strong>
                        {app.displayName} <span className="version-pill version-pill--accent">v{release.version}</span>
                      </strong>
                      <span>
                        {release.name !== release.tag ? release.name : release.tag} · {t("updates.feed.assets", { count: release.assets.filter((a) => a.kind !== "checksum").length })}
                      </span>
                    </div>
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => navigate({ name: "detail", appId: app.id })}>
                      {t("updates.feed.view")}
                      <ArrowUpRight size={14} />
                    </button>
                  </div>
                  {release.body.trim() && <p className="feed-row__excerpt">{releaseExcerpt(release.body, 220)}</p>}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
