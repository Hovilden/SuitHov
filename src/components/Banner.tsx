import { CircleAlert, RefreshCw } from "@keyline-icons/react";
import { useApp } from "../context/AppContext";
import { useI18n } from "../lib/i18n";

export function Banner() {
  const { t } = useI18n();
  const { banner, refresh, checking } = useApp();
  if (!banner) return null;
  return (
    <div className={`banner banner--${banner}`} role="status">
      <CircleAlert size={17} />
      <span className="banner__text">{t(`banner.${banner}`)}</span>
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => void refresh(true)} disabled={checking}>
        <RefreshCw size={14} className={checking ? "spin" : ""} />
        {t("banner.retry")}
      </button>
    </div>
  );
}
