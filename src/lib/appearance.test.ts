import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ACCENT_PRESETS,
  applyAppearance,
  DEFAULT_ACCENT,
  hexToHsl,
  hslToHex,
  normalizeHex,
  PROFILE_PRESETS,
  relativeLuminance,
} from "./appearance";
import type { Settings } from "./types";

const baseSettings: Settings = {
  startWithWindows: false,
  startMinimized: false,
  closeToTray: true,
  notifyUpdates: true,
  notifyNewProjects: true,
  autoCheck: true,
  checkIntervalHours: 6,
  theme: "dark",
  colorProfile: "original",
  accent: DEFAULT_ACCENT,
  uiBrightness: 100,
  roundedFrame: true,
  bgImage: "",
  bgImageEnabled: false,
  bgImageBrightness: 100,
  bgCardTransparency: 12,
  bgCardBlur: 8,
  showCat: true,
  reducedMotion: false,
  sidebarCollapsed: false,
  locale: "es",
  readmeLang: "original",
  firstRunDone: false,
};

beforeEach(() => {
  const root = document.documentElement;
  root.removeAttribute("data-theme");
  root.removeAttribute("data-profile");
  root.removeAttribute("data-frame");
  root.removeAttribute("data-bg-image");
  root.removeAttribute("data-motion");
  root.removeAttribute("style");
  root.lang = "es";
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Simula los tokens hex que en producción resuelve base.css. */
function mockThemeSurfaces() {
  const values: Record<string, string> = {
    "--g900": "#17171b",
    "--g850": "#1f1f24",
    "--g800": "#29292e",
    "--g700": "#3a3a40",
    "--bg": "#16161a",
  };
  return vi.spyOn(window, "getComputedStyle").mockReturnValue({
    getPropertyValue: (prop: string) => values[prop] ?? "",
  } as CSSStyleDeclaration);
}

describe("utilidades de color", () => {
  it("normaliza hexadecimales cortos y rechaza valores inválidos", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex("e03a44")).toBe("#e03a44");
    expect(normalizeHex("#12345")).toBeNull();
    expect(normalizeHex("rojo")).toBeNull();
    expect(normalizeHex("")).toBeNull();
  });

  it("convierte entre hex y HSL sin perder el color", () => {
    for (const preset of ACCENT_PRESETS) {
      const hsl = hexToHsl(preset.value);
      const back = hslToHex(hsl.h, hsl.s, hsl.l);
      expect(back).toBe(preset.value.toLowerCase());
    }
  });

  it("calcula la luminancia para decidir el contraste del acento", () => {
    expect(relativeLuminance("#f5b301")).toBeGreaterThan(0.42);
    expect(relativeLuminance("#840000")).toBeLessThan(0.42);
    expect(relativeLuminance("#3b82f6")).toBeLessThan(0.42);
  });

  it("los perfiles y acentos predefinidos son válidos", () => {
    expect(PROFILE_PRESETS.map((p) => p.value)).toEqual([
      "original",
      "midnight",
      "amethyst",
      "rosewood",
      "ember",
      "forest",
      "abyss",
      "amber",
      "creeper",
    ]);
    for (const preset of ACCENT_PRESETS) expect(normalizeHex(preset.value)).toBe(preset.value);
  });
});

describe("applyAppearance", () => {
  it("aplica tema, perfil, acento, marco y variables del fondo al documento", () => {
    const result = applyAppearance(
      {
        ...baseSettings,
        colorProfile: "amethyst",
        accent: "#3b82f6",
        roundedFrame: false,
        bgImageEnabled: true,
        bgImageBrightness: 120,
        bgCardTransparency: 30,
        bgCardBlur: 12,
      },
      "dark",
      true,
    );
    const root = document.documentElement;
    expect(root.dataset.theme).toBe("dark");
    expect(root.dataset.profile).toBe("amethyst");
    expect(root.dataset.frame).toBe("off");
    expect(root.dataset.bgImage).toBe("on");
    expect(root.dataset.motion).toBe("full");
    expect(root.style.getPropertyValue("--accent")).toBe("#3b82f6");
    expect(root.style.getPropertyValue("--accent-rgb")).toBe("59, 130, 246");
    // El azul es lo bastante claro para llevar texto oscuro encima.
    expect(root.style.getPropertyValue("--accent-contrast")).toBe("#141418");
    expect(root.style.getPropertyValue("--bg-image-brightness")).toBe("1.2");
    expect(root.style.getPropertyValue("--bg-card-opacity")).toBe("0.7");
    expect(root.style.getPropertyValue("--bg-card-blur")).toBe("12px");
    expect(result.bgImage).toBe(true);
    expect(result.frame).toBe(false);
  });

  it("un acento claro usa texto oscuro y un perfil desconocido cae a original", () => {
    applyAppearance(
      { ...baseSettings, accent: "#f5b301", colorProfile: "inexistente", theme: "light", reducedMotion: true },
      "light",
      false,
    );
    const root = document.documentElement;
    expect(root.dataset.theme).toBe("light");
    expect(root.dataset.profile).toBe("original");
    expect(root.dataset.motion).toBe("reduced");
    expect(root.style.getPropertyValue("--accent-contrast")).toBe("#141418");
    // El hover de un acento claro lo aclara aún más (nunca resta contraste).
    expect(relativeLuminance(root.style.getPropertyValue("--accent-hover"))).toBeGreaterThan(relativeLuminance("#f5b301"));
  });

  it("el carmesí de SuitHov mantiene texto blanco y un hover más oscuro", () => {
    applyAppearance({ ...baseSettings, accent: "#e03a44" }, "dark", false);
    const root = document.documentElement;
    expect(root.style.getPropertyValue("--accent-contrast")).toBe("#ffffff");
    expect(relativeLuminance(root.style.getPropertyValue("--accent-hover"))).toBeLessThan(relativeLuminance("#e03a44"));
    expect(relativeLuminance("#e03a44")).toBeLessThanOrEqual(0.2);
  });

  it("no activa el fondo si no hay imagen disponible o está desactivado", () => {
    applyAppearance({ ...baseSettings, bgImageEnabled: true }, "dark", false);
    expect(document.documentElement.dataset.bgImage).toBe("off");
    applyAppearance({ ...baseSettings, bgImageEnabled: false }, "dark", true);
    expect(document.documentElement.dataset.bgImage).toBe("off");
  });

  it("el brillo de superficies se aplica y se limpia al volver a 100", () => {
    const root = document.documentElement;
    const spy = mockThemeSurfaces();
    applyAppearance({ ...baseSettings, uiBrightness: 140 }, "dark", false);
    const lighter = root.style.getPropertyValue("--g800");
    expect(lighter).not.toBe("");
    expect(lighter).not.toBe("#29292e");
    // Aclarar acerca cada canal hacia blanco.
    expect(parseInt(lighter.slice(1, 3), 16)).toBeGreaterThan(0x29);

    applyAppearance({ ...baseSettings, uiBrightness: 60 }, "dark", false);
    const darker = root.style.getPropertyValue("--g800");
    expect(parseInt(darker.slice(1, 3), 16)).toBeLessThan(0x29);

    applyAppearance({ ...baseSettings, uiBrightness: 100 }, "dark", false);
    expect(root.style.getPropertyValue("--g800")).toBe("");
    spy.mockRestore();
  });
});
