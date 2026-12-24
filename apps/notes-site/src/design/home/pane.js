// One browser of the simulation: Montgolf in the evening, the real doodl-notes on it, and the real Live add-on over a wire inside the
// page (sim.js). It keeps nothing: its storage is a list in memory, and what it copies goes to the simulation.
(() => {
  const store = () => { const kept = new Map(); return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, String(v)), removeItem: (k) => void kept.delete(k), clear: () => kept.clear(), key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; } }; };
  for (const k of ["localStorage", "sessionStorage"]) Object.defineProperty(window, k, { configurable: true, value: store() });
  localStorage.setItem("doodl-notes:settings", '{"hint":true}');
  let copied = () => undefined; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t) => copied(t) } });
  // Nobody is in here: nothing in it may take the focus from the page around it.
  HTMLElement.prototype.focus = function () {};
  const $ = (id) => document.getElementById(id), site = $("site"), sim = parent.simulation; let tool, host;
  const word = $("word"), probe = document.createElement("span"); probe.style.cssText = "position:absolute;visibility:hidden;letter-spacing:-.028em"; probe.textContent = "two"; word.append(probe); site.style.setProperty("--ls", `${((probe.offsetWidth - word.firstElementChild.offsetWidth) / 3 / parseFloat(getComputedStyle(word).fontSize)).toFixed(4)}em`); probe.remove();

  const mouse = document.createElement("div"); mouse.className = "gm"; mouse.innerHTML = '<svg viewBox="0 0 26 30" width="26" height="30"><path d="M3 2.4v21.2l5.7-5.2 3.5 8.3 4.3-1.8-3.5-8.2h7.6z" fill="#0b0b0c" stroke="#fff" stroke-width="1.9" stroke-linejoin="round"/></svg>';
  const point = (type, x, y) => document.documentElement.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, pointerId: 1, pointerType: "mouse", isPrimary: true, button: type === "pointermove" ? -1 : 0 }));
  let at = { x: innerWidth * 0.5, y: innerHeight * 1.05 };
  const place = () => (mouse.style.transform = `translate(${at.x}px,${at.y}px)`);
  window.pane = {
    get at() { return at; }, get tool() { return tool; }, site,
    q: (s) => tool.host.shadowRoot.querySelector(s),
    onCopy: (f) => (copied = f),
    mouse: (on) => mouse.toggleAttribute("data-on", on), down: (on) => mouse.toggleAttribute("data-down", on),
    // A move of the pointer is a real event in here, so the add-on tells the other browser of it, as it does.
    move(x, y) { at = { x, y }; place(); point("pointermove", x, y); },
    press() { point("pointerdown", at.x, at.y); point("pointerup", at.x, at.y); },
    /** The add-on picks a person's colour by chance; in here each has their own. */
    ink(k) { const r = Math.random; Math.random = () => k; setTimeout(() => (Math.random = r), 0); },
    put: (n) => host.applyNotes(() => ({ put: [n] })),
    openNote(id) { const i = (tool.getDocument().notes ?? []).findIndex((x) => x.id === id); tool.host.shadowRoot.querySelectorAll(".badge")[i]?.click(); },
    state(k) { site.toggleAttribute(k, true); const t0 = performance.now(); (function step(t) { site.classList.toggle("moved"); if (t - t0 < 2400) requestAnimationFrame(step); })(t0); },
  };
  const s = document.createElement("script"); s.dataset.theme = "light"; s.src = "./tool/doodl-notes.js";
  s.onload = async () => {
    tool = window.doodlNotes; tool.use({ name: "pane", setup(h) { host = h; document.body.append(mouse); place(); } });
    tool.use((await import("./local.js")).liveOver(sim.connect)); sim.ready(window);
  };
  document.body.append(s);
})();
