import type { ReactNode } from "react";
import {
  Bell,
  Grid2x2,
  House,
  Info,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
} from "@keyline-icons/react";
import { useApp } from "../context/AppContext";
import { useI18n } from "../lib/i18n";
import type { Route } from "../lib/types";

interface NavDef {
  route: Route;
  labelKey: string;
  icon: ReactNode;
  badge?: number;
  activeWhen: (route: Route) => boolean;
}

export function Sidebar() {
  const { t } = useI18n();
  const {
    boot,
    settings,
    route,
    navigate,
    updates,
    installed,
    launcherUpdate,
    clearSearch,
    updateSettings,
  } = useApp();
  const collapsed = Boolean(settings?.sidebarCollapsed);

  const updateCount = updates.length + (launcherUpdate ? 1 : 0);

  const explore: NavDef[] = [
    { route: { name: "home" }, labelKey: "nav.home", icon: <House size={18} />, activeWhen: (r) => r.name === "home" },
    {
      route: { name: "catalog" },
      labelKey: "nav.catalog",
      icon: <Grid2x2 size={18} />,
      activeWhen: (r) => r.name === "catalog" || r.name === "detail",
    },
    {
      route: { name: "updates" },
      labelKey: "nav.updates",
      icon: <Bell size={18} />,
      badge: updateCount,
      activeWhen: (r) => r.name === "updates",
    },
    {
      route: { name: "installed" },
      labelKey: "nav.installed",
      icon: <Package size={18} />,
      badge: installed.length,
      activeWhen: (r) => r.name === "installed",
    },
  ];
  const system: NavDef[] = [
    {
      route: { name: "settings" },
      labelKey: "nav.settings",
      icon: <Settings size={18} />,
      activeWhen: (r) => r.name === "settings",
    },
    { route: { name: "about" }, labelKey: "nav.about", icon: <Info size={18} />, activeWhen: (r) => r.name === "about" },
  ];

  const go = (next: Route) => {
    clearSearch();
    // Al pulsar «Catálogo» siempre se vuelve a la vista completa sin filtros,
    // aunque ya estuviera activo (el reset fuerza una ruta nueva).
    navigate(next.name === "catalog" ? { ...next, reset: Date.now() } : next);
  };

  const renderLink = (item: NavDef) => {
    const active = item.activeWhen(route);
    const label = t(item.labelKey);
    return (
      <button
        key={item.labelKey}
        type="button"
        className={`side-link ${active ? "is-active" : ""} ${collapsed ? "is-collapsed" : ""}`}
        onClick={() => go(item.route)}
        title={collapsed ? label : undefined}
        aria-current={active ? "page" : undefined}
      >
        <span className="side-link__icon">{item.icon}</span>
        {!collapsed && <span className="side-link__label">{label}</span>}
        {item.badge !== undefined && item.badge > 0 && (
          <span className={`side-link__badge ${item.labelKey === "nav.updates" ? "is-hot" : ""} ${collapsed ? "is-dot" : ""}`}>
            {collapsed && item.labelKey === "nav.updates" ? "" : item.badge}
          </span>
        )}
      </button>
    );
  };

  return (
    <aside className={`sidebar ${collapsed ? "sidebar--collapsed" : ""}`} aria-label="Navegación principal">
      <nav className="sidebar__nav">
        {!collapsed && <div className="sidebar__section">{t("nav.explore")}</div>}
        {explore.map(renderLink)}
        {!collapsed && <div className="sidebar__section sidebar__section--gap">{t("nav.system")}</div>}
        {collapsed && <div className="sidebar__divider" />}
        {system.map(renderLink)}
      </nav>

      <div className="sidebar__footer">
        {launcherUpdate && (
          <button
            type="button"
            className={`side-update ${collapsed ? "is-collapsed" : ""}`}
            onClick={() => go({ name: "updates" })}
            title={t("sidebar.updateReady")}
          >
            <span className="side-update__dot" />
            {!collapsed && (
              <span className="side-update__text">
                <strong>{t("sidebar.updateReady")}</strong>
                <span>v{launcherUpdate.release.version}</span>
              </span>
            )}
          </button>
        )}
        <div className={`side-status ${collapsed ? "is-collapsed" : ""}`}>
          <img src="/suithov-mark.svg" alt="" width={28} height={28} draggable={false} />
          {!collapsed && (
            <div className="side-status__text">
              <strong>{t("sidebar.version", { version: boot?.appVersion ?? "0.0.0" })}</strong>
              <span>{t("sidebar.byHovilden")}</span>
            </div>
          )}
          <button
            type="button"
            className="side-collapse"
            onClick={() => void updateSettings({ sidebarCollapsed: !collapsed })}
            aria-label={collapsed ? t("sidebar.expand") : t("sidebar.collapse")}
            title={collapsed ? t("sidebar.expand") : t("sidebar.collapse")}
          >
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>
      </div>
    </aside>
  );
}
