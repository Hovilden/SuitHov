import type { ColorProfile, Settings } from "./types";

/**
 * Apariencia de SuitHov: tema, perfil de color, acento, brillo de superficies
 * y fondo con imagen. Mismo enfoque que Crimson.Hov: el tema/perfil se resuelve
 * en CSS con html[data-theme][data-profile] y aquí solo se aplican el acento,
 * el brillo y los números del fondo como variables CSS del documento.
 */

export const DEFAULT_ACCENT = "#e03a44";
export const DEFAULT_PROFILE: ColorProfile = "original";

export const MIN_BRIGHTNESS = 60;
export const MAX_BRIGHTNESS = 140;
export const DEFAULT_BRIGHTNESS = 100;

export const MIN_BG_IMAGE_BRIGHTNESS = 20;
export const MAX_BG_IMAGE_BRIGHTNESS = 150;
export const DEFAULT_BG_IMAGE_BRIGHTNESS = 100;

export const MIN_BG_CARD_TRANSPARENCY = 0;
export const MAX_BG_CARD_TRANSPARENCY = 85;
export const DEFAULT_BG_CARD_TRANSPARENCY = 12;

export const MIN_BG_CARD_BLUR = 0;
export const MAX_BG_CARD_BLUR = 24;
export const DEFAULT_BG_CARD_BLUR = 8;

/** Límite del archivo de fondo (coincide con el backend). */
export const MAX_BG_IMAGE_BYTES = 10 * 1024 * 1024;
export const BG_IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif,image/bmp";

export const ACCENT_PRESETS: { key: string; labelKey: string; value: string }[] = [
  { key: "crimson", labelKey: "settings.accent.crimson", value: "#e03a44" },
  { key: "amber", labelKey: "settings.accent.amber", value: "#f5b301" },
  { key: "violet", labelKey: "settings.accent.violet", value: "#9146ff" },
  { key: "wine", labelKey: "settings.accent.wine", value: "#840000" },
  { key: "emerald", labelKey: "settings.accent.emerald", value: "#43b581" },
  { key: "creeper", labelKey: "settings.accent.creeper", value: "#4f9a2f" },
  { key: "pink", labelKey: "settings.accent.pink", value: "#ff4f9d" },
  { key: "blue", labelKey: "settings.accent.blue", value: "#3b82f6" },
  { key: "sienna", labelKey: "settings.accent.sienna", value: "#a0522d" },
];

export const PROFILE_PRESETS: { value: ColorProfile; hintKey: string }[] = [
  { value: "original", hintKey: "settings.profile.original" },
  { value: "midnight", hintKey: "settings.profile.midnight" },
  { value: "amethyst", hintKey: "settings.profile.amethyst" },
  { value: "rosewood", hintKey: "settings.profile.rosewood" },
  { value: "ember", hintKey: "settings.profile.ember" },
  { value: "forest", hintKey: "settings.profile.forest" },
  { value: "abyss", hintKey: "settings.profile.abyss" },
  { value: "amber", hintKey: "settings.profile.amber" },
  { value: "creeper", hintKey: "settings.profile.creeper" },
];

/** Tres escalones del tinte de cada perfil para los puntos del selector. */
export const PROFILE_TONES: Record<ColorProfile, { dark: [string, string, string]; light: [string, string, string] }> = {
  original: { dark: ["#9a9aa1", "#6b6b72", "#3a3a40"], light: ["#5b5b64", "#71717a", "#d3d3da"] },
  midnight: { dark: ["#86868f", "#535359", "#242428"], light: ["#5a5e65", "#6e737d", "#d4d6d9"] },
  amethyst: { dark: ["#9f86b5", "#705489", "#3e2e4c"], light: ["#61506f", "#776388", "#d7d0dd"] },
  rosewood: { dark: ["#b58699", "#895469", "#4c2e3a"], light: ["#704f5c", "#896272", "#ddd0d5"] },
  ember: { dark: ["#b99682", "#8d6650", "#4e382c"], light: ["#735a4c", "#8d6f5e", "#dfd4ce"] },
  forest: { dark: ["#8ab19a", "#58856b", "#31493b"], light: ["#516e5d", "#648773", "#d0ddd5"] },
  abyss: { dark: ["#849cb7", "#526d8b", "#2d3c4d"], light: ["#4e5e71", "#60748b", "#cfd6de"] },
  amber: { dark: ["#b9aa82", "#8d7d50", "#4e452c"], light: ["#73684c", "#8d805e", "#dfdace"] },
  creeper: { dark: ["#96c47c", "#618c4a", "#34502a"], light: ["#4e703c", "#678c53", "#cddcc3"] },
};

