import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDonationCat, type DonationCatController, type DonationCatOptions } from "./donationCat";

function makeHost(): HTMLDivElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  return host;
}

function options(host: HTMLElement, overrides: Partial<DonationCatOptions> = {}): DonationCatOptions {
  return {
    host,
    getLang: () => "es",
    openExternal: vi.fn(),
    isHidden: () => false,
    isWindowVisible: () => true,
    isModalOpen: () => false,
    ...overrides,
  };
}

let controller: DonationCatController | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = "";
});

afterEach(() => {
  controller?.destroy();
  controller = null;
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("gatito de donación", () => {
  it("playNow monta el gato y la cajita, y el popover abre Ko-fi y PayPal", () => {
    const host = makeHost();
    const openExternal = vi.fn();
    controller = createDonationCat(options(host, { openExternal }));

    expect(controller.playNow()).toBe(true);
    expect(controller.active).toBe(true);
    expect(host.querySelector(".ad-cat-layer")).not.toBeNull();
    expect(host.querySelector(".ad-cat-layer svg")).not.toBeNull();

    const box = host.querySelector<HTMLButtonElement>(".ad-cat-box");
    expect(box).not.toBeNull();
    box!.click();

    const links = Array.from(host.querySelectorAll<HTMLAnchorElement>(".ad-donate-link"));
    expect(links).toHaveLength(2);
    expect(links[0].href).toBe("https://ko-fi.com/hovilden");
    expect(links[1].href).toBe("https://www.paypal.com/paypalme/hovilden");
    expect(host.querySelector(".ad-donate-popover")?.textContent).toContain("Apoyar a SuitHov");

    links[0].dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(openExternal).toHaveBeenCalledWith("https://ko-fi.com/hovilden");

    vi.advanceTimersByTime(200);
    expect(host.querySelector(".ad-donate-popover")).toBeNull();
  });

  it("respeta el ajuste desactivado y los modales abiertos", () => {
    const host = makeHost();
    let hidden = true;
    let modal = false;
    controller = createDonationCat(
      options(host, { isHidden: () => hidden, isModalOpen: () => modal }),
    );
    expect(controller.playNow()).toBe(false);

    // Todavía oculto: no aparece tras la espera inicial.
    vi.advanceTimersByTime(60000);
    expect(host.querySelector(".ad-cat-layer")).toBeNull();

    // Se activa: se programa la primera visita entre 30 y 50 s.
    hidden = false;
    controller.refresh();
    let appeared = false;
    for (let i = 0; i < 60 && !appeared; i++) {
      vi.advanceTimersByTime(1000);
      appeared = Boolean(host.querySelector(".ad-cat-layer"));
    }
    expect(appeared).toBe(true);

    // Con un modal abierto no se monta nada: se reprograma una y otra vez.
    host.innerHTML = "";
    controller.destroy();
    modal = true;
    controller = createDonationCat(options(host, { isModalOpen: () => modal }));
    for (let i = 0; i < 100; i++) {
      vi.advanceTimersByTime(1000);
      expect(host.querySelector(".ad-cat-layer")).toBeNull();
    }

    modal = false;
    let appearedAfterModal = false;
    for (let i = 0; i < 100 && !appearedAfterModal; i++) {
      vi.advanceTimersByTime(1000);
      appearedAfterModal = Boolean(host.querySelector(".ad-cat-layer"));
    }
    expect(appearedAfterModal).toBe(true);
  });

  it("al desactivarse mientras hay visita la corta y limpia el DOM", () => {
    const host = makeHost();
    let hidden = false;
    controller = createDonationCat(options(host, { isHidden: () => hidden }));
    controller.playNow();
    expect(host.querySelector(".ad-cat-layer")).not.toBeNull();

    hidden = true;
    controller.refresh();
    expect(host.querySelector(".ad-cat-layer")).toBeNull();
    expect(controller.active).toBe(false);
    expect(controller.playNow()).toBe(false);
  });

  it("localiza los textos en inglés y chino", () => {
    const host = makeHost();
    let lang = "en";
    controller = createDonationCat(options(host, { getLang: () => lang }));
    controller.playNow();
    host.querySelector<HTMLButtonElement>(".ad-cat-box")!.click();
    expect(host.querySelector(".ad-donate-popover")?.textContent).toContain("Support SuitHov");
    expect(host.querySelector(".ad-donate-popover")?.textContent).toContain("Buy me a coffee");
    controller.destroy();

    host.innerHTML = "";
    lang = "zh";
    controller = createDonationCat(options(host, { getLang: () => lang }));
    controller.playNow();
    host.querySelector<HTMLButtonElement>(".ad-cat-box")!.click();
    expect(host.querySelector(".ad-donate-popover")?.textContent).toContain("支持 SuitHov");
    expect(host.querySelector(".ad-donate-popover")?.textContent).toContain("请我喝咖啡");
  });
});
