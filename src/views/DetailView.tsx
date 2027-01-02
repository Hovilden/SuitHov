import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Calendar,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CodeXml,
  Download,
  GitBranch,
  Layers,
  LoaderCircle,
  Play,
  QrCode,
  Scale,
  ShieldCheck,
  Sparkles,
  Star,
  Tag,
  X,
} from "@keyline-icons/react";
import { AppIcon } from "../components/AppIcon";
import { MarkdownView } from "../components/MarkdownView";
import { PlatformIcon } from "../components/PlatformIcon";
import { useApp } from "../context/AppContext";
import { backend } from "../lib/api";
import { useI18n } from "../lib/i18n";
import {
  assetKindKey,
  categoryKey,
  formatBytes,
  formatDate,
  formatRelative,
  formatSpeed,
  groupAssetsByPlatform,
  installedFor,
  latestRelease,
  pickAndroidApk,
  pickWindowsAsset,
  updateFor,
  visibleAssets,
} from "../lib/logic";
import type { AssetInfo, ReleaseInfo, TranslationResult } from "../lib/types";

export function DetailView({ appId }: { appId: string }) {
  const { t, locale } = useI18n();
  const {
    catalog,
    installed,
    updates,
    activeJob,
    cancelInstall,
    canceling,
    installApp,
    openQr,
    navigate,
    goBack,
    canGoBack,
    openExternal,
    pushToast,
    langpacks,
  } = useApp();

  const app = catalog?.apps.find((a) => a.id === appId) ?? null;
  const [lang, setLang] = useState("original");
  const [translation, setTranslation] = useState<TranslationResult | null>(null);
  const [transLoading, setTransLoading] = useState(false);
  const [transError, setTransError] = useState<string | null>(null);
  const [releaseIdx, setReleaseIdx] = useState(0);
  const [showNotes, setShowNotes] = useState(false);

  useEffect(() => {
    setLang("original");
    setTranslation(null);
    setTransError(null);
    setTransLoading(false);
    setReleaseIdx(0);
    setShowNotes(false);
  }, [appId]);

  const readmeText = app?.readme ?? "";
  useEffect(() => {
    if (!app || lang === "original") {
      setTranslation(null);
      setTransError(null);
      setTransLoading(false);
      return;
    }
    let alive = true;
    setTransLoading(true);
    setTransError(null);
    backend
      .translateReadme(app.id, lang)
      .then((res) => {
        if (alive) setTranslation(res);
      })
      .catch((err) => {
        if (alive) {
          setTranslation(null);
          setTransError(String(err));
        }
      })
      .finally(() => {
        if (alive) setTransLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [app, lang, readmeText]);

  const releases = app?.releases ?? [];
  const safeIdx = Math.min(releaseIdx, Math.max(0, releases.length - 1));
  const selectedRelease = releases[safeIdx] ?? null;
  const latest = app ? latestRelease(app) : null;
  const visibleSelected = useMemo(() => visibleAssets(selectedRelease), [selectedRelease]);
  const grouped = useMemo(() => groupAssetsByPlatform(visibleSelected), [visibleSelected]);

  if (!app) {
    return (
      <div className="view detail-view">
        <button
          type="button"
          className="back-btn"
          onClick={() => (canGoBack ? goBack() : navigate({ name: "catalog" }))}
        >
          <ArrowLeft size={16} />
          {t("detail.back")}
        </button>
        <div className="empty-panel empty-panel--lg">
          <CircleAlert size={26} />
          <strong>{t("catalog.empty.title")}</strong>
          <span>{t("catalog.empty.text")}</span>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => navigate({ name: "catalog" })}>
            {t("nav.catalog")}
          </button>
        </div>
      </div>
    );
  }

  const installedApp = installedFor(installed, app.id);
  const update = updateFor(updates, app.id);
  const winAsset = pickWindowsAsset(app, latest);
  const apk = pickAndroidApk(app, latest);
  const anyJob = Boolean(activeJob);
  const jobHere = activeJob && activeJob.appId === app.id ? activeJob : null;
  const blobReadmeUrl = app.readme.trim()
    ? `${app.repoUrl}/blob/${app.defaultBranch}/README.md`
    : app.repoUrl;
  const hasChecksum = Boolean(
    latest?.assets.some((a) => a.digest?.startsWith("sha256:") || a.kind === "checksum"),
  );

  const openInstalled = async () => {
    try {
      await backend.openInstalledApp(app.id);
    } catch (err) {
      pushToast("error", t("installed.openFailed"), String(err));
    }
  };

  let primary: { label: string; icon: ReactNode; onClick: () => void; disabled: boolean } | null = null;
  if (jobHere) {
    primary = {
      label: t("common.installing"),
      icon: <LoaderCircle size={17} className="spin" />,
      onClick: () => {},
      disabled: true,
    };
  } else if (update && winAsset && latest) {
    primary = {
      label: t("detail.updateTo", { version: latest.version }),
      icon: <Download size={17} />,
      onClick: () => void installApp(app.id, winAsset.id),
      disabled: anyJob,
    };
  } else if (installedApp?.exePath) {
    primary = {
      label: t("detail.openApp"),
      icon: <Play size={17} />,
      onClick: () => void openInstalled(),
      disabled: false,
    };
  } else if (installedApp && winAsset) {
    primary = {
      label: t("detail.reinstall"),
      icon: <Download size={17} />,
      onClick: () => void installApp(app.id, winAsset.id),
      disabled: anyJob,
    };
  } else if (winAsset && latest) {
    primary = {
      label: t("detail.install", { version: latest.version }),
      icon: <Download size={17} />,
      onClick: () => void installApp(app.id, winAsset.id),
      disabled: anyJob,
    };
  } else if (apk) {
    primary = {
      label: t("detail.qr"),
      icon: <QrCode size={17} />,
      onClick: () => openQr(app.id, apk.id),
      disabled: false,
    };
  } else if (latest) {
    primary = {
      label: t("detail.repoLink"),
      icon: <ArrowUpRight size={17} />,
      onClick: () => void openExternal(app.repoUrl),
      disabled: false,
    };
  }

  const secondaryButtons: Array<{ key: string; label: string; icon: ReactNode; onClick: () => void }> = [];
  if (apk && primary?.label !== t("detail.qr")) {
    secondaryButtons.push({
      key: "android",
      label: t("detail.qr"),
      icon: <QrCode size={16} />,
      onClick: () => openQr(app.id, apk.id),
    });
  }
  if (installedApp?.exePath && primary?.label !== t("detail.openApp")) {
    secondaryButtons.push({
      key: "open",
      label: t("detail.openApp"),
      icon: <Play size={16} />,
      onClick: () => void openInstalled(),
    });
  }

  const currentPack = lang === "original" ? null : langpacks.find((p) => p.code === lang) ?? null;
  // El chip «Recomendado» de los instaladores de Windows sigue la misma
  // elección por arquitectura y tipo que usa el botón de instalar.
  const recommendedWinId = selectedRelease ? pickWindowsAsset(app, selectedRelease)?.id ?? null : null;

  return (
    <div className="view detail-view">
      <button
        type="button"
        className="back-btn"
        onClick={() => (canGoBack ? goBack() : navigate({ name: "catalog" }))}
      >
        <ArrowLeft size={16} />
        {t("detail.back")}
      </button>

      <section className="detail-hero">
        <div className="detail-hero__icon">
          <AppIcon app={app} size={108} eager />
        </div>
        <div className="detail-hero__main">
          <div className="detail-hero__chips">
            <span className="chip chip--accent">{t(categoryKey(app.category))}</span>
            {latest && <span className="chip chip--version">v{latest.version}</span>}
            {update && (
              <span className="chip chip--update">
                <Sparkles size={12} />
                {t("card.updateAvailable", { version: update.latestVersion })}
              </span>
            )}
            {!update && installedApp && (
              <span className="chip chip--installed">
                <CircleCheck size={12} />
                {t("installed.version", { version: installedApp.version })}
              </span>
            )}
            {installedApp && !update && <span className="chip chip--muted">{t("detail.installedLatest")}</span>}
            {!latest && <span className="chip chip--soon">{t("card.soon")}</span>}
            {app.archived && <span className="chip chip--muted">{t("detail.archived")}</span>}
          </div>
          <h2 className="detail-hero__title">{app.displayName}</h2>
          <p className="detail-hero__desc">{app.description}</p>
          <div className="detail-hero__meta">
            {(app.platforms.length > 0 ? app.platforms : (["source"] as const)).map((platform) => (
              <span key={platform} className={`platform-tag platform-tag--${platform}`}>
                <PlatformIcon platform={platform} size={14} />
                {t(`platform.${platform}`)}
              </span>
            ))}
            {app.pushedAt && (
              <span className="meta-text">
                <Calendar size={14} />
                {t("detail.tech.updated")}: {formatRelative(app.pushedAt, locale, t)}
              </span>
            )}
            <span className="meta-text">
              <Star size={14} />
              {app.stars}
            </span>
          </div>
          <div className="detail-hero__actions">
            {primary && (
              <button
                type="button"
                className="btn btn--primary btn--lg"
                onClick={primary.onClick}
                disabled={primary.disabled}
              >
                {primary.icon}
                {primary.label}
              </button>
            )}
            {secondaryButtons.map((btn) => (
              <button key={btn.key} type="button" className="btn btn--ghost btn--lg" onClick={btn.onClick}>
                {btn.icon}
                {btn.label}
              </button>
            ))}
            <button
              type="button"
              className="btn btn--ghost btn--lg btn--icon-text"
              onClick={() => void openExternal(app.repoUrl)}
              title={t("detail.repoLink")}
            >
              <ArrowUpRight size={17} />
              GitHub
            </button>
          </div>
          {hasChecksum && (
            <span className="detail-hero__verify">
              <ShieldCheck size={14} />
              {t("detail.verifyNote")}
            </span>
          )}

          {jobHere && (
            <div className="detail-progress" aria-live="polite">
              <div className="detail-progress__row">
                <span className="detail-progress__stage">
                  <LoaderCircle size={15} className="spin" />
                  {jobHere.stage === "downloading"
                    ? t("install.dock.downloading", { percent: Math.round(jobHere.percent) })
                    : jobHere.stage === "done"
                      ? t("install.success")
                      : t("install.dock.installing")}
                </span>
                {jobHere.stage === "downloading" && jobHere.total > 0 && (
                  <span className="detail-progress__stats">
                    {formatBytes(jobHere.downloaded, locale)} / {formatBytes(jobHere.total, locale)}
                    {jobHere.speedBps > 0 ? ` · ${formatSpeed(jobHere.speedBps, locale)}` : ""}
                  </span>
                )}
              </div>
              <div className="progress">
                <div
                  className={`progress__bar ${jobHere.stage !== "downloading" && jobHere.stage !== "done" ? "is-indeterminate" : ""}`}
                  style={{ width: `${jobHere.stage === "done" ? 100 : Math.max(3, Math.round(jobHere.percent))}%` }}
                />
              </div>
              <div className="detail-progress__foot">
                <span>{t("install.dock.hint")}</span>
                {jobHere.cancelable && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--xs"
                    onClick={() => void cancelInstall()}
                    disabled={canceling}
                  >
                    <X size={13} />
                    {canceling ? t("install.dock.canceling") : t("install.dock.cancel")}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      <div className="detail-grid">
        <section className="panel readme-panel">
          <header className="readme-panel__head">
            <div className="readme-panel__title">
              <span className="panel-icon">
                <BookOpen size={18} />
              </span>
              <div>
                <h3>{t("detail.readme")}</h3>
                <span>
                  {lang === "original"
                    ? `README.md · ${t("detail.original")}`
                    : `${currentPack?.nativeName ?? lang} · ${t("detail.readmeHint")}`}
                </span>
              </div>
            </div>
            <div className="lang-pills" role="group" aria-label={t("detail.readmeHint")}>
              <button
                type="button"
                className={`lang-pill ${lang === "original" ? "is-active" : ""}`}
                onClick={() => setLang("original")}
                aria-pressed={lang === "original"}
              >
                {t("detail.original")}
              </button>
              {langpacks.map((pack) => (
                <button
                  key={pack.code}
                  type="button"
                  className={`lang-pill ${lang === pack.code ? "is-active" : ""}`}
                  onClick={() => setLang(pack.code)}
                  aria-pressed={lang === pack.code}
                  title={t("detail.readmeHint")}
                >
                  {pack.nativeName}
                </button>
              ))}
            </div>
          </header>

          <div className="readme-panel__bar">
            <button type="button" className="link-btn" onClick={() => void openExternal(blobReadmeUrl)}>
              <CodeXml size={14} />
              {t("detail.readmeOpen")}
              <ArrowUpRight size={13} />
            </button>
            {lang !== "original" && (
              <span className="readme-panel__offline">
                <ShieldCheck size={14} />
                {t("detail.readmeEngine")}
              </span>
            )}
          </div>

          <div className="readme-panel__body">
            {!readmeText.trim() ? (
              <div className="empty-panel">
                <CodeXml size={22} />
                <strong>{t("detail.readmeNoReadme")}</strong>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => void openExternal(app.repoUrl)}>
                  {t("detail.repoLink")}
                  <ArrowUpRight size={14} />
                </button>
              </div>
            ) : lang !== "original" && transLoading ? (
              <div className="readme-loading" role="status">
                <LoaderCircle size={20} className="spin" />
                <span>{t("detail.readmeTranslating")}</span>
                <div className="skeleton-lines" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            ) : (
              <>
                {lang !== "original" && transError && (
                  <div className="readme-note readme-note--error" role="alert">
                    <CircleAlert size={15} />
                    {t("detail.readmeError", { error: transError })}
                  </div>
                )}
                {lang !== "original" && !transError && translation && (
                  <div className={`readme-note ${translation.translated ? "readme-note--ok" : "readme-note--info"}`}>
                    {translation.translated ? <Sparkles size={15} /> : <ShieldCheck size={15} />}
                    <span>
                      {translation.translated
                        ? `${t("detail.readmeHint")} · ${t("detail.readmeTerms", { count: translation.termsTranslated })}${
                            translation.cached ? ` · ${t("detail.readmeCached")}` : ""
                          }`
                        : translation.reason === "same_language"
                          ? t("detail.readmeSame")
                          : t("detail.readmeNoLang")}
                    </span>
                  </div>
                )}
                <MarkdownView
                  markdown={!transError && translation ? translation.markdown : readmeText}
                  app={app}
                  onOpenExternal={(url) => void openExternal(url)}
                />
              </>
            )}
          </div>
        </section>

        <aside className="detail-rail">
          <section className="panel downloads-panel">
            <header className="panel__head">
              <div className="panel__title">
                <span className="panel-icon">
                  <Download size={17} />
                </span>
                <div>
                  <h3>{t("detail.downloads")}</h3>
                  {selectedRelease && <span>{t("detail.downloadsFor", { version: selectedRelease.version })}</span>}
                </div>
              </div>
            </header>

            {!selectedRelease ? (
              <div className="downloads-empty">
                <strong>{t("detail.noReleases.title")}</strong>
                <p>{t("detail.noReleases.text")}</p>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => void openExternal(app.repoUrl)}>
                  {t("detail.repoLink")}
                  <ArrowUpRight size={14} />
                </button>
              </div>
            ) : grouped.length === 0 ? (
              <div className="downloads-empty">
                <strong>{t("detail.noAssets")}</strong>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => void openExternal(selectedRelease.htmlUrl || app.repoUrl)}>
                  {t("detail.repoLink")}
                  <ArrowUpRight size={14} />
                </button>
              </div>
            ) : (
              <div className="asset-groups">
                {grouped.map((group) => (
                  <div key={group.platform} className="asset-group">
                    <div className="asset-group__head">
                      <PlatformIcon platform={group.platform} size={15} />
                      <span>{t(`platform.${group.platform}`)}</span>
                      <span className="asset-group__line" aria-hidden="true" />
                    </div>
                    <div className="asset-list">
                      {group.assets.map((asset) => (
                        <AssetRow
                          key={asset.id}
                          asset={asset}
                          recommended={
                            asset.platform === "windows" && asset.installable
                              ? asset.id === recommendedWinId
                              : asset.preferred
                          }
                          busy={anyJob}
                          active={activeJob?.assetId === asset.id}
                          onInstall={() => void installApp(app.id, asset.id)}
                          onQr={() => openQr(app.id, asset.id)}
                          onExternal={() => void openExternal(asset.downloadUrl)}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {selectedRelease && grouped.length > 0 && (
              <div className="downloads-notes">
                <p>
                  <ShieldCheck size={14} />
                  {t("detail.installNote")}
                </p>
                {visibleSelected.some((a) => a.kind === "portable_zip") && (
                  <p>
                    <Layers size={14} />
                    {t("detail.portableNote")}
                  </p>
                )}
                <p>
                  <CircleAlert size={14} />
                  {t("detail.adminNote")}
                </p>
              </div>
            )}
          </section>

          <section className="panel tech-panel">
            <header className="panel__head">
              <div className="panel__title">
                <span className="panel-icon">
                  <Tag size={17} />
                </span>
                <div>
                  <h3>{t("detail.tech")}</h3>
                </div>
              </div>
            </header>
            <dl className="tech-list">
              <div>
                <dt>{t("detail.tech.repo")}</dt>
                <dd>
                  <button type="button" className="link-btn link-btn--truncate" onClick={() => void openExternal(app.repoUrl)} title={app.repo}>
                    {app.repo}
                    <ArrowUpRight size={13} />
                  </button>
                </dd>
              </div>
              {app.releasesRepo && (
                <div>
                  <dt>Releases</dt>
                  <dd>
                    <button
                      type="button"
                      className="link-btn link-btn--truncate"
                      onClick={() => void openExternal(`https://github.com/${app.releasesRepo}/releases`)}
                      title={app.releasesRepo}
                    >
                      {app.releasesRepo}
                      <ArrowUpRight size={13} />
                    </button>
                  </dd>
                </div>
              )}
              <div>
                <dt>
                  <Scale size={14} />
                  {t("detail.tech.license")}
                </dt>
                <dd>{app.license ?? "—"}</dd>
              </div>
              <div>
                <dt>
                  <CodeXml size={14} />
                  {t("detail.tech.language")}
                </dt>
                <dd>{app.language ?? "—"}</dd>
              </div>
              <div>
                <dt>
                  <Star size={14} />
                  {t("detail.tech.stars")}
                </dt>
                <dd>{app.stars}</dd>
              </div>
              <div>
                <dt>
                  <Calendar size={14} />
                  {t("detail.tech.updated")}
                </dt>
                <dd>{formatDate(app.pushedAt || app.updatedAt, locale)}</dd>
              </div>
              <div>
                <dt>
                  <GitBranch size={14} />
                  {t("detail.tech.branch")}
                </dt>
                <dd>{app.defaultBranch}</dd>
              </div>
              <div>
                <dt>
                  <Layers size={14} />
                  {t("detail.tech.category")}
                </dt>
                <dd>{t(categoryKey(app.category))}</dd>
              </div>
              {latest && (
                <div>
                  <dt>{t("detail.tech.version")}</dt>
                  <dd>v{latest.version}</dd>
                </div>
              )}
            </dl>
          </section>

          {releases.length > 0 && (
            <section className="panel versions-panel">
              <header className="panel__head">
                <div className="panel__title">
                  <span className="panel-icon">
                    <Sparkles size={17} />
                  </span>
                  <div>
                    <h3>{t("detail.versions")}</h3>
                  </div>
                </div>
              </header>
              <div className="version-list">
                {releases.map((release, idx) => (
                  <ReleaseRow
                    key={release.tag}
                    release={release}
                    active={idx === safeIdx}
                    latest={idx === 0}
                    onClick={() => {
                      setReleaseIdx(idx);
                      setShowNotes(false);
                    }}
                  />
                ))}
              </div>
              {selectedRelease && selectedRelease.body.trim() && (
                <div className="version-notes">
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm version-notes__toggle"
                    onClick={() => setShowNotes((v) => !v)}
                    aria-expanded={showNotes}
                  >
                    {showNotes ? t("detail.hideNotes") : t("detail.showNotes")}
                    <ChevronDown size={14} className={showNotes ? "rotate-180" : ""} />
                  </button>
                  {showNotes && (
                    <div className="version-notes__body">
                      <MarkdownView
                        markdown={selectedRelease.body}
                        app={app}
                        onOpenExternal={(url) => void openExternal(url)}
                      />
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

function AssetRow({
  asset,
  recommended,
  busy,
  active,
  onInstall,
  onQr,
  onExternal,
}: {
  asset: AssetInfo;
  recommended: boolean;
  busy: boolean;
  active: boolean;
  onInstall: () => void;
  onQr: () => void;
  onExternal: () => void;
}) {
  const { t, locale } = useI18n();
  const isInstaller = asset.platform === "windows" && asset.installable;
  const isApk = asset.kind === "apk";
  return (
    <div className={`asset-row ${recommended ? "is-preferred" : ""}`}>
      <div className="asset-row__info">
        <div className="asset-row__name">
          <strong title={asset.name}>{asset.name}</strong>
          {recommended && <span className="chip chip--accent chip--xs">{t("asset.recommended")}</span>}
        </div>
        <span className="asset-row__meta">
          {t(assetKindKey(asset.kind))} · {formatBytes(asset.size, locale)}
        </span>
      </div>
      <div className="asset-row__actions">
        {isInstaller && (
          <button type="button" className="btn btn--primary btn--sm" onClick={onInstall} disabled={busy}>
            {active ? <LoaderCircle size={14} className="spin" /> : <Download size={14} />}
            {t("common.install")}
          </button>
        )}
        {isApk && (
          <button type="button" className="btn btn--primary btn--sm" onClick={onQr}>
            <QrCode size={14} />
            QR
          </button>
        )}
        {!isInstaller && !isApk && (
          <button type="button" className="btn btn--ghost btn--sm" onClick={onExternal}>
            {t("detail.downloadExternal")}
            <ArrowUpRight size={13} />
          </button>
        )}
        {!isApk && (
          <button type="button" className="asset-row__qr" onClick={onQr} title={t("detail.assetQrHint")} aria-label={`${t("detail.viewQr")}: ${asset.name}`}>
            <QrCode size={16} />
          </button>
        )}
      </div>
    </div>
  );
}

function ReleaseRow({
  release,
  active,
  latest,
  onClick,
}: {
  release: ReleaseInfo;
  active: boolean;
  latest: boolean;
  onClick: () => void;
}) {
  const { t, locale } = useI18n();
  const count = visibleAssets(release).length;
  return (
    <button type="button" className={`version-row ${active ? "is-active" : ""}`} onClick={onClick}>
      <span className="version-row__main">
        <strong>
          v{release.version}
          {latest && <span className="version-row__latest">{t("detail.latest")}</span>}
        </strong>
        <span>
          {formatDate(release.publishedAt, locale)} · {t("detail.versionAssets", { count })}
        </span>
      </span>
      <ChevronRight size={15} />
    </button>
  );
}