/** Valores de apariencia por defecto (para «Restablecer ajustes»). */
export const APPEARANCE_DEFAULTS: Pick<
  Settings,
  | "colorProfile"
  | "accent"
  | "uiBrightness"
  | "roundedFrame"
  | "bgImageEnabled"
  | "bgImageBrightness"
  | "bgCardTransparency"
  | "bgCardBlur"
  | "showCat"
> = {
  colorProfile: DEFAULT_PROFILE,
  accent: DEFAULT_ACCENT,
  uiBrightness: DEFAULT_BRIGHTNESS,
  roundedFrame: true,
  bgImageEnabled: false,
  bgImageBrightness: DEFAULT_BG_IMAGE_BRIGHTNESS,
  bgCardTransparency: DEFAULT_BG_CARD_TRANSPARENCY,
  bgCardBlur: DEFAULT_BG_CARD_BLUR,
  showCat: true,
};

// ---------------------------------------------------------------------------
// Utilidades de color
// ---------------------------------------------------------------------------

export function normalizeHex(value: string | null | undefined): string | null {
  if (!value) return null;
  const raw = value.trim().replace(/^#/, "");
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((c) => c + c)
          .join("")
      : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return `#${full.toLowerCase()}`;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = (normalizeHex(hex) ?? DEFAULT_ACCENT).slice(1);
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (c: number) => Math.max(0, Math.min(255, Math.round(c)));
  return `#${((clamp(r) << 16) | (clamp(g) << 8) | clamp(b)).toString(16).padStart(6, "0")}`;
}

export function lighten(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  const mix = (c: number) => c + (255 - c) * amount;
  return rgbToHex(mix(r), mix(g), mix(b));
}

export function darken(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  return rgbToHex(r * (1 - amount), g * (1 - amount), b * (1 - amount));
}

/** Luminancia relativa WCAG: decide si el texto sobre el acento va claro u oscuro. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const [r255, g255, b255] = hexToRgb(hex);
  const r = r255 / 255;
  const g = g255 / 255;
  const b = b255 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let h = 0;
  if (delta !== 0) {
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const l = (max + min) / 2;
  const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));
  return { h, s, l };
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const lig = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

/** Mezcla un color con blanco (brillo > 100) o negro (brillo < 100), con el
 * mismo límite del 18 % que Crimson para no lavar textos ni bordes. */
function adjustSurfaceBrightness(hex: string, brightness: number): string {
  if (brightness === 100) return hex;
  const amount = Math.min(0.18, (Math.abs(brightness - 100) / 100) * 0.45);
  const target = brightness > 100 ? 255 : 0;
  const [r, g, b] = hexToRgb(hex);
  const mix = (c: number) => c + (target - c) * amount;
  return rgbToHex(mix(r), mix(g), mix(b));
}

/** Superficies del tema que afecta el control de brillo (hex en CSS). */
const BRIGHTNESS_SURFACE_VARS = ["--g900", "--g850", "--g800", "--g700", "--bg"] as const;

function applySurfaceBrightness(root: HTMLElement, brightness: number) {
  for (const prop of BRIGHTNESS_SURFACE_VARS) root.style.removeProperty(prop);
  if (brightness === DEFAULT_BRIGHTNESS) return;
  const computed = getComputedStyle(root);
  const bases = BRIGHTNESS_SURFACE_VARS.map((prop) => ({
    prop,
    value: computed.getPropertyValue(prop).trim(),
  }));
  for (const { prop, value } of bases) {
    if (!normalizeHex(value)) continue;
    root.style.setProperty(prop, adjustSurfaceBrightness(value, brightness));
  }
}

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export interface ResolvedAppearance {
  /** Tema finalmente pintado ("dark" | "light"). */
  resolvedTheme: "dark" | "light";
  profile: ColorProfile;
  accent: string;
  brightness: number;
  bgImageBrightness: number;
  bgCardTransparency: number;
  bgCardBlur: number;
  frame: boolean;
  bgImage: boolean;
}

/** Aplica la apariencia al documento. Todo se resuelve con variables CSS y
 * atributos data-* en <html>; no toca componentes ni provoca re-renders. */
export function applyAppearance(
  settings: Settings,
  resolvedTheme: "dark" | "light",
  bgImageAvailable: boolean,
): ResolvedAppearance {
  const root = document.documentElement;
  const profile = (PROFILE_PRESETS.some((p) => p.value === settings.colorProfile)
    ? settings.colorProfile
    : DEFAULT_PROFILE) as ColorProfile;
  const accent = normalizeHex(settings.accent) ?? DEFAULT_ACCENT;
  const strong = lighten(accent, 0.2);
  const deep = darken(accent, 0.34);
  const [r, g, b] = hexToRgb(accent);
  // Texto legible sobre el relleno de acento (mismo umbral que Crimson) y un
  // tono de hover que siempre aumenta el contraste en lugar de reducirlo.
  const useDarkText = relativeLuminance(accent) > 0.2;
  const accentContrast = useDarkText ? "#141418" : "#ffffff";
  const accentHover = useDarkText ? lighten(accent, 0.12) : darken(accent, 0.1);

  root.dataset.theme = resolvedTheme;
  root.dataset.profile = profile;
  root.dataset.frame = settings.roundedFrame === false ? "off" : "on";
  root.dataset.motion = settings.reducedMotion ? "reduced" : "full";
  root.dataset.bgImage = settings.bgImageEnabled && bgImageAvailable ? "on" : "off";
  root.lang = settings.locale || "es";

  root.style.setProperty("--accent", accent);
  root.style.setProperty("--accent-strong", strong);
  root.style.setProperty("--accent-deep", deep);
  root.style.setProperty("--accent-rgb", `${r}, ${g}, ${b}`);
  root.style.setProperty("--accent-soft", `rgba(${r}, ${g}, ${b}, 0.14)`);
  root.style.setProperty("--accent-softer", `rgba(${r}, ${g}, ${b}, 0.07)`);
  root.style.setProperty("--accent-contrast", accentContrast);
  root.style.setProperty("--accent-hover", accentHover);

  const brightness = clampInt(settings.uiBrightness, MIN_BRIGHTNESS, MAX_BRIGHTNESS, DEFAULT_BRIGHTNESS);
  applySurfaceBrightness(root, brightness);

  const bgBrightness = clampInt(
    settings.bgImageBrightness,
    MIN_BG_IMAGE_BRIGHTNESS,
    MAX_BG_IMAGE_BRIGHTNESS,
    DEFAULT_BG_IMAGE_BRIGHTNESS,
  );
  const cardTransparency = clampInt(
    settings.bgCardTransparency,
    MIN_BG_CARD_TRANSPARENCY,
    MAX_BG_CARD_TRANSPARENCY,
    DEFAULT_BG_CARD_TRANSPARENCY,
  );
  const cardBlur = clampInt(settings.bgCardBlur, MIN_BG_CARD_BLUR, MAX_BG_CARD_BLUR, DEFAULT_BG_CARD_BLUR);
  root.style.setProperty("--bg-image-brightness", String(bgBrightness / 100));
  root.style.setProperty("--bg-card-opacity", String((100 - cardTransparency) / 100));
  root.style.setProperty("--bg-card-blur", `${cardBlur}px`);

  return {
    resolvedTheme,
    profile,
    accent,
    brightness,
    bgImageBrightness: bgBrightness,
    bgCardTransparency: cardTransparency,
    bgCardBlur: cardBlur,
    frame: settings.roundedFrame !== false,
    bgImage: settings.bgImageEnabled && bgImageAvailable,
  };
}
