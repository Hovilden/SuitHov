import { useEffect, useState, type MouseEvent } from "react";
import { Copy, Minus, Square, X } from "@keyline-icons/react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "../lib/api";
import { useI18n } from "../lib/i18n";

export function TitleBar() {
  const { t } = useI18n();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauri) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const win = getCurrentWindow();
    void win
      .isMaximized()
      .then((value) => {
        if (!disposed) setMaximized(value);
      })
      .catch(() => {});
    void win
      .onResized(() => {
        void win
          .isMaximized()
          .then((value) => {
            if (!disposed) setMaximized(value);
          })
          .catch(() => {});
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const minimize = () => {
    if (isTauri) void getCurrentWindow().minimize().catch(() => {});
  };
  const toggleMaximize = () => {
    if (isTauri) void getCurrentWindow().toggleMaximize().catch(() => {});
  };
  const close = () => {
    if (isTauri) void getCurrentWindow().close().catch(() => {});
  };
  const onTitleDoubleClick = (e: MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    toggleMaximize();
  };

  return (
    <header className="titlebar" data-tauri-drag-region onDoubleClick={onTitleDoubleClick}>
      <div className="titlebar__brand" data-tauri-drag-region>
        <img src="/suithov-mark.svg" alt="" width={26} height={26} draggable={false} data-tauri-drag-region />
        <span className="titlebar__name" data-tauri-drag-region>
          SuitHov
        </span>
        <span className="titlebar__tag" data-tauri-drag-region>
          HOVILDEN
        </span>
      </div>
      <div className="titlebar__drag" data-tauri-drag-region />
      <div className="titlebar__controls">
        <button type="button" className="titlebar__btn" onClick={minimize} aria-label={t("titlebar.minimize")} title={t("titlebar.minimize")}>
          <Minus size={16} />
        </button>
        <button
          type="button"
          className="titlebar__btn"
          onClick={toggleMaximize}
          aria-label={maximized ? t("titlebar.restore") : t("titlebar.maximize")}
          title={maximized ? t("titlebar.restore") : t("titlebar.maximize")}
        >
          {maximized ? <Copy size={14} /> : <Square size={13} />}
        </button>
        <button
          type="button"
          className="titlebar__btn titlebar__btn--close"
          onClick={close}
          aria-label={t("titlebar.close")}
          title={t("titlebar.close")}
        >
          <X size={17} />
        </button>
      </div>
    </header>
  );
}
