import { BadgeCheck, ChevronRight, CircleCheck, Sparkles } from "@keyline-icons/react";
import { useApp } from "../context/AppContext";
import { useI18n } from "../lib/i18n";
import { categoryKey, installedFor, latestRelease, updateFor } from "../lib/logic";
import type { AppEntry } from "../lib/types";
import { AppIcon } from "./AppIcon";
import { PlatformIcon } from "./PlatformIcon";

export function AppCard({ app, onOpen }: { app: AppEntry; onOpen: (appId: string) => void }) {
  const { t } = useI18n();
  const { installed, updates } = useApp();
  const latest = latestRelease(app);
  const installedApp = installedFor(installed, app.id);
  const update = updateFor(updates, app.id);
  const tags: string[] = app.platforms.length > 0 ? app.platforms : ["source"];

  const recent = latest ? Date.now() - new Date(latest.publishedAt).getTime() < 21 * 24 * 3600 * 1000 : false;

  const open = () => onOpen(app.id);

  return (
    <article
      className={`app-card ${update ? "has-update" : ""} ${installedApp ? "is-installed" : ""}`}
      tabIndex={0}
      role="button"
      aria-label={`${app.displayName}. ${app.description} ${t("card.openDetail")}`}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      }}
    >
      <div className="app-card__top">
        <AppIcon app={app} size={62} />
        <div className="app-card__badges">
          {update && (
            <span className="chip chip--update">
              <Sparkles size={12} />
              {t("card.updateAvailable", { version: update.latestVersion })}
            </span>
          )}
          {!update && installedApp && (
            <span className="chip chip--installed">
              <CircleCheck size={12} />
              {t("card.installed")}
            </span>
          )}
          {!latest && <span className="chip chip--soon">{t("card.soon")}</span>}
          {latest && recent && !update && !installedApp && (
            <span className="chip chip--new">
              <BadgeCheck size={12} />
              {t("card.new")}
            </span>
          )}
          {app.archived && <span className="chip chip--muted">{t("card.archived")}</span>}
        </div>
      </div>

      <div className="app-card__body">
        <h3 className="app-card__name">{app.displayName}</h3>
        <p className="app-card__meta">
          <span>{t(categoryKey(app.category))}</span>
          <span className="dot-sep" aria-hidden="true" />
          <span>{latest ? `v${latest.version}` : t("card.noRelease")}</span>
        </p>
      </div>

      <div className="app-card__platforms">
        {tags.slice(0, 4).map((platform) => (
          <span key={platform} className={`platform-tag platform-tag--${platform}`}>
            <PlatformIcon platform={platform} size={14} />
            {t(`platform.${platform}`)}
          </span>
        ))}
      </div>

      <div className="app-card__expand">
        <div className="app-card__expand-inner">
          <p className="app-card__desc">{app.description}</p>
          <div className="app-card__cta">
            <span>{t("card.openDetail")}</span>
            <ChevronRight size={15} />
          </div>
        </div>
      </div>
    </article>
  );
}
