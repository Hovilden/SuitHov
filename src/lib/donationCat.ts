import {
  CAT_KEYS,
  CAT_LAYERS,
  CAT_PIVOTS,
  CAT_SVG,
  type CatKey,
} from "../components/donationCatData";

/**
 * Gatito animado de donación (Ko-fi / PayPal), el mismo de Crimson.Hov y
 * AccessH adaptado a SuitHov: aparece cada tanto en una esquina al azar,
 * saluda con un globo, se vuelve translúcido al pasar el cursor, tiene una
 * cajita con el menú de donación y se pausa si la ventana está oculta o hay
 * un modal abierto. Sin React: manipula su propio DOM dentro de `host`.
 */

type Side = "left" | "right";
type Lang = "es" | "en" | "zh";
interface CatValues {
  x: number;
  y: number;
  r: number;
  sx: number;
  sy: number;
  o: number;
}
type PropName = keyof CatValues;

export interface DonationCatOptions {
  host: HTMLElement;
  getLang: () => string;
  openExternal: (url: string) => void;
  isHidden: () => boolean;
  isWindowVisible: () => boolean;
  isModalOpen: () => boolean;
}

export interface DonationCatController {
  refresh: () => void;
  playNow: () => boolean;
  destroy: () => void;
  readonly active: boolean;
}

const CAT_DURATION = 9.2;
const DURATION_MS = Math.round(CAT_DURATION * 1000) + 150;
const LEAVE_MS = 520;
const MENU_LEAVE_MS = 170;
// Primera visita entre 30-50 s; luego cada 4-8 minutos.
const FIRST_MIN_MS = 30000;
const FIRST_MAX_MS = 50000;
const NEXT_MIN_MS = 4 * 60 * 1000;
const NEXT_MAX_MS = 8 * 60 * 1000;
const RETRY_MODAL_MIN_MS = 45000;
const RETRY_MODAL_MAX_MS = 80000;

const GREETINGS: Record<Lang, string[]> = {
  es: [
    "¡Hola! ¿Un café? 💜",
    "Apoya a SuitHov 💜",
    "¿Me invitas un café?",
    "Ko-fi te espera 💜",
    "PayPal también 💜",
    "Donar ayuda mucho 💜",
    "Gracias por tu apoyo",
    "Tu donación motiva ✨",
    "¡Invítame un café! ☕",
  ],
  en: [
    "Hi! Coffee? 💜",
    "Support SuitHov 💜",
    "Buy me a coffee?",
    "Ko-fi is waiting 💜",
    "PayPal works too 💜",
    "Donations help 💜",
    "Thanks for the help 💜",
    "You keep me going ✨",
    "Treat me to coffee ☕",
  ],
  zh: [
    "你好！来杯咖啡吗？💜",
    "支持 SuitHov 💜",
    "请我喝杯咖啡？",
    "Ko-fi 等你来 💜",
    "PayPal 也可以 💜",
    "捐赠帮助很大 💜",
    "感谢你的支持",
    "你的捐赠给我动力 ✨",
    "请我喝杯咖啡吧！☕",
  ],
};

const STRINGS: Record<Lang, Record<string, string>> = {
  es: {
    support: "Apoyar a SuitHov",
    intro: "Si te gusta SuitHov, puedes apoyar el proyecto aquí:",
    close: "Cerrar",
    kofiTitle: "Apoyar en Ko-fi",
    kofiSub: "Invítame un café",
    paypalTitle: "Donar con PayPal",
    paypalSub: "Enviar una donación",
  },
  en: {
    support: "Support SuitHov",
    intro: "If you like SuitHov, you can support the project here:",
    close: "Close",
    kofiTitle: "Support on Ko-fi",
    kofiSub: "Buy me a coffee",
    paypalTitle: "Donate with PayPal",
    paypalSub: "Send a donation",
  },
  zh: {
    support: "支持 SuitHov",
    intro: "如果你喜欢 SuitHov，可以在这里支持项目：",
    close: "关闭",
    kofiTitle: "在 Ko-fi 上支持",
    kofiSub: "请我喝咖啡",
    paypalTitle: "通过 PayPal 捐赠",
    paypalSub: "发送捐赠",
  },
};

const DONATION_LINKS = [
  { id: "kofi", label: "Ko-fi", url: "https://ko-fi.com/hovilden", titleKey: "kofiTitle", subtitleKey: "kofiSub" },
  {
    id: "paypal",
    label: "PayPal",
    url: "https://www.paypal.com/paypalme/hovilden",
    titleKey: "paypalTitle",
    subtitleKey: "paypalSub",
  },
];

