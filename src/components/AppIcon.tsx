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
 * Icono de app con monograma de respaldo siempre presente detrás de la imagen.
 * Mientras el icono remoto carga (o si falla) se ve el monograma, nunca un hueco.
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

  const [from, to, fg] = monogramPalette(app.id);
  const radius = Math.round(size * 0.26);
  const style = { width: size, height: size, borderRadius: radius };

  return (
    <span
      className={`app-icon app-icon--glyph ${className}`}
      style={{
        ...style,
        background: `radial-gradient(120% 120% at 20% 10%, ${to} 0%, ${from} 58%, #100e15 130%)`,
        color: fg,
        fontSize: Math.max(11, Math.round(size * 0.32)),
      }}
      aria-hidden="true"
    >
      <span className="app-icon__mono">{initialsFor(app.displayName)}</span>
      {src && !failed && (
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
      )}
    </span>
  );
}
