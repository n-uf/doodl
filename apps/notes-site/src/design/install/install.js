// The choices, the code they make, and the real dock that follows them. Nothing here connects, and nothing the visitor has on this page is changed.
(() => {
  const $ = (id) => document.getElementById(id), root = document.documentElement, one = (s, o = document) => o.querySelector(s), all = (s, o = document) => [...o.querySelectorAll(s)];
  const calm = () => root.classList.contains("calm"), wait = (ms) => new Promise((r) => setTimeout(r, ms)), told = $("told"), SVG = "cubic-bezier(0.22, 1, 0.36, 1)";
  const KEY = "Alt+Shift+D", SIDES = root.dataset.toolSides === "on"; // (on: the tool has the sides as its own option; until then a stand-in below)
  const NAMES = { "top-left": "Top left", "top-right": "Top right", "bottom-left": "Bottom left", "bottom-right": "Bottom right", left: "Left side", right: "Right side" };
  const PUT = { npm: "npm install", pnpm: "pnpm add", yarn: "yarn add", bun: "bun add" };
  const choice = { position: "bottom-right", theme: "auto", key: KEY, keys: true, live: false, anywhere: false, way: "tag" }, ways = all("[data-way]");
  // A picture can start from any choice (?position=right&live=1); the way to get it is remembered by the home.
  try { const w = localStorage.getItem("doodl-site:install"); if (Object.hasOwn(PUT, w) && ways.length) choice.way = w; } catch {}
  // (An address may be made by anybody, and what it names goes into the code to copy: only what the page itself offers is taken.
  // A key: what recording one can give, so never a quote, an angle bracket or a backslash.)
  const TAKES = { position: (v) => Object.hasOwn(NAMES, v), theme: (v) => ["auto", "light", "dark"].includes(v), way: (v) => ways.length > 0 && (v === "tag" || Object.hasOwn(PUT, v)), key: (v) => /^$|^(?:(?:Ctrl|Alt|Shift|Meta|Cmd)\+){0,4}(?:[A-Z0-9]|F\d{1,2}|[!#$%'(),\-./:;=?@[\]^_`{|}~])$/.test(v) };
  for (const [k, v] of new URLSearchParams(location.search)) if (Object.hasOwn(choice, k)) { if (typeof choice[k] === "boolean") choice[k] = v === "1"; else if (TAKES[k](v)) choice[k] = v; }
  const packaged = () => choice.way !== "tag", side = () => choice.position === "left" || choice.position === "right", anywhere = () => choice.anywhere && !packaged();

  /* ---------- the code: one line, one name, so that a line that stays keeps its place ---------- */
  function tagLines() {
    const set = [["position", choice.position !== "bottom-right" && `data-position="${choice.position}"`], ["theme", choice.theme !== "auto" && `data-theme="${choice.theme}"`], ["key", choice.keys && choice.key !== KEY && `data-key="${choice.key || "off"}"`], ["keys", !choice.keys && 'data-keys="off"']].filter(([, a]) => a);
    const end = "></script>", lines = [["src", '<script src="/*doodl-notes.js*"', "", set.length ? "" : end], ...set.map(([n, a], i) => [n, "  ", a, i === set.length - 1 ? end : ""])];
    if (choice.live) lines.push(["live", "", '<script type="module" src="/doodl-notes-live.js"></script>', ""]);
    if (choice.anywhere) lines.push(["anywhere", "", '<script src="/doodl-notes-anywhere.js"></script>', ""]);
    return lines;
  }
  function codeLines() {
    const set = [["position", choice.position !== "bottom-right" && `position: "${choice.position}",`], ["theme", choice.theme !== "auto" && `theme: "${choice.theme}",`], ["key", choice.keys && choice.key !== KEY && `toggleKey: ${choice.key ? `"${choice.key}"` : "false"},`], ["keys", !choice.keys && "keys: false,"], ["addons", choice.live && "addons: [live()],"]].filter(([, a]) => a);
    return [["import", 'import { mount } from "*@n-uf/doodl-notes*";', "", ""], ...(choice.live ? [["live", "", 'import { live } from "@n-uf/doodl-notes-live";', ""]] : []), ["mount", set.length ? "*mount*({" : "*mount*();", "", ""], ...set.map(([n, a]) => [n, "  ", a, ""]), ...(set.length ? [["end", "});", "", ""]] : [])];
  }
  // (A word stays whole where a line is broken; what stands between two stars is the part that counts, the rest is quiet.)
  const words = (s) => s.split(/(\s+)/).map((w) => { if (!/\S/.test(w)) return w; const e = document.createElement("i"); e.append(...w.split("*").map((t, n) => (n % 2 ? Object.assign(document.createElement("b"), { textContent: t }) : t))); return e; });
  function write(code, lines) {
    const old = new Map([...code.children].map((e) => [e.dataset.line, { e, y: e.getBoundingClientRect().y }])), first = !old.size;
    const made = lines.map(([name, before, mine, after], i) => { const e = document.createElement("span"), m = document.createElement("mark"); e.className = "ln"; e.dataset.line = name; m.append(...words(mine)); e.append(...words(before), ...(mine ? [m] : []), ...words(after), i < lines.length - 1 ? "\n" : ""); return e; });
    code.replaceChildren(...made); if (first || calm() || !code.offsetParent) return;
    for (const e of made) { const was = old.get(e.dataset.line); if (!was) { e.animate([{ opacity: 0, translate: "0 -8px" }, { opacity: 1, translate: "0 0" }], { duration: 280, easing: SVG }); continue; }
      const d = was.y - e.getBoundingClientRect().y; if (Math.abs(d) > 0.5) e.animate([{ translate: `0 ${d}px` }, { translate: "0 0" }], { duration: 280, easing: SVG });
      if (was.e.textContent.trim() !== e.textContent.trim()) one("mark", e)?.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 280, easing: "ease-out" }); }
  }

  /* ---------- the files: their room is kept, the lines go to their places ---------- */
  function files() {
    const list = all(".files li"), old = list.map((e) => (e.offsetParent ? e.getBoundingClientRect().y : undefined));
    list.forEach((e) => e.dataset.for && (e.hidden = !choice[e.dataset.for])); if (calm()) return;
    list.forEach((e, i) => { if (!e.offsetParent) return; if (old[i] === undefined) return void e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, easing: "ease-out" }); const d = old[i] - e.getBoundingClientRect().y; if (Math.abs(d) > 0.5) e.animate([{ translate: `0 ${d}px` }, { translate: "0 0" }], { duration: 280, easing: SVG }); });
  }

  /* ---------- the picture's small dock: it folds, goes over and unfolds like the real one ---------- */
  const mini = one(".mini"), dusk = matchMedia("(prefers-color-scheme: dark)"); let at, run; dusk.addEventListener("change", () => miniTo());
  function miniTo(move) {
    const i = one(`.spots input[value="${choice.position}"]`)?.parentElement.querySelector("i"); if (!i) return;
    const a = i.getBoundingClientRect(), b = one(".spots").getBoundingClientRect(), to = { x: a.x - b.x, y: a.y - b.y, w: a.width, h: a.height }, was = at; at = to;
    const lay = () => { mini.toggleAttribute("data-up", to.h > to.w); Object.assign(mini.style, { width: `${to.w}px`, height: `${to.h}px`, translate: `${to.x}px ${to.y}px` }); };
    mini.toggleAttribute("data-dark", choice.theme === "dark" || (choice.theme === "auto" && dusk.matches)); if (!move || !was || calm() || (was.x === to.x && was.y === to.y)) { if (!run) lay(); return; }
    run?.cancel(); const thin = Math.min(was.w, was.h), dots = all("u", mini), half = 330, whole = 720, p = (o) => `${o.x}px ${o.y}px`;
    run = mini.animate([{ translate: p(was), width: `${was.w}px`, height: `${was.h}px`, easing: "ease-in-out" }, { translate: p(was), width: `${thin}px`, height: `${thin}px`, offset: 0.33, easing: "cubic-bezier(0.45, 0, 0.3, 1)" }, { translate: p(to), width: `${thin}px`, height: `${thin}px`, offset: 0.67, easing: "ease-in-out" }, { translate: p(to), width: `${to.w}px`, height: `${to.h}px` }], { duration: whole });
    for (const d of dots) d.animate([{ opacity: 1 }, { opacity: 0, offset: 0.24 }, { opacity: 0, offset: 0.76 }, { opacity: 1 }], { duration: whole });
    const mineRun = run; setTimeout(() => mineRun === run && lay(), half); run.onfinish = () => { if (mineRun === run) { run = undefined; lay(); } };
  }

  /* ---------- the ink under what is chosen (the way, the theme, the key): it glides from one to the other ---------- */
  const inks = all(".get-ways, .seg").map((row) => { const e = document.createElement("span"); e.className = "ink"; e.dataset.still = ""; e.setAttribute("aria-hidden", "true"); const edge = document.createElement("i"), cut = document.createElement("i"); edge.className = "edge"; cut.className = "cut"; e.append(edge, cut); const own = [...row.children]; row.append(e); return { row, e, cut, own, was: "" }; });
  function slide() { for (const k of inks) {
    const words = k.own.map((o) => `${o.querySelector("kbd")?.className ?? ""}|${o.textContent}`).join("\n"); if (words !== k.was) { k.was = words; k.cut.replaceChildren(...k.own.map((o) => { const s = document.createElement("span"), b = o.querySelector("kbd"); s.append(b ? b.cloneNode(true) : o.textContent); return s; })); }
    const on = k.own.find((o) => o.getAttribute("aria-checked") === "true" || o.getAttribute("aria-pressed") === "true" || o.querySelector("input")?.checked); if (!on) continue; const a = on.getBoundingClientRect(), r = k.row.getBoundingClientRect(); k.e.style.setProperty("--x", `${a.x - r.x}px`); k.e.style.setProperty("--w", `${a.width}px`); } }
  function settle() { for (const k of inks) k.e.dataset.still = ""; slide(); requestAnimationFrame(() => requestAnimationFrame(() => { for (const k of inks) delete k.e.dataset.still; })); }

  /* ---------- everything on the page that shows the choices ---------- */
  const hint = $("key-hint"), HINT = hint?.textContent; let hearing = false;
  function show(move) {
    for (const i of all('input[name="position"]')) i.checked = i.value === choice.position;
    all('input[name="theme"]').forEach((i) => { i.checked = i.value === choice.theme; });
    for (const n of ["keys", "live"]) one(`input[name="${n}"]`).checked = choice[n];
    const far = one('input[name="anywhere"]'); far.checked = anywhere(); far.disabled = packaged(); far.closest("label").toggleAttribute("data-dim", packaged()); $("far-note").textContent = packaged() ? "With the script tag only" : "For pages without doodl-notes";
    const k = $("key"), on = choice.keys; k.toggleAttribute("data-off", !choice.key); k.toggleAttribute("data-dim", !on); for (const [b, is] of [[$("record"), !!choice.key], [$("no-key"), !choice.key]]) { b.setAttribute("aria-pressed", String(is)); b.disabled = !on; }
    if (!hearing) { one("#record kbd").textContent = choice.key || last; one("#record kbd").className = (choice.key || last).length > 12 ? "long" : ""; hint.textContent = on ? HINT : "Shortcuts are off"; }
    const works = on && choice.key; one("[data-keyed]").hidden = !works; one("[data-keyless]").hidden = !!works; if (works) $("now").textContent = choice.key;
    $("where").textContent = NAMES[choice.position];
    for (const b of ways) { const is = b.dataset.way === choice.way; b.setAttribute("aria-checked", String(is)); b.tabIndex = is ? 0 : -1; }
    for (const n of all("[data-next]")) n.toggleAttribute("data-on", (n.dataset.next === "package") === packaged());
    root.toggleAttribute("data-packaged", packaged()); for (const [e, is] of [[$("pane-tag"), !packaged()], [$("pane-code"), packaged()], [$("next-tag"), !packaged()], [$("next-code"), packaged()]]) if (e) e.inert = !is;
    write($("code"), tagLines()); if ($("mount")) { write($("mount"), codeLines()); if (packaged()) write($("put"), [["put", `${PUT[choice.way]} *@n-uf/doodl-notes*${choice.live ? " *@n-uf/doodl-notes-live*" : ""}`, "", ""]]); }
    files(); miniTo(move); slide();
  }

  /* ---------- the real dock ---------- */
  // It is put on the page the way the reader's tag would do it. A place or a look the visitor chose for this site would win over the tag, so
  // it is out of the way for the moment in which the tool reads its settings, and back at once.
  const SETTINGS = "doodl-notes:settings", FILE = new URL("/doodl-notes.js", document.baseURI).href, link = /[#&]doodl=[^&]*/.exec(location.hash)?.[0], addon = {};
  // (By its address, never as inline text: a page with a strict Content-Security-Policy allows the one and not the other.)
  const load = (src, data = {}) => new Promise((ok, no) => { const s = document.createElement("script"); Object.assign(s.dataset, data); s.onload = () => { s.remove(); ok(); }; s.onerror = () => { s.remove(); no(new Error(src)); }; s.src = src; document.body.append(s); });
  /** An add-on, taken from its own file: what it would give to the tool is kept, and given to each new one. */
  async function fetchAddon(name) {
    if (addon[name]) return; const catcher = { use: (a) => ((addon[name] = a), () => undefined) }; let hold = true;
    const was = window.doodlNotes; window.doodlNotes = catcher;
    try { if (name === "anywhere") await load("/doodl-notes-anywhere.js", { script: FILE }); else await new Promise((ok, no) => { const s = document.createElement("script"); s.type = "module"; s.src = "/doodl-notes-live.js"; s.onload = ok; s.onerror = () => no(new Error("doodl-notes-live.js")); document.body.append(s); hold = false; }); } finally { if (window.doodlNotes === catcher) window.doodlNotes = was; }
    if (name === "live") addon.live = quiet(addon.live);
  }
  /** Live with its own button and card, but no way to begin: a choice here takes the dock off and would end the session. */
  const quiet = (live) => ({ ...live, setup: (host) => live.setup(Object.create(host, { linkPayload: { value: undefined }, openPanel: { value(o) {
    const c = o.content, yes = one("button[type=submit]", c), field = one("input", c), p = document.createElement("p"), a = Object.assign(document.createElement("a"), { href: "/#live-sharing", textContent: "Try Live on the home page" });
    p.className = "live-here"; const to = document.createElement("span"); to.append(a, "."); p.append("A session can’t be started on this page. ", to); (one(".live-actions", c) ?? c).before(p); a.dataset.focus = ""; delete field?.dataset.focus; for (const e of [yes, field]) if (e) e.disabled = true;
    c.addEventListener("submit", (e) => { e.preventDefault(); e.stopImmediatePropagation(); }, true);
    return host.openPanel({ ...o, styles: `${o.styles ?? ""}.live .live-here{margin:0;font-weight:600}.live .live-here span{display:block}.live .live-here a{color:inherit;text-underline-offset:3px}.live :disabled{opacity:.5;cursor:default}` });
  } } })) });

  async function mount() {
    const old = window.doodlNotes, reads = old?.host?.shadowRoot.querySelector(".shared")?.offsetParent; old?.unmount(); delete window.doodlNotes;
    // (The notes of a link stay on the page, too: its part goes back on the address, behind a place such as #options if
    // the reader went to one. The tool reads `#doodl=` only, and takes off just that.)
    if (reads && link && !location.hash.includes("#doodl=")) history.replaceState(history.state, "", `${location.href.split("#")[0]}${location.hash}#${link.slice(1)}`);
    // (The stand-in: 346 px tall, and 40 for each add-on. With no room to stand it lies in that side's bottom corner, as the option does.)
    const long = 346 + 40 * (choice.live + anywhere()), aside = side() && !SIDES, stand = aside && innerWidth >= 460 && innerHeight >= long + 16; let had = null, mine = {}; try { had = localStorage.getItem(SETTINGS); mine = JSON.parse(had ?? "{}") ?? {}; } catch {}
    try { localStorage.setItem(SETTINGS, JSON.stringify({ hint: true, ...(mine.text ? { text: true } : {}), ...(stand ? { dock: { corner: `bottom-${choice.position}`, dx: 16, dy: Math.max(8, (innerHeight - long) / 2), up: true } } : {}) })); } catch {}
    try { await load(FILE, { theme: choice.theme, key: choice.key || "off", ...(choice.keys ? {} : { keys: "off" }), ...(stand ? {} : { position: aside ? `bottom-${choice.position}` : choice.position }) }); for (const n of ["live", "anywhere"]) if ((n === "live" ? choice.live : anywhere()) && addon[n]) window.doodlNotes.use(addon[n]); }
    finally { try { if (had === null) localStorage.removeItem(SETTINGS); else localStorage.setItem(SETTINGS, had); } catch {} }
  }
  const dockNow = () => window.doodlNotes?.host.shadowRoot.querySelector(".dock"); let busy = false, again = false;
  async function change(move) {
    const want = [choice.live && "live", anywhere() && "anywhere"].filter(Boolean); await Promise.all(want.map((n) => fetchAddon(n).catch((e) => console.error(e))));
    const tool = window.doodlNotes; let on;
    if (tool && dockNow()) {
      // What is open is closed first, and gently. (What was typed in it is kept: the tool saves it.)
      if (tool.adding) { tool.stopDrawing(); await wait(calm() ? 0 : 30); await Promise.all(dockNow().getAnimations().map((a) => a.finished.catch(() => undefined))); }
      const open = all(".card,.comment,.list,.menu,.import,.toast,.panel,.stack>*", tool.host.shadowRoot).filter((e) => e.offsetWidth); if (open.length && !calm()) { for (const e of open) e.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, fill: "forwards", easing: "ease-out" }); await wait(150); }
      if (move && !calm()) on = window.travel?.start(tool, () => again); // (without its file, the bar is simply there)
    }
    try { await mount(); if (on) await on.to(window.doodlNotes); } catch (e) { on?.drop(); throw e; }
  }
  /** One at a time: what is chosen on the way comes right after, and the way gets shorter. */
  async function follow(move) { if (busy) { again = true; return; } busy = true; delete root.dataset.dock; try { do { again = false; await change(move); } while (again); } catch (e) { console.error("The notes bar on this page could not follow.", e); } busy = false; root.dataset.dock = "on"; }

  /* ---------- the first lines keep the room of their longest form ---------- */
  const lead = $("now").closest("p"); function roomy() { const [k, n] = [one("[data-keyed]"), one("[data-keyless]")], was = [k.hidden, $("now").textContent]; lead.style.minHeight = ""; [k.hidden, n.hidden, $("now").textContent] = [false, true, "Ctrl+Alt+Shift+K"]; const h = lead.offsetHeight; [k.hidden, n.hidden, $("now").textContent] = [was[0], !was[0], was[1]]; lead.style.minHeight = `${h}px`; }

  /* ---------- the hand ---------- */
  const DOCKED = new Set(["position", "theme", "key", "keys", "live", "anywhere"]);
  function set(k, v) { if (choice[k] === v) return; const far = anywhere(); choice[k] = v; show(true); if (DOCKED.has(k) || far !== anywhere()) void follow(true); }
  document.addEventListener("change", ({ target: t }) => { if (t.name in choice) set(t.name, t.type === "checkbox" ? t.checked : t.value); });
  one(".get-ways")?.addEventListener("click", (e) => { const b = e.target.closest("[data-way]"); if (b) set("way", b.dataset.way); });
  one(".get-ways")?.addEventListener("keydown", (e) => { const i = ways.indexOf(e.target), to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: ways.length - 1 }[e.key]; if (i < 0 || to === undefined) return; e.preventDefault(); const b = ways[(to + ways.length) % ways.length]; b.focus(); set("way", b.dataset.way); });

  // The key is recorded by pressing it. (The tool matches letters and digits by the key itself, anything else by what it writes.)
  let last = choice.key || KEY; const box = one("#record kbd"), APPLE = /Mac|iPhone|iPad/.test(navigator.platform);
  function listen(on, say) { hearing = on; $("record").toggleAttribute("data-hearing", on); if (on) { box.textContent = "Press the new keys"; box.className = ""; hint.textContent = "Esc cancels"; slide(); } else show(); if (say) told.textContent = say; }
  $("record").onclick = () => (hearing ? listen(false) : listen(true, "Press the new keys. Escape cancels.")); $("record").onblur = () => hearing && listen(false);
  $("no-key").onclick = () => set("key", "");
  function name(e) {
    const l = /^Key([A-Z])$/.exec(e.code)?.[1] ?? /^Digit(\d)$/.exec(e.code)?.[1], f = /^F\d{1,2}$/.test(e.key) ? e.key : undefined, sign = !e.altKey && /^[!#$%'(),\-.\/:;=>?@[\]^_`{|}~]$/.test(e.key) ? e.key : undefined, key = l ?? f ?? sign;
    return key && (f || e.ctrlKey || e.metaKey || e.altKey) ? [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && (APPLE ? "Cmd" : "Meta"), key].filter(Boolean).join("+") : undefined;
  }
  // (Before the tool hears it: this listener was here first.)
  addEventListener("keydown", (e) => {
    if (!hearing || e.key === "Tab") return; e.preventDefault(); e.stopImmediatePropagation(); if (e.repeat || ["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock", "Dead", "Process"].includes(e.key) && !/^(Key|Digit)/.test(e.code)) return;
    if (e.key === "Escape") return listen(false, "Cancelled."); const k = name(e); if (!k) { hint.textContent = `Use Ctrl, Alt or ${APPLE ? "Cmd" : "Meta"}`; told.textContent = hint.textContent; return; }
    last = k; listen(false, `The key to add notes is ${k}`); if (choice.key === k) show(); else set("key", k);
  }, true);
  // Copy. The words change, the button doesn't.
  for (const b of all(".get-copy")) b.onclick = async () => { const code = one("code", b.closest(".field")).textContent.trimEnd(); let ok = true; try { await navigator.clipboard.writeText(code); } catch { const a = Object.assign(document.createElement("textarea"), { value: code, className: "unseen" }); document.body.append(a); a.select(); try { ok = document.execCommand("copy"); } catch { ok = false; } a.remove(); b.focus(); } told.textContent = ok ? "Copied" : "Could not copy. Select the text to copy it."; if (!ok) return; b.dataset.done = ""; clearTimeout(b.wait); b.wait = setTimeout(() => { delete b.dataset.done; told.textContent = ""; }, 1800); };

  /* ---------- the list that stays in view ---------- */
  const links = all(".list a"), parts = links.map((a) => one(a.getAttribute("href"))); let pressed;
  const mark = () => { let n = 0; parts.forEach((p, i) => { if (p.getBoundingClientRect().top < innerHeight * 0.34) n = i; }); if (pressed !== undefined) n = pressed; else if (innerHeight + scrollY >= root.scrollHeight - 4) n = parts.length - 1; links.forEach((a, i) => (i === n ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current"))); };
  links.forEach((a, i) => a.addEventListener("click", () => { pressed = i; mark(); })); for (const t of ["wheel", "touchmove", "keydown"]) addEventListener(t, () => (pressed = undefined), { passive: true });
  addEventListener("scroll", mark, { passive: true });
  let soon; addEventListener("resize", () => { mark(); miniTo(); settle(); roomy(); if (SIDES || !side()) return; clearTimeout(soon); soon = setTimeout(() => window.doodlNotes?.state === "idle" && void follow(false), 160); });
  show(); settle(); roomy(); document.fonts?.ready.then(() => { settle(); roomy(); }); mark(); void follow(false);
})();
