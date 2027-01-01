// Prueba de solo lectura contra una instancia real de SuitHov con CDP habilitado:
//   WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 suithov.exe
//   node scripts/qa-readonly.mjs [puerto]
// Comprueba marca, catálogo, ficha, README original/traducido, QR parcial y vistas.
import { connect } from "./cdp-lib.mjs";

const port = Number(process.argv[2] ?? 9222);
const problems = [];
const ok = (label, condition, detail = "") => {
  console.log(`${condition ? "OK  " : "FAIL"} ${label}${detail ? " — " + detail : ""}`);
  if (!condition) problems.push(label);
};

const c = await connect(port);
try {
  await c.sleep(1200);
  // Asegurar que partimos de Inicio
  await c.evaluate('document.querySelectorAll(".side-link")[0]?.click()');
  await c.sleep(700);

  // Marca y arranque
  const brand = await c.evaluate('({ title: document.title, brand: document.querySelector(".titlebar__name")?.innerText, section: document.querySelector(".home-view .section__title")?.innerText ?? "", cards: document.querySelectorAll(".home-view .app-card").length, hero: Boolean(document.querySelector(".hero")), lang: document.documentElement.lang, theme: document.documentElement.dataset.theme })');
  ok("marca SuitHov en título y barra", brand.title === "SuitHov" && brand.brand === "SuitHov", JSON.stringify(brand));
  ok("vista de inicio con secciones y catálogo", Boolean(brand.section) && brand.cards >= 5, `${brand.section} · ${brand.cards} tarjetas`);
  // El héroe «Nuevo en Hovilden» solo debe existir si hay repositorios nuevos pendientes.
  const pending = await c.evaluate('Boolean(document.querySelector(".hero--new"))');
  ok("héroe solo para repositorios nuevos", brand.hero === pending, `hero=${brand.hero} pending=${pending}`);

  // Inicio → catálogo
  await c.evaluate('document.querySelectorAll(".side-link")[1].click()');
  await c.sleep(700);
  const cards = await c.evaluate('[...document.querySelectorAll(".app-card__name")].map(e => e.innerText)');
  ok("catálogo con apps de Hovilden", cards.length >= 5, cards.join(", "));

  // Búsqueda global
  await c.evaluate(`(() => { const input = document.querySelector('.searchbox__input'); const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; setter.call(input, 'android'); input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await c.sleep(500);
  const search = await c.evaluate('({ names: [...document.querySelectorAll(".app-card__name")].map(e => e.innerText), q: document.querySelector(".searchbox__input").value })');
  ok("búsqueda global filtra por plataforma", search.q === "android" && search.names.length >= 2, search.names.join(", "));
  await c.evaluate('document.querySelector(".searchbox__clear").click()');
  await c.sleep(400);

  // Ficha de la primera app (MoHov)
  await c.evaluate('document.querySelector(".app-card").click()');
  await c.sleep(1800);
  const detail = await c.evaluate('({ title: document.querySelector(".detail-hero__title")?.innerText, h1: document.querySelector(".md-body h1")?.innerText, active: document.querySelector(".lang-pill.is-active")?.innerText, pills: [...document.querySelectorAll(".lang-pill")].map(b => b.innerText), pre: document.querySelectorAll(".md-body pre").length, tables: document.querySelectorAll(".md-body table").length, assets: document.querySelectorAll(".asset-row").length })');
  ok("ficha con README original por defecto", detail.h1 === detail.title && detail.active === "Original", JSON.stringify(detail));
  ok("README renderiza tablas/código y descargas", detail.assets >= 1 && (detail.pre > 0 || detail.tables > 0));

  // Traducción offline a inglés y chino
  for (const [name, label] of [["English", "inglés"], ["中文", "chino"]]) {
    const clicked = await c.evaluate(`(() => { const b = [...document.querySelectorAll('.lang-pill')].find(x => x.innerText === ${JSON.stringify(name)}); if (!b) return false; b.click(); return true; })()`);
    await c.sleep(1500);
    const tr = await c.evaluate('({ note: document.querySelector(".readme-note")?.innerText ?? "", active: document.querySelector(".lang-pill.is-active")?.innerText ?? "", h1: document.querySelector(".md-body h1")?.innerText ?? "" })');
    ok(`traducción offline a ${label}`, clicked && tr.active === name && (tr.note.includes("Traducción automática") || tr.note.includes("ya está")), tr.note.slice(0, 90));
  }
  await c.evaluate('document.querySelectorAll(".lang-pill")[0].click()');
  await c.sleep(500);

  // QR (si la app tiene APK)
  const opened = await c.evaluate(`(() => { const b = [...document.querySelectorAll('.detail-hero__actions button, .asset-row button')].find(x => /Android|QR/i.test(x.innerText)); if (!b) return false; b.click(); return true; })()`);
  if (opened) {
    await c.sleep(1200);
    const qr = await c.evaluate('({ title: document.querySelector("#qr-title")?.innerText ?? "", src: document.querySelector(".qr-modal__code img")?.src.slice(0, 30) ?? "", offline: document.querySelector(".qr-modal__offline")?.innerText ?? "" })');
    ok("modal QR con SVG local", qr.src.startsWith("data:image/svg+xml") && qr.offline.includes("sin conexión"), JSON.stringify(qr));
    await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await c.sleep(400);
  } else {
    ok("modal QR disponible", false, "la app de prueba no tiene APK ni botón QR");
  }

  // Resto de vistas
  const views = [];
  for (const [index, expected] of [[2, "Novedades"], [3, "Instaladas"], [4, "Ajustes"], [5, "Acerca de SuitHov"], [0, "Inicio"]]) {
    await c.evaluate(`document.querySelectorAll('.side-link')[${index}].click()`);
    await c.sleep(650);
    const title = await c.evaluate('document.querySelector(".topbar__title")?.innerText ?? ""');
    views.push(`${title}`);
    ok(`vista ${expected}`, title === expected, title);
  }

  const consoleProblems = c.consoleProblems();
  ok("consola sin errores ni excepciones", consoleProblems.length === 0, consoleProblems.slice(0, 3).join(" | "));
} catch (err) {
  console.error("ERROR en QA:", err);
  problems.push("excepción: " + err.message);
} finally {
  c.close();
}
if (problems.length > 0) {
  console.error(`\n${problems.length} comprobación(es) fallaron.`);
  process.exit(1);
}
console.log("\nQA de solo lectura completada sin fallos.");
