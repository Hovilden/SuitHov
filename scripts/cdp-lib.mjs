// Utilidad de QA para conectarse a WebView2 por CDP (solo desarrollo/pruebas).
// Uso: WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222 suithov.exe
import fs from "node:fs";

export async function connect(port = 9222) {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const page = targets.find((t) => t.type === "page");
  if (!page) throw new Error("No hay página WebView2 en el puerto CDP " + port);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();
  const events = [];
  ws.addEventListener("message", (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
      else resolve(msg.result);
    } else if (msg.method) {
      events.push(msg);
      const set = listeners.get(msg.method);
      if (set) for (const fn of set) fn(msg.params);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const on = (method, fn) => {
    if (!listeners.has(method)) listeners.set(method, new Set());
    listeners.get(method).add(fn);
    return () => listeners.get(method)?.delete(fn);
  };
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Page.enable");

  async function evaluate(expression) {
    const res = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (res.exceptionDetails) {
      const text = res.exceptionDetails.exception?.description || res.exceptionDetails.text || "evaluation error";
      throw new Error(text);
    }
    return res.result?.value;
  }
  async function screenshot(path) {
    const res = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    fs.writeFileSync(path, Buffer.from(res.data, "base64"));
  }
  async function click(x, y) {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  }
  async function clickSelector(selector) {
    const rect = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return {x: r.left + r.width/2, y: r.top + r.height/2}; })()`);
    if (!rect) throw new Error("No existe el selector: " + selector);
    await click(rect.x, rect.y);
    return rect;
  }
  async function hoverSelector(selector) {
    const rect = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; el.scrollIntoView({block:'center'}); const r = el.getBoundingClientRect(); return {x: r.left + r.width/2, y: r.top + Math.min(40, r.height/2)}; })()`);
    if (!rect) throw new Error("No existe el selector: " + selector);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rect.x, y: rect.y, button: "none" });
    return rect;
  }
  function consoleProblems() {
    const problems = [];
    for (const e of events) {
      if (e.method === "Runtime.exceptionThrown") {
        problems.push("EXCEPTION: " + (e.params.exceptionDetails?.exception?.description || e.params.exceptionDetails?.text));
      }
      if (e.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(e.params.type)) {
        problems.push(`${e.params.type.toUpperCase()}: ` + e.params.args.map((a) => a.value ?? a.description ?? "").join(" "));
      }
      if (e.method === "Log.entryAdded" && ["error", "warning"].includes(e.params.entry.level)) {
        problems.push(`${e.params.entry.level.toUpperCase()} LOG: ${e.params.entry.text} ${e.params.entry.url ?? ""}`);
      }
    }
    return problems;
  }
  return {
    send,
    evaluate,
    screenshot,
    click,
    clickSelector,
    hoverSelector,
    on,
    events,
    consoleProblems,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    close: () => ws.close(),
  };
}
