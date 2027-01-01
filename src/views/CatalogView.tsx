import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Grid2x2, SearchX, X } from "@keyline-icons/react";
import { AppCard } from "../components/AppCard";
import { PlatformIcon } from "../components/PlatformIcon";
import { useApp } from "../context/AppContext";
import { useI18n } from "../lib/i18n";
import {
  CATEGORIES,
  FILTER_PLATFORMS,
  categoryKey,
  filterApps,
  platformCounts,
  type SortMode,
} from "../lib/logic";

export function CatalogView() {
  const { t } = useI18n();
  const { apps, query, clearSearch, navigate, route, installed, updates } = useApp();
  const catalogRoute = route.name === "catalog" ? route : null;
  const [platform, setPlatform] = useState(catalogRoute?.platform ?? "all");
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState<SortMode>("recent");

  // Cada navegación nueva al catálogo (dock de plataformas, sidebar, búsqueda
  // global) parte de filtros limpios; cambiar pills dentro de la vista no toca la ruta.
  useEffect(() => {
    if (!catalogRoute) return;
    setPlatform(catalogRoute.platform ?? "all");
    setCategory("all");
    setSort("recent");
  }, [catalogRoute]);

  const counts = useMemo(() => platformCounts(apps), [apps]);
  const results = useMemo(
    () => filterApps(apps, { query, platform, category, sort }),
    [apps, query, platform, category, sort],
  );

  const hasFilters = platform !== "all" || category !== "all" || query.trim() !== "";
  const clearAll = () => {
    setPlatform("all");
    setCategory("all");
    clearSearch();
  };

  let installedMatches = 0;
  let updateMatches = 0;
  for (const app of results) {
    if (installed.some((i) => i.appId === app.id)) installedMatches += 1;
    if (updates.some((u) => u.appId === app.id)) updateMatches += 1;
  }

  return (
    <div className="view catalog-view">
      <section className="filter-panel">
        <div className="filter-row">
          <div className="pill-row" role="tablist" aria-label={t("catalog.filterPlatform")}>
            {FILTER_PLATFORMS.map((key) => {
              const active = platform === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`filter-pill ${active ? "is-active" : ""}`}
                  onClick={() => setPlatform(key)}
                >
                  <PlatformIcon platform={key} size={15} />
                  <span>{t(`platform.${key}`)}</span>
                  <span className="filter-pill__count">{counts[key] ?? 0}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="filter-row filter-row--secondary">
          <div className="filter-selects">
            <label className="select-wrap">
              <span className="sr-only">{t("catalog.filterCategory")}</span>
              <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t("catalog.filterCategory")}>
                <option value="all">{t("catalog.categoryAll")}</option>
                {CATEGORIES.filter((c) => c !== "all").map((cat) => (
                  <option key={cat} value={cat}>
                    {t(categoryKey(cat))}
                  </option>
                ))}
              </select>
              <ChevronDown size={15} className="select-wrap__icon" />
            </label>
            <label className="select-wrap">
              <span className="sr-only">{t("catalog.sort")}</span>
              <select value={sort} onChange={(e) => setSort(e.target.value as SortMode)} aria-label={t("catalog.sort")}>
                <option value="recent">{t("catalog.sort.recent")}</option>
                <option value="name">{t("catalog.sort.name")}</option>
                <option value="stars">{t("catalog.sort.stars")}</option>
              </select>
              <ChevronDown size={15} className="select-wrap__icon" />
            </label>
          </div>
          <div className="filter-summary">
            <span className="filter-summary__count">
              {results.length === 1 ? t("catalog.countOne") : t("catalog.count", { count: results.length })}
            </span>
            {installedMatches > 0 && (
              <span className="muted-inline">
                · {installedMatches} {t("card.installed").toLowerCase()}
              </span>
            )}
            {updateMatches > 0 && (
              <span className="muted-inline">
                · {updateMatches} {t("installed.updateAvailable").toLowerCase()}
              </span>
            )}
            {hasFilters && (
              <button type="button" className="btn btn--ghost btn--xs" onClick={clearAll}>
                <X size={13} />
                {t("common.clearFilters")}
              </button>
            )}
          </div>
        </div>
      </section>

      {results.length > 0 ? (
        <div className="card-grid card-grid--catalog">
          {results.map((app) => (
            <AppCard key={app.id} app={app} onOpen={(appId) => navigate({ name: "detail", appId })} />
          ))}
        </div>
      ) : (
        <div className="empty-panel empty-panel--lg">
          <span className="empty-panel__icon">
            {hasFilters ? <SearchX size={26} /> : <Grid2x2 size={26} />}
          </span>
          <strong>{t("catalog.empty.title")}</strong>
          <span>{t("catalog.empty.text")}</span>
          {hasFilters && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={clearAll}>
              {t("common.clearFilters")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
