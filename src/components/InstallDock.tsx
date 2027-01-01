import { CircleAlert, CircleCheck, LoaderCircle, X } from "@keyline-icons/react";
import { useApp } from "../context/AppContext";
import { useI18n } from "../lib/i18n";
import { formatBytes, formatSpeed } from "../lib/logic";

export function InstallDock() {
  const { t, locale } = useI18n();
  const { activeJob, cancelInstall, canceling, catalog } = useApp();
  if (!activeJob) return null;

  const isLauncher = activeJob.appId === "suithov";
  const app = catalog?.apps.find((a) => a.id === activeJob.appId);
  const name = isLauncher ? t("updates.launcher.title") : app?.displayName ?? activeJob.appId;
  const done = activeJob.stage === "done";
  const downloading = activeJob.stage === "downloading";
  const percent = Math.max(0, Math.min(100, Math.round(activeJob.percent)));
  const title = isLauncher
    ? done
      ? t("updates.launcher.title")
      : t("install.dock.launcher")
    : t("install.dock.title", { name });
  const statusText = done
    ? t("install.success")
    : downloading
      ? t("install.dock.downloading", { percent })
      : t("install.dock.installing");

  return (
    <section className="install-dock" aria-live="polite" aria-label={title}>
      <div className="install-dock__head">
        <span className={`install-dock__icon ${done ? "is-done" : ""}`}>
          {done ? <CircleCheck size={18} /> : <LoaderCircle size={18} className="spin" />}
        </span>
        <div className="install-dock__titles">
          <strong>{title}</strong>
          <span>{statusText}</span>
        </div>
        {activeJob.cancelable && !canceling && (
          <button type="button" className="install-dock__cancel" onClick={() => void cancelInstall()}>
            <X size={14} />
            {t("install.dock.cancel")}
          </button>
        )}
        {canceling && <span className="install-dock__canceling">{t("install.dock.canceling")}</span>}
      </div>
      <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className={`progress__bar ${!downloading && !done ? "is-indeterminate" : ""}`} style={{ width: `${done ? 100 : Math.max(percent, 3)}%` }} />
      </div>
      <div className="install-dock__meta">
        <span>{t("install.dock.hint")}</span>
        {downloading && activeJob.total > 0 && (
          <span className="install-dock__stats">
            {formatBytes(activeJob.downloaded, locale)} / {formatBytes(activeJob.total, locale)}
            {activeJob.speedBps > 0 ? ` · ${formatSpeed(activeJob.speedBps, locale)}` : ""}
          </span>
        )}
      </div>
      {!done && !downloading && (
        <div className="install-dock__note">
          <CircleAlert size={13} />
          {t("detail.adminNote")}
        </div>
      )}
    </section>
  );
}