const EASE: Record<string, (u: number) => number> = {
  suave: (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2),
  entrada: (u) => u * u * u,
  salida: (u) => 1 - Math.pow(1 - u, 3),
  rebote: (u) => 1 + 2.70158 * Math.pow(u - 1, 3) + 1.70158 * Math.pow(u - 1, 2),
  escalon: () => 0,
};

const PROPS: [PropName, number][] = [
  ["x", 0],
  ["y", 0],
  ["r", 0],
  ["sx", 1],
  ["sy", 1],
  ["o", 1],
];

// Capas cuyo movimiento se intercambia con su par al espejar (la pata que
// saluda, la oreja, los bigotes): las piezas se dibujan igual, solo se
// invierte el movimiento para el lado izquierdo.
const MIRROR_PAIR: Record<string, string> = {
  pawL: "pawR",
  pawR: "pawL",
  earL: "earR",
  earR: "earL",
  whL: "whR",
  whR: "whL",
};

const MIRRORED_KEYS: Record<string, CatKey[]> = (() => {
  const out: Record<string, CatKey[]> = {};
  for (const id of Object.keys(CAT_KEYS)) {
    const source: CatKey[] = CAT_KEYS[MIRROR_PAIR[id] || id] || CAT_KEYS[id] || [];
    out[id] = source.map((key) => {
      const v: Record<string, number> = { ...key.v };
      if ("x" in v) v.x = -v.x;
      if ("r" in v) v.r = -v.r;
      return { ...key, v };
    });
  }
  return out;
})();

function valueAt(keys: CatKey[], prop: PropName, t: number, fallback: number): number {
  let a: CatKey | null = null;
  let b: CatKey | null = null;
  for (const key of keys) {
    if (!(prop in key.v)) continue;
    if (key.t <= t) a = key;
    else {
      b = key;
      break;
    }
  }
  if (!a) return b && b.v[prop] != null ? b.v[prop] : fallback;
  if (!b) return a.v[prop] != null ? a.v[prop] : fallback;
  const aa = a.v[prop] != null ? a.v[prop] : fallback;
  const bb = b.v[prop] != null ? b.v[prop] : fallback;
  const ease = EASE[a.e || "suave"] || EASE.suave;
  const span = b.t - a.t;
  const u = span > 0 ? (t - a.t) / span : 1;
  return aa + (bb - aa) * ease(Math.min(1, Math.max(0, u)));
}

function valuesOf(layer: (typeof CAT_LAYERS)[number], keys: Record<string, CatKey[]>, t: number): CatValues {
  const list = keys[layer.id] || [];
  const out = {} as CatValues;
  for (const [prop, def] of PROPS) {
    const fallback = layer.def && layer.def[prop] != null ? layer.def[prop] : def;
    out[prop] = valueAt(list, prop, t, fallback);
  }
  return out;
}

const BUBBLE_FONT = 15;
const BUBBLE_MIN_FONT = 10.5;
const BUBBLE_PAD_X = 13;
const BUBBLE_MAX_W = 134;

