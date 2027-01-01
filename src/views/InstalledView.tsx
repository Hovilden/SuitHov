import { useState } from "react";
import {
  Bin,
  CircleCheck,
  Download,
  FolderOpen,
  LoaderCircle,
  Package,
  PackageCheck,
  Play,
  RefreshCw,
  Sparkles,
} from "@keyline-icons/react";
import { AppIcon } from "../components/AppIcon";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useApp } from "../context/AppContext";
import { backend } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { latestRelease, pickWindowsAsset, sortInstalled, updateFor } from "../lib/logic";
import type { InstalledApp } from "../lib/types";

export function InstalledView() {
  const { t } = useI18n();
  const { installed, updates, catalog, activeJob, installApp, navigate, pushToast, applySnapshot } = useApp();
  const [confirmApp, setConfirmApp] = useState<InstalledApp | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [redetecting, setRedetecting] = useState(false);

  const sorted = sortInstalled(installed);
  const anyJob = Boolean(activeJob);

  const openApp = async (item: InstalledApp) => {
    try {
      await backend.openInstalledApp(item.appId);
    } catch (err) {
      pushToast("error", t("installed.openFailed"), String(err));
    }
  };

  const openFolder = async (item: InstalledApp) => {
    try {
      await backend.openInstalledFolder(item.appId);
    } catch (err) {
      pushToast("error", t("error.openApp"), String(err));
    }
  };

  const redetect = async () => {
    setRedetecting(true);
    try {
      const snap = await backend.redetectInstalled();
      applySnapshot(snap);
      pushToast("success", t("installed.redetected"));
    } catch (err) {
      pushToast("error", t("error.redetect"), String(err));
    } finally {
      setRedetecting(false);
    }
  };

  const doUninstall = async () => {
    if (!confirmApp) return;
    const target = confirmApp;
    setBusyId(target.appId);
    try {
      const res = await backend.uninstallApp(target.appId);
      if (res.removed) {
        const snap = await backend.getSnapshot();
        applySnapshot(snap);
        pushToast("success", t("installed.uninstalled"), res.message);
      } else {
        pushToast("info", t("installed.uninstallTitle", { name: target.name }), res.message);
      }
      setConfirmApp(null);
    } catch (err) {
      pushToast("error", t("error.uninstall"), String(err));
    } finally {
      setBusyId(null);
    }
  };

  const runUpdate = (item: InstalledApp) => {
    const entry = catalog?.apps.find((a) => a.id === item.appId);
    const update = updateFor(updates, item.appId);
    if (!entry || !update) return;
    const release = entry.releases.find((r) => r.tag === update.releaseTag) ?? latestRelease(entry);
    const asset =
      release?.assets.find((a) => a.id === update.assetId) ?? pickWindowsAsset(entry, release);
    if (asset) void installApp(item.appId, asset.id);
  };

  return (
    <div className="view installed-view">
      <div className="view-toolbar">
        <div className="view-toolbar__stats">
          <span className="stat-pill">
            <Package size={15} />
            {installed.length} · {t("nav.installed")}
          </span>
          {updates.length > 0 && (
            <span className="stat-pill stat-pill--warn">
              <Sparkles size={15} />
              {t("installed.updateAvailable")}: {updates.length}
            </span>
          )}
        </div>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => void redetect()} disabled={redetecting}>
          <RefreshCw size={14} className={redetecting ? "spin" : ""} />
          {t("installed.redetect")}
        </button>
      </div>

      {sorted.length === 0 ? (
        <div className="empty-panel empty-panel--lg">
          <span className="empty-panel__icon">
            <PackageCheck size={26} />
          </span>
          <strong>{t("installed.empty.title")}</strong>
          <span>{t("installed.empty.text")}</span>
          <button type="button" className="btn btn--primary btn--sm" onClick={() => navigate({ name: "catalog" })}>
            {t("installed.explore")}
          </button>
        </div>
      ) : (
        <div className="installed-list">
          {sorted.map((item) => {
            const entry = catalog?.apps.find((a) => a.id === item.appId);
            const update = updateFor(updates, item.appId);
            const busyHere = activeJob?.appId === item.appId;
            const iconApp = entry ?? { id: item.appId, displayName: item.name, iconUrl: null };
            const location = item.exePath ?? item.installDir ?? "";
            return (
              <article key={item.appId} className={`installed-row ${update ? "has-update" : ""}`}>
                <AppIcon app={iconApp} size={56} />
                <div className="installed-row__info">
                  <div className="installed-row__title">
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
                        {t("installed.updateAvailable")}
                      </span>
                    ) : entry ? (
                      <span className="chip chip--installed">
                        <CircleCheck size={12} />
                        {t("installed.upToDate")}
                      </span>
                    ) : null}
                    <span className="chip chip--muted">{t(`installed.${item.portable ? "portable" : item.source === "launcher" ? "viaLauncher" : "detected"}`)}</span>
                  </div>
                  <p className="installed-row__versions">
                    {t("installed.version", { version: item.version })}
                    {entry && latestRelease(entry) ? ` · ${t("installed.latest", { version: latestRelease(entry)?.version ?? "" })}` : ` · ${t("installed.noCatalog")}`}
                  </p>
                  <p className="installed-row__path" title={location}>
                    {location || t("installed.noExe")}
                  </p>
                </div>
                <div className="installed-row__actions">
                  {item.exePath ? (
                    <button type="button" className="btn btn--primary btn--sm" onClick={() => void openApp(item)}>
                      <Play size={14} />
                      {t("installed.open")}
                    </button>
                  ) : (
                    <span className="installed-row__nohint" title={t("installed.noExeHint")}>
                      {t("installed.noExe")}
                    </span>
                  )}
                  {update && (
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      disabled={anyJob}
                      onClick={() => runUpdate(item)}
                    >
                      {busyHere ? <LoaderCircle size={14} className="spin" /> : <Download size={14} />}
                      {busyHere ? t("installed.updating") : t("installed.updateAvailable")}
                    </button>
                  )}
                  {location && (
                    <button
                      type="button"
                      className="icon-btn icon-btn--sm"
                      onClick={() => void openFolder(item)}
                      title={t("installed.showInFolder")}
                      aria-label={t("installed.showInFolder")}
                    >
                      <FolderOpen size={16} />
                    </button>
                  )}
                  {(item.portable || item.uninstallString) && (
                    <button
                      type="button"
                      className="icon-btn icon-btn--sm icon-btn--danger"
                      onClick={() => setConfirmApp(item)}
                      title={t("installed.uninstall")}
                      aria-label={`${t("installed.uninstall")}: ${item.name}`}
                    >
                      <Bin size={16} />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmApp)}
        title={confirmApp ? t("installed.uninstallTitle", { name: confirmApp.name }) : ""}
        text={confirmApp ? (confirmApp.portable ? t("installed.uninstallPortable") : t("installed.uninstallRegistry")) : ""}
        confirmLabel={t("installed.confirm")}
        cancelLabel={t("installed.cancel")}
        danger
        busy={Boolean(confirmApp && busyId === confirmApp.appId)}
        onConfirm={() => void doUninstall()}
        onCancel={() => {
          if (!busyId) setConfirmApp(null);
        }}
      />
    </div>
  );
}
