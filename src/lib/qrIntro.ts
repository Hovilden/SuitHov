/**
 * Utilidades de la animación del propio código QR.
 *
 * Rust devuelve, junto al SVG del QR, la matriz real de módulos (filas de
 * '1' oscuro / '0' claro). La animación se dibuja dentro de la caja del QR y
 * termina fundiéndose con el SVG real que queda debajo; no cubre el modal ni
 * el resto de la ventana.
 */

export const QR_ANIMATION_MS = 1500;
export const QR_QUIET_ZONE = 4;

/** ¿El usuario pidió reducir el movimiento (ajuste propio o del sistema)? */
export function isReducedMotion(): boolean {
  if (typeof document !== "undefined" && document.documentElement.dataset.motion === "reduced") {
    return true;
  }
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false;
  } catch {
    return false;
  }
}

/**
 * Convierte las filas de módulos que envía el backend en una matriz booleana
 * (`true` = módulo oscuro). Devuelve `null` si la matriz no es cuadrada o
 * contiene caracteres distintos de '0'/'1'.
 */
export function parseQrModules(rows: string[], expectedCount?: number): boolean[][] | null {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const n = rows.length;
  if (expectedCount !== undefined && expectedCount !== n) return null;
  const matrix: boolean[][] = [];
  for (const row of rows) {
    if (typeof row !== "string" || row.length !== n) return null;
    const parsed: boolean[] = [];
    for (const ch of row) {
      if (ch === "1") parsed.push(true);
      else if (ch === "0") parsed.push(false);
      else return null;
    }
    matrix.push(parsed);
  }
  return matrix;
}