function esc(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const GIFT_SVG =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5"/></svg>';
const CLOSE_SVG =
  '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>';

const randomBetween = (min: number, max: number) => min + Math.random() * (max - min);

export function createDonationCat(opts: DonationCatOptions): DonationCatController {
  const host = opts.host;

  let layerEl: HTMLDivElement | null = null;
  let popEl: HTMLDivElement | null = null;
  let visualCleanup: (() => void) | null = null;
  let visit: { key: number; side: Side; textIndex: number } | null = null;
  let catFinished = false;
  let leaving = false;
  let menuOpen = false;
  let menuClosing = false;
  let hovered = false;
  let sequence = 0;
  let lastGreeting = -1;
  let startTimer: number | null = null;
  let endTimer: number | null = null;
  let leaveTimer: number | null = null;
  let menuLeaveTimer: number | null = null;
  let hiddenState = true;
  let visibleState = true;
  let destroyed = false;

  const lang = (): Lang => {
    try {
      const value = opts.getLang();
      return value === "en" || value === "zh" ? value : "es";
    } catch {
      return "es";
    }
  };
  const strings = () => STRINGS[lang()] || STRINGS.es;
  const supportLabel = () => strings().support;
  const menuIntro = () => strings().intro;
  const closeLabel = () => strings().close;

  // ------------------------------------------------------------------
  // Animación del SVG (una visita)
  // ------------------------------------------------------------------
  function mountCatVisual(hostEl: Element | null, side: Side, greeting: string): (() => void) | null {
    const svg = hostEl && hostEl.querySelector("svg");
    if (!svg) return null;
    svg.setAttribute("viewBox", side === "right" ? "185 140 335 180" : "0 140 335 180");
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    const catRoot = svg.querySelector("#cat-root");
    if (catRoot) catRoot.setAttribute("transform", side === "left" ? "translate(-150 35)" : "translate(240 35)");

    const bt = svg.querySelector<SVGTextElement>("#btext");
    const br = svg.querySelector<SVGRectElement>("#brect");
    const tip = svg.querySelector("#bubble > path");
    if (bt) bt.textContent = greeting;
    if (bt && br) {
      bt.setAttribute("font-size", String(BUBBLE_FONT));
      let textWidth = 0;
      try {
        textWidth = bt.getComputedTextLength();
      } catch {
        textWidth = 0;
      }
      if (!textWidth) textWidth = Math.max(0, greeting.length * 7.2);
      let fontSize = BUBBLE_FONT;
      const available = BUBBLE_MAX_W - BUBBLE_PAD_X * 2;
      if (textWidth > available) {
        fontSize = Math.max(BUBBLE_MIN_FONT, (BUBBLE_FONT * available) / textWidth);
        bt.setAttribute("font-size", fontSize.toFixed(2));
        try {
          textWidth = bt.getComputedTextLength();
        } catch {
          textWidth = (textWidth * fontSize) / BUBBLE_FONT;
        }
      }
      const w = Math.min(BUBBLE_MAX_W, Math.max(60, textWidth + BUBBLE_PAD_X * 2));
      if (side === "right") {
        br.setAttribute("x", String(326 - w));
        br.setAttribute("width", String(w));
        bt.setAttribute("x", String(326 - w + BUBBLE_PAD_X));
        if (tip) tip.setAttribute("d", "M325 231 L339 240 L325 249 Z");
      } else {
        br.setAttribute("x", "194");
        br.setAttribute("width", String(w));
        bt.setAttribute("x", String(194 + BUBBLE_PAD_X));
        if (tip) tip.setAttribute("d", "M195 231 L181 240 L195 249 Z");
      }
    }

    const keys = side === "left" ? MIRRORED_KEYS : CAT_KEYS;
    const bound = CAT_LAYERS.map((layer) => ({
      layer,
      nodes: Array.from(svg.querySelectorAll(layer.sel)),
      lastTransform: "",
      lastOpacity: -1,
    }));

    const apply = (t: number) => {
      for (const item of bound) {
        const layer = item.layer;
        const v = valuesOf(layer, keys, t);
        const pivot: [number, number] =
          layer.id === "bubble" && side === "left" ? [181, 240] : CAT_PIVOTS[layer.id] || layer.p;
        const transform = `translate(${pivot[0] + v.x} ${pivot[1] + v.y}) rotate(${v.r}) scale(${v.sx} ${v.sy}) translate(${-pivot[0]} ${-pivot[1]})`;
        const opacity = Math.min(1, Math.max(0, v.o));
        if (item.lastTransform !== transform) {
          for (const node of item.nodes) node.setAttribute("transform", transform);
          item.lastTransform = transform;
        }
        if (item.lastOpacity !== opacity) {
          for (const node of item.nodes) node.setAttribute("opacity", String(opacity));
          item.lastOpacity = opacity;
        }
      }
    };

    apply(0);
    let raf = 0;
    let last = 0;
    let t = 0;
    let stopped = false;
    const tick = (now: number) => {
      if (stopped) return;
      if (!last) last = now;
      t += Math.min((now - last) / 1000, 0.1);
      last = now;
      if (t >= CAT_DURATION) {
        apply(CAT_DURATION);
        raf = 0;
        return;
      }
      apply(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      stopped = true;
      if (raf) cancelAnimationFrame(raf);
    };
  }

  // ------------------------------------------------------------------
  // DOM de la visita: capa del gato + cajita + menú de donación
  // ------------------------------------------------------------------
  function updateBoxAria() {
    if (!layerEl) return;
    const box = layerEl.querySelector(".ad-cat-box");
    if (box) box.setAttribute("aria-expanded", menuOpen && !menuClosing ? "true" : "false");
  }

  function removePopover() {
    if (popEl && popEl.parentNode) popEl.parentNode.removeChild(popEl);
    popEl = null;
    updateBoxAria();
  }

  function removeVisitDom() {
    if (visualCleanup) {
      try {
        visualCleanup();
      } catch {
        // sin animación previa
      }
      visualCleanup = null;
    }
    removePopover();
    if (layerEl && layerEl.parentNode) layerEl.parentNode.removeChild(layerEl);
    layerEl = null;
  }

  function buildVisitDom(side: Side, greeting: string) {
    removeVisitDom();
    const layer = document.createElement("div");
    layer.className = "ad-cat-layer ad-cat-" + side;
    layer.innerHTML =
      '<div class="ad-cat-visual" aria-hidden="true">' +
      CAT_SVG +
      "</div>" +
      '<button type="button" class="ad-cat-box" aria-haspopup="dialog" aria-expanded="false" aria-label="' +
      esc(supportLabel()) +
      '">' +
      GIFT_SVG +
      "</button>";
    host.appendChild(layer);
    layerEl = layer;
    const box = layer.querySelector(".ad-cat-box");
    box?.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleMenu();
    });
    visualCleanup = mountCatVisual(layer.querySelector(".ad-cat-visual"), side, greeting);
  }

  function buildPopover() {
    if (popEl || !visit) return;
    const s = strings();
    const pop = document.createElement("div");
    pop.className = "ad-donate-popover ad-donate-" + visit.side;
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", supportLabel());
    pop.innerHTML =
      '<div class="ad-donate-head"><strong>' +
      esc(supportLabel()) +
      "</strong>" +
      '<button type="button" class="ad-donate-close" title="' +
      esc(closeLabel()) +
      '" aria-label="' +
      esc(closeLabel()) +
      '">' +
      CLOSE_SVG +
      "</button></div>" +
      '<p class="ad-donate-intro">' +
      esc(menuIntro()) +
      "</p>" +
      '<div class="ad-donate-links"></div>';
    const linksEl = pop.querySelector(".ad-donate-links");
    for (const link of DONATION_LINKS) {
      const a = document.createElement("a");
      a.className = "ad-donate-link";
      a.href = link.url;
      a.title = s[link.titleKey] || link.label;
      a.innerHTML =
        '<span class="ad-donate-link-label">' +
        esc(link.label) +
        "</span>" +
        '<span class="ad-donate-link-sub">' +
        esc(s[link.subtitleKey] || "") +
        "</span>";
      a.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        try {
          opts.openExternal(link.url);
        } catch {
          // sin backend
        }
        requestCloseMenu();
      });
      linksEl?.appendChild(a);
    }
    pop.querySelector(".ad-donate-close")?.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      requestCloseMenu();
    });
    host.appendChild(pop);
    popEl = pop;
    updateBoxAria();
  }

  function requestCloseMenu() {
    if (!menuOpen || menuClosing) return;
    menuClosing = true;
    if (popEl) popEl.classList.add("is-closing");
    if (menuLeaveTimer) window.clearTimeout(menuLeaveTimer);
    menuLeaveTimer = window.setTimeout(() => {
      menuLeaveTimer = null;
      menuOpen = false;
      menuClosing = false;
      removePopover();
      maybeLeave();
    }, MENU_LEAVE_MS);
  }

  function toggleMenu() {
    if (!visit) return;
    if (menuOpen) {
      requestCloseMenu();
      return;
    }
    if (menuLeaveTimer) window.clearTimeout(menuLeaveTimer);
    menuLeaveTimer = null;
    menuClosing = false;
    menuOpen = true;
    buildPopover();
    updateBoxAria();
  }

  function maybeLeave() {
    if (!visit || !catFinished || menuOpen || menuClosing || leaving) return;
    leaving = true;
    if (layerEl) layerEl.classList.add("is-leaving");
    if (leaveTimer) window.clearTimeout(leaveTimer);
    leaveTimer = window.setTimeout(() => {
      leaveTimer = null;
      finishVisit(true);
    }, LEAVE_MS);
  }

  function finishVisit(scheduleMore: boolean) {
    if (endTimer) window.clearTimeout(endTimer);
    endTimer = null;
    if (leaveTimer) window.clearTimeout(leaveTimer);
    leaveTimer = null;
    if (menuLeaveTimer) window.clearTimeout(menuLeaveTimer);
    menuLeaveTimer = null;
    visit = null;
    catFinished = false;
    leaving = false;
    menuOpen = false;
    menuClosing = false;
    hovered = false;
    removeVisitDom();
    if (scheduleMore && !destroyed && !hiddenState && !opts.isHidden()) scheduleNext();
  }

  function startVisit(side: Side, textIndex: number) {
    // Si había una visita saliendo (o su temporizador pendiente), se limpia
    // antes de montar la nueva para que no la borre un temporizador antiguo.
    if (visit || endTimer || leaveTimer) finishVisit(false);
    if (menuLeaveTimer) {
      window.clearTimeout(menuLeaveTimer);
      menuLeaveTimer = null;
    }
    const list = GREETINGS[lang()] || GREETINGS.es;
    const greeting = list[textIndex] || list[0];
    const key = ++sequence;
    visit = { key, side, textIndex };
    catFinished = false;
    leaving = false;
    menuOpen = false;
    menuClosing = false;
    hovered = false;
    buildVisitDom(side, greeting);
    if (endTimer) window.clearTimeout(endTimer);
    endTimer = window.setTimeout(() => {
      endTimer = null;
      if (!visit || visit.key !== key) return;
      catFinished = true;
      maybeLeave();
    }, DURATION_MS);
  }

  function scheduleNext() {
    schedule(randomBetween(NEXT_MIN_MS, NEXT_MAX_MS));
  }

  function schedule(delay: number) {
    if (destroyed) return;
    if (startTimer) window.clearTimeout(startTimer);
    startTimer = window.setTimeout(() => {
      startTimer = null;
      if (destroyed || hiddenState || opts.isHidden()) return;
      // Cada visita programada cuenta aunque la ventana esté oculta o haya un
      // modal abierto: no se monta nada (sin RAF ni CPU) y se agenda la próxima.
      if (!opts.isWindowVisible() || opts.isModalOpen()) {
        schedule(
          opts.isWindowVisible()
            ? randomBetween(RETRY_MODAL_MIN_MS, RETRY_MODAL_MAX_MS)
            : randomBetween(NEXT_MIN_MS, NEXT_MAX_MS),
        );
        return;
      }
      const list = GREETINGS[lang()] || GREETINGS.es;
      let textIndex = Math.floor(Math.random() * list.length);
      if (list.length > 1 && textIndex === lastGreeting) textIndex = (textIndex + 1) % list.length;
      lastGreeting = textIndex;
      const side: Side = Math.random() < 0.5 ? "left" : "right";
      startVisit(side, textIndex);
    }, delay);
  }

  // ------------------------------------------------------------------
  // Hover (fantasma), clic afuera y Escape
  // ------------------------------------------------------------------
  const onPointerMove = (e: PointerEvent) => {
    if (!layerEl || !visit) return;
    const r = layerEl.getBoundingClientRect();
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (inside !== hovered) {
      hovered = inside;
      layerEl.classList.toggle("is-ghost", inside);
    }
  };
  const onPointerDown = (e: PointerEvent) => {
    if (!menuOpen) return;
    const target = e.target as Node | null;
    if (popEl && target && popEl.contains(target)) return;
    const box = layerEl?.querySelector(".ad-cat-box");
    if (box && target && box.contains(target)) return;
    requestCloseMenu();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && menuOpen) {
      e.stopPropagation();
      requestCloseMenu();
    }
  };

  window.addEventListener("pointermove", onPointerMove, { passive: true });
  document.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("keydown", onKeyDown, true);

  // ------------------------------------------------------------------
  // Estado inicial y API
  // ------------------------------------------------------------------
  hiddenState = Boolean(opts.isHidden());
  visibleState = opts.isWindowVisible();
  if (!hiddenState) schedule(randomBetween(FIRST_MIN_MS, FIRST_MAX_MS));

  function refresh() {
    if (destroyed) return;
    const nowHidden = Boolean(opts.isHidden());
    const nowVisible = opts.isWindowVisible();
    const wasHidden = hiddenState;
    const wasVisible = visibleState;
    hiddenState = nowHidden;
    visibleState = nowVisible;

    if (nowHidden) {
      if (startTimer) window.clearTimeout(startTimer);
      startTimer = null;
      finishVisit(false);
      return;
    }
    if (!nowVisible) {
      const hadVisit = Boolean(visit);
      finishVisit(false);
      if ((wasVisible || hadVisit) && !startTimer) scheduleNext();
      return;
    }
    if ((wasHidden && !nowHidden) || (!wasVisible && nowVisible)) {
      if (!startTimer && !visit) schedule(randomBetween(FIRST_MIN_MS, FIRST_MAX_MS));
    }
  }

  function playNow(): boolean {
    if (destroyed || hiddenState || opts.isHidden() || !visibleState || !opts.isWindowVisible()) return false;
    const list = GREETINGS[lang()] || GREETINGS.es;
    const textIndex = Math.floor(Math.random() * list.length);
    startVisit(Math.random() < 0.5 ? "left" : "right", textIndex);
    return true;
  }

  function destroy() {
    destroyed = true;
    window.removeEventListener("pointermove", onPointerMove);
    document.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("keydown", onKeyDown, true);
    if (startTimer) window.clearTimeout(startTimer);
    startTimer = null;
    finishVisit(false);
  }

  return {
    refresh,
    playNow,
    destroy,
    get active() {
      return Boolean(visit);
    },
  };
}
