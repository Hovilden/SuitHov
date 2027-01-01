import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BadgeCheck, ChevronRight, CircleCheck, Sparkles } from "@keyline-icons/react";
import { useApp } from "../context/AppContext";
import { useI18n } from "../lib/i18n";
import { categoryKey, installedFor, latestRelease, updateFor } from "../lib/logic";
import type { AppEntry } from "../lib/types";
import { AppIcon } from "./AppIcon";
import { PlatformIcon } from "./PlatformIcon";

interface FloatState {
  cardRect: DOMRect;
  left: number;
  width: number;
  top: number;
  placement: "down" | "up";
  ready: boolean;
}

/**
 * Tarjeta de aplicación. Al pasar el cursor o enfocar, la descripción se abre
 * en un panel flotante (portal a `document.body`) que no altera la rejilla ni
 * empuja al resto de tarjetas.
 */
export function AppCard({ app, onOpen }: { app: AppEntry; onOpen: (appId: string) => void }) {
  const { t } = useI18n();
  const { installed, updates } = useApp();
  const latest = latestRelease(app);
  const installedApp = installedFor(installed, app.id);
  const update = updateFor(updates, app.id);
  const tags: string[] = app.platforms.length > 0 ? app.platforms : ["source"];

  const recent = latest ? Date.now() - new Date(latest.publishedAt).getTime() < 21 * 24 * 3600 * 1000 : false;

  const cardRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | null>(null);
  const [float, setFloat] = useState<FloatState | null>(null);

  const open = () => onOpen(app.id);

  const cancelClose = useCallback(() => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

  const closeSoon = useCallback(() => {
    cancelClose();
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      setFloat(null);
    }, 130);
  }, [cancelClose]);

  const openFloat = useCallback(() => {
    const el = cardRef.current;
    if (!el) return;
    cancelClose();
    const rect = el.getBoundingClientRect();
    const width = Math.min(320, Math.max(248, rect.width));
    const margin = 10;
    const left = Math.min(Math.max(margin, rect.left), Math.max(margin, window.innerWidth - width - margin));
    setFloat((prev) => ({
      cardRect: rect,
      left,
      width,
      top: prev && prev.ready ? prev.top : 0,
      placement: prev && prev.ready ? prev.placement : "down",
      ready: false,
    }));
  }, [cancelClose]);

  // Mide el panel ya renderizado para colgarlo debajo (o encima si no cabe).
  useLayoutEffect(() => {
    if (!float || float.ready) return;
    const panel = panelRef.current;
    if (!panel) return;
    const height = panel.offsetHeight;
    const gap = 8;
    const margin = 10;
    let placement: "down" | "up" = "down";
    let top = float.cardRect.bottom + gap;
    if (top + height > window.innerHeight - margin) {
      const above = float.cardRect.top - gap - height;
      if (above >= margin) {
        placement = "up";
        top = above;
      } else {
        top = Math.max(margin, window.innerHeight - margin - height);
      }
    }
    setFloat({ ...float, top, placement, ready: true });
  }, [float]);

  useEffect(() => {
    if (!float) return;
    const hide = () => setFloat(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFloat(null);
    };
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
      window.removeEventListener("keydown", onKey);
    };
  }, [float !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(
    () => () => {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    },
    [],
  );

  return (
    <>
      <article
        ref={cardRef}
        className={`app-card ${update ? "has-update" : ""} ${installedApp ? "is-installed" : ""}`}
        tabIndex={0}
        role="button"
        aria-label={`${app.displayName}. ${app.description} ${t("card.openDetail")}`}
        aria-expanded={Boolean(float)}
        onClick={open}
        onMouseEnter={openFloat}
        onMouseLeave={closeSoon}
        onFocus={openFloat}
        onBlur={(e) => {
          const next = e.relatedTarget as Node | null;
          if (next && panelRef.current?.contains(next)) return;
          closeSoon();
        }}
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
      </article>

      {float &&
        createPortal(
          <div
            ref={panelRef}
            className={`app-card__float ${float.ready ? "is-ready" : ""} ${float.placement === "up" ? "is-up" : ""}`}
            role="tooltip"
            style={{ left: float.left, top: float.top, width: float.width }}
            onMouseEnter={cancelClose}
            onMouseLeave={closeSoon}
          >
            <p className="app-card__float-desc">{app.description}</p>
            <div className="app-card__float-foot">
              <span className="app-card__float-meta">{latest ? `v${latest.version}` : t("card.noRelease")}</span>
              <button type="button" className="app-card__float-cta" onClick={open}>
                {t("card.openDetail")}
                <ChevronRight size={15} />
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
