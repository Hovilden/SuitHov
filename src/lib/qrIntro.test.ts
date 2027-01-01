import { afterEach, describe, expect, it } from "vitest";
import { isReducedMotion, parseQrModules, QR_ANIMATION_MS, QR_QUIET_ZONE } from "./qrIntro";

afterEach(() => {
  document.documentElement.removeAttribute("data-motion");
});

describe("módulos reales del QR para la animación", () => {
  it("convierte filas '1'/'0' en una matriz booleana cuadrada", () => {
    const matrix = parseQrModules(["101", "010", "111"], 3);
    expect(matrix).toEqual([
      [true, false, true],
      [false, true, false],
      [true, true, true],
    ]);
  });

  it("rechaza matrices no cuadradas, vacías o con caracteres raros", () => {
    expect(parseQrModules([], 0)).toBeNull();
    expect(parseQrModules(["101", "01"])).toBeNull();
    expect(parseQrModules(["10a", "010"])).toBeNull();
    expect(parseQrModules(["101", "010"])).toBeNull();
    // El número de módulos debe coincidir con el esperado (si se indica).
    expect(parseQrModules(["101", "010", "111"], 25)).toBeNull();
  });

  it("expone constantes coherentes de duración y zona de silencio", () => {
    expect(QR_ANIMATION_MS).toBeGreaterThan(1000);
    expect(QR_QUIET_ZONE).toBe(4);
  });

  it("respeta el ajuste de movimiento reducido", () => {
    document.documentElement.dataset.motion = "reduced";
    expect(isReducedMotion()).toBe(true);
    document.documentElement.dataset.motion = "full";
    expect(isReducedMotion()).toBe(false);
  });
});
