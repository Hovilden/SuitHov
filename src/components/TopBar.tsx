import { useEffect, useRef } from "react";
import { Bell, RefreshCw, Search, X } from "@keyline-icons/react";
import { useApp } from "../context/AppContext";
import { useI18n } from "../lib/i18n";
import { latestRelease } from "../lib/logic";

export function TopBar() {
  const { t } = useI18n();
  const {
    route,
    catalog,
    query,
    setSearchQuery,
    clearSearch,
    refresh,
    checking,
    updates,
    launcherUpdate,
    navigate,
  } = useApp();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
      if (e.key === "Escape" && document.activeElement === inputRef.current) {
        inputRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  let title = t("nav.home");
  let subtitle = t("app.tagline");
  if (route.name === "catalog") {
    title = t("catalog.title");
    subtitle = t("catalog.subtitle");
  } else if (route.name === "updates") {
    title = t("updates.title");
    subtitle = t("updates.subtitle");
  } else if (route.name === "installed") {
    title = t("installed.title");
    subtitle = t("installed.subtitle");
  } else if (route.name === "settings") {
    title = t("settings.title");
    subtitle = t("settings.subtitle");
  } else if (route.name === "about") {
    title = t("about.title");
    subtitle = t("about.subtitle");
  } else if (route.name === "detail") {
    const app = catalog?.apps.find((a) => a.id === route.appId);
    if (app) {
      title = app.displayName;
      const latest = latestRelease(app);
      subtitle = `${t("detail.by")} · ${latest ? `v${latest.version}` : t("card.noRelease")}`;
    }
  }

  const updateCount = updates.length + (launcherUpdate ? 1 : 0);

  return (
    <header className="topbar">
      <div className="topbar__heading">
        <h1 className="topbar__title">{title}</h1>
        <p className="topbar__subtitle">{subtitle}</p>
      </div>
      <div className="topbar__tools">
        <div className="searchbox">
          <Search size={16} className="searchbox__icon" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            className="searchbox__input"
            value={query}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("search.placeholder")}
            aria-label={t("search.label")}
            spellCheck={false}
            autoComplete="off"
          />
          {query ? (
            <button type="button" className="searchbox__clear" onClick={clearSearch} aria-label={t("common.clearFilters")}>
              <X size={14} />
            </button>
          ) : (
            <kbd className="searchbox__kbd">{t("search.shortcut")}</kbd>
          )}
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={() => void refresh(true)}
          disabled={checking}
          title={t("refresh.checkNow")}
          aria-label={t("refresh.checkNow")}
        >
          <RefreshCw size={18} className={checking ? "spin" : ""} />
        </button>
        <button
          type="button"
          className={`icon-btn ${updateCount > 0 ? "has-badge" : ""}`}
          onClick={() => navigate({ name: "updates" })}
          title={t("updates.title")}
          aria-label={t("updates.title")}
        >
          <Bell size={18} />
          {updateCount > 0 && <span className="icon-btn__badge">{updateCount}</span>}
        </button>
      </div>
    </header>
  );
}
