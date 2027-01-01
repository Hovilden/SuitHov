import { useEffect, useState } from "react";
import { initialsFor, monogramPalette } from "../lib/logic";
import type { AppEntry } from "../lib/types";

interface AppIconProps {
  app: Pick<AppEntry, "id" | "displayName" | "iconUrl">;
  size?: number;
  className?: string;
  eager?: boolean;
}

/**
 * Icono de app con fondo oscuro opaco siempre.
 * - Con icono remoto: se pinta sobre un fondo oscuro sólido (nunca se ve el
 *   monograma detrás de un PNG transparente) y mientras carga se muestra un
 *   esqueleto discreto.
 * - Sin icono (o si la imagen falla): el monograma es el respaldo real.
 */
export function AppIcon({ app, size = 56, className = "", eager = false }: AppIconProps) {
  const isLauncher = app.id === "suithov";
  const src = isLauncher ? "/suithov-mark.svg" : app.iconUrl ?? "";
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setFailed(false);
    setLoaded(false);
  }, [src]);

  const hasSource = Boolean(src) && !failed;
  const showMonogram = !hasSource;
  const [from, , fg] = monogramPalette(app.id);
  const radius = Math.round(size * 0.24);
  const style: React.CSSProperties = {
    width: size,
    height: size,
    borderRadius: radius,
    fontSize: Math.max(11, Math.round(size * 0.32)),
  };
  if (showMonogram) {
    style.background = `linear-gradient(155deg, ${from} 0%, #0d0c11 120%)`;
    style.color = fg;
  }

  return (
    <span
      className={`app-icon ${showMonogram ? "app-icon--glyph" : "app-icon--image"} ${loaded ? "is-loaded" : ""} ${className}`}
      style={style}
      aria-hidden="true"
    >
      {showMonogram && <span className="app-icon__mono">{initialsFor(app.displayName)}</span>}
      {hasSource && (
        <>
          {!loaded && <span className="app-icon__skeleton" />}
          <img
            className={`app-icon__img ${loaded ? "is-loaded" : ""}`}
            src={src}
            alt=""
            width={size}
            height={size}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            draggable={false}
            referrerPolicy="no-referrer"
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
          />
        </>
      )}
    </span>
  );
}
