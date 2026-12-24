// One window in a white wall, and in it a small site that is a little wrong. The real doodl-notes works on it: Mira and Mesa
// write notes, and a script carries them out, as an agent would. The scroll does the rest (stage.js), and Live sharing is sim.js.
// 1 the ink · 2 the small site · 3 the notes of the demo · 4 the show, in steps · 5 the tool. Nothing runs at rest.
(() => {
  const $ = (id) => document.getElementById(id), root = document.documentElement, site = $("site");
  const calm = matchMedia("(prefers-reduced-motion:reduce)").matches, mouseLike = matchMedia("(hover:hover) and (pointer:fine)").matches;
  // What the visitor comes with: a share link, a Live link, or a Live session this tab was in. Nothing plays over any of them.
  const linked = /[#&]doodl/.test(location.hash), inSession = (() => { try { return !!sessionStorage.getItem("doodl-notes:live"); } catch { return false; } })();
  const wants = mouseLike || linked; // a phone gets the tool only with a link, to read the notes
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), make = (tag, cls) => { const e = document.createElement(tag); e.className = cls; return e; };
  const hear = { ready: [], busy: [], notes: [], scene: [] }, wall = (window.wall = { hear });
  let tool, host, show, visited = false, kept = false, real, scene = "draw"; // `scene`: where the scroll is

  /* ---------- 1 the ink: a breath of its colour where the pen is ---------- */
  const INKS = { red: "#e5484d", orange: "#f76b15", yellow: "#ffc53d", green: "#30a46c", blue: "#3e63dd", purple: "#8e4ec6" }, MIRA = INKS.red, MESA = INKS.green;
  const colorOf = (n) => n.color ?? (n.kind === "highlight" ? INKS.yellow : INKS.red), glow = $("glow"), board = $("stage"); let shade;
  function light(color, at) { clearTimeout(shade); glow.style.setProperty("--ink", color); if (at) shine(at); }
  function shine({ x, y }) { const o = board.getBoundingClientRect(); glow.style.transform = `translate(${Math.round(x - o.x)}px,${Math.round(y - o.y)}px)`; glow.dataset.on = ""; }
  function white(after = 0) { clearTimeout(shade); shade = setTimeout(() => delete glow.dataset.on, after); }

  /* ---------- 2 the small site ---------- */
  const STATES = ["data-up", "data-big", "data-dawn"];
  /** The first `n` of the three notes are carried out. `still`: at once, with no movement. */
  function state(n, still) {
    if (still) site.classList.add("still");
    STATES.forEach((k, i) => site.toggleAttribute(k, i < n)); if (scene !== "live" && scene !== "end") board.dataset.sky = n > 2 ? "dawn" : "night";
    if (still) { void site.offsetWidth; requestAnimationFrame(() => requestAnimationFrame(() => site.classList.remove("still"))); }
    follow(still ? 60 : 2300);
  }
  /** While something moves, the tool looks for its notes in each frame. */
  let until = 0, ticking = false;
  function follow(ms) { until = Math.max(until, performance.now() + ms); if (ticking) return; ticking = true; (function step(t) { site.classList.toggle("moved"); if (t < until) requestAnimationFrame(step); else { ticking = false; site.classList.remove("moved"); } })(performance.now()); }
  let sun = 3; // (how wide the new word is, in em)
  { const w = $("word"), fit = () => { const t = document.createElement("span"); t.style.cssText = "position:absolute;visibility:hidden;letter-spacing:-.028em"; t.textContent = "Sunrise"; w.append(t); const em = parseFloat(getComputedStyle(w).fontSize), had = site.style.getPropertyValue("--ls"); site.style.setProperty("--ls", "0em"); const old = w.firstElementChild.offsetWidth; site.style.setProperty("--ls", `${((t.offsetWidth - old) / 8 / em).toFixed(4)}em`); sun = t.offsetWidth / em; t.remove(); }; fit(); document.fonts?.ready.then(() => { fit(); clouds(); }); }

  const ruler = document.createElement("canvas").getContext("2d");
  let size = 1.5; // of the notes' texts, times 16 px: at 24 px an ink can be read on white
  /** The clouds that carry the notes' texts are large enough for them in every window, and the big one keeps clear of the words. */
  function clouds() {
    const W = site.offsetWidth, H = site.offsetHeight; if (!H) return; const k = Math.min(W / 1242, H / 444), sk = H / 444;
    // Beside the first word and above the second line, as high as that leaves it; the texts are as large as the cloud allows, up to 24 px.
    const big = Math.max(1, sk / 1.2), high = Math.min(122 * big, 172 * k - 20), cs = high / (108.8 * sk), half = 102.4 * cs * sk; size = Math.round(150 * Math.min(big, high / 118)) / 100;
    const x = Math.max(328 * k + 16 + half - 54 * sk, 272 * k + 62 + 64 * size + 12 * sk), y = 172 * k - 10 - 41.6 * cs * sk;
    // The tool keeps a text within 48 px of its mark. So the two small clouds come as near to the arrow and to the frame as their texts can go, and stay clear of them.
    const s = Math.max(1, cs * 0.96), bw = (121.6 * 1.03 * 1.79 * H) / 444, left = 0.62 * W - bw / 2, tw = (t) => { ruler.font = `${16 * size}px sans-serif`; return ruler.measureText(t).width / 2; }, C = $("c1").lastElementChild.getBBox(), mid = C.x + C.width / 2, to = [];
    { const f = 0.8 * s * sk, end = left + 1.4725 * bw, x0 = 0.62 * W + 306 * sk + mid * f, x1 = Math.min(x0, end + 50 + tw("Up.")), head = Math.max(0.055 * H, 26) + 0.23 * bw, y0 = 90 * sk + C.y * f; to.push(["--c1x", (x1 - x0) / sk], ["--c1y", x1 - (C.width / 2) * f < end + 8 ? Math.max(0, head + 8 - y0) / sk : 0]); }
    { const f = 0.84 * s * sk, x0 = 0.62 * W - 196 * sk + mid * f, x1 = Math.max(x0, left - 46 - tw("Bigger.")); to.push(["--c2x", (Math.min(x1, left - 8 - (C.width / 2) * f) - x0) / sk]); }
    for (const [n, v] of [...to, ["--cs", s], ["--cl", cs], ["--c3x", (x + Math.min(0, 34 * k + sun * parseFloat(getComputedStyle($("word")).fontSize) + 47 + tw("Sunrise is prettier.") - (x + (mid * 1.6 * cs - 12) * sk)) - 0.62 * W + 235 * sk) / sk], ["--c3y", y / sk - 238], ["--c4x", Math.min(0, (0.38 * W) / sk - 342 - 84)]]) site.style.setProperty(n, v.toFixed(3));
  }
  clouds(); addEventListener("resize", clouds); wall.refit = clouds;

  /* ---------- 3 the notes of the demo: real notes, known by their ids ---------- */
  const MINE = /^00000000-0000-4000-8000-/, idOf = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0"), norm = (t) => t.replace(/\s+/g, " ").trim();
  const print = (t) => { let h = 0x811c9dc5; for (const c of norm(t).slice(0, 64)) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return "t:" + (h & 0xffffff).toString(16).padStart(6, "0"); };
  /** An element's box as it is laid out, whatever moves it for the moment (window px). */
  const within = (el) => { let x = 0, y = 0; for (let e = el; e; e = e.offsetParent) { x += e.offsetLeft + (e === el ? 0 : e.clientLeft); y += e.offsetTop + (e === el ? 0 : e.clientTop); } return { x: x - scrollX, y: y - scrollY, width: el.offsetWidth, height: el.offsetHeight }; };
  const note = (p, { shapes = [], words, comment = "" }) => {
    const { n, el, color } = p, b = within(el), text = norm(el.textContent); // (The stage stands still while the page scrolls: "fixed".)
    return { id: idOf(n), kind: words ? "highlight" : "drawing", comment, color, createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString(), mode: "fixed", ...(words ? { words } : {}), shapes, ...label(p, shapes, comment), viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio, scrollY: Math.round(scrollY) },
      target: { selectors: [{ type: "CssSelector", value: "#" + el.id }, ...(words ? [{ type: "TextQuoteSelector", exact: words, prefix: "", suffix: "" }] : [])], fingerprint: print(text), box: { x: b.x, y: b.y, width: b.width, height: b.height }, element: { tag: el.tagName.toLowerCase(), ...(text ? { nearbyText: text.slice(0, 80) } : {}) } } };
  };
  const style = (stroke) => ({ fill: "none", stroke, strokeWidth: 3, strokeOpacity: 1, blendMode: "normal" });
  const pen = (n, points, color) => ({ id: "demo-" + n, type: "freehand", points, closed: false, style: style(color) });
  /** An arrow beside the balloon, up: the line, then its two strokes. */
  const arrow = (el) => { const w = el.offsetWidth, h = el.offsetHeight, x = w * 1.3, a = h * 0.76, z = h * 0.03, q = w * 0.15, L = [[x, a], [x + 2, z], [x - q, z + q * 1.25], [x + 2, z], [x + q * 1.15, z + q * 1.2]]; return (k) => { const t = k < 0.62 ? k / 0.62 : k < 0.75 ? 1 + (k - 0.62) / 0.13 : k < 0.86 ? 2 + (k - 0.75) / 0.11 : 3 + (k - 0.86) / 0.14, i = Math.min(3, Math.floor(t)), f = t - i; return { x: L[i][0] + (L[i + 1][0] - L[i][0]) * f + (i ? 0 : Math.sin(f * 7) * 1.8), y: L[i][1] + (L[i + 1][1] - L[i][1]) * f }; }; };
  const boxed = (p, k = 1) => { const w = p.el.offsetWidth, h = p.el.offsetHeight; return { id: "demo-" + p.n, type: "rect", x: w * 0.01, y: -h * 0.012, width: Math.max(1, w * 0.98 * k), height: Math.max(1, h * 0.985 * k), style: style(p.color) }; };
  const PLAN = [
    { n: 1, el: $("balloon"), path: () => arrow($("balloon")), ms: 850, color: MIRA, say: "Up.", cloud: "c1" },
    { n: 2, el: $("balloon"), box: true, ms: 750, color: MESA, say: "Bigger.", cloud: "c2" },
    { n: 3, el: $("word"), words: "Midnight", color: MIRA, say: "Sunrise is prettier.", cloud: "c3" },
  ];
  /** Each comment, when it is shown on the page, stands on a cloud: where the tool puts its text by itself, moved from there. */
  function label(p, shapes, comment) {
    const c = p.cloud && $(p.cloud)?.lastElementChild.getBoundingClientRect(), late = p.cloud === "c3" ? ((-12 - (parseFloat(getComputedStyle($("c3").closest(".drift")).translate) || 0)) * site.offsetHeight) / 444 : 0, a = p.el.getBoundingClientRect(); if (!c?.width || !a.width || !comment || !site.hasAttribute("data-dawn")) return {};
    const k = a.width / p.el.offsetWidth, scale = size; ruler.font = `${16 * scale}px sans-serif`; const tw = ruler.measureText(p.say).width; let left = 0, right = a.width, top = 0, bottom = a.height;
    if (shapes.length) { const pad = 4 * k, pts = shapes.flatMap((q) => q.points ?? [{ x: q.x, y: q.y }, { x: q.x + q.width, y: q.y + q.height }]), xs = pts.map((o) => o.x * k), ys = pts.map((o) => o.y * k); left = Math.min(...xs) - pad; right = Math.max(...xs) + pad; top = Math.min(...ys) - pad; bottom = Math.max(...ys) + pad; } // (the mark's box in the tool: with room for its stroke)
    else { const r = document.createRange(); r.selectNodeContents(p.el.firstElementChild ?? p.el); const q = r.getBoundingClientRect(); left = q.x - a.x; right = left + q.width; top = q.y - a.y; bottom = top + q.height; }
    // The tool's own place for it: right of the mark, or below it where 220 px of text (at size 1) have no room before the window's edge.
    const beside = right - left + 8 + 220 * scale <= root.clientWidth - a.x - left, homeX = beside ? right + 8 : left, homeY = beside ? top : bottom + 6;
    return { label: { dx: Math.round((c.x + late + c.width / 2 - tw / 2 - a.x - homeX) / k), dy: Math.round((c.y + c.height * 0.56 - 10 * scale - a.y - homeY) / k), scale } };
  }
  const whole = (p) => p.words ? note(p, { words: p.words, comment: p.say }) : note(p, { shapes: [p.box ? boxed(p) : pen(p.n, ((f) => Array.from({ length: 120 }, (_, i) => f(i / 119)))(p.path()), p.color)], comment: p.say });
  // Only ever these: a visitor's own notes are neither taken away nor changed, whatever plays.
  const put = (...list) => host.applyNotes(() => ({ put: list })), stage = (list) => host.applyNotes((all) => { const keep = new Set(list.map((x) => x.id)); return { put: list, remove: all.filter((x) => MINE.test(x.id) && !keep.has(x.id)).map((x) => x.id) }; });
  /** The first `n` notes of the demo are on the page. */
  const only = (n) => stage(PLAN.slice(0, n).map(whole));
  /** Another window: the clouds have moved and the letters have another size, so the demo's finished notes are made once more, with their texts on
      their clouds. They are measured where the page stands as it is; is another scene on, then as soon as it is back. */
  let refits; function remake() {
    clearTimeout(refits); if (!tool || !host) return; if (scene !== "draw" || (wall.stage && wall.stage.x > 0.0006)) { refits = setTimeout(remake, 400); return; }
    site.classList.add("still"); wall.stage?.fit(); requestAnimationFrame(() => requestAnimationFrame(() => site.classList.remove("still"))); const done = tool.getDocument().notes?.flatMap((n) => PLAN.filter((p) => idOf(p.n) === n.id && p.say === n.comment)) ?? []; if (!done.length) return;
    void site.offsetWidth; put(...done.map(whole)); follow(200);
  }
  addEventListener("resize", () => { clearTimeout(refits); refits = setTimeout(remake, 220); });

  // The places that reach into the tool, all here. Its handle has no way to open a note's box, the list or the notes' texts.
  const inside = {
    q: (s) => tool.host.shadowRoot.querySelector(s),
    open(n) { const i = (tool.getDocument().notes ?? []).findIndex((x) => x.id === idOf(n)); tool.host.shadowRoot.querySelectorAll(".badge")[i]?.click(); },
    blur: () => tool.host.shadowRoot.activeElement?.blur(),
    ink: (name) => tool.host.shadowRoot.querySelectorAll(".dock .swatch")[Object.keys(INKS).indexOf(name)],
    list(on) { if (!!inside.q(".list") !== on) { inside.q(".notes-list")?.click(); inside.blur(); } },
    /** The Live add-on says who left; when the demo is broken off, that is no news. */
    hush(any) { for (const ms of [0, 120, 400]) setTimeout(() => { const t = inside.q(".toast:not([hidden])"); if (t && (any || /^Mesa /.test(t.textContent))) [...t.querySelectorAll("button")].at(-1)?.click(); }, ms); },
    get text() { return inside.q(".show-text")?.getAttribute("aria-pressed") === "true"; },
  };
  // "Show note text" is the visitor's own setting, kept for the whole site. The demo turns it on and leaves what is kept as it was.
  const SETTINGS = "doodl-notes:settings"; let textWas, textMine = false;
  function text(on) {
    if (inside.text === on) return;
    let before; try { before = localStorage.getItem(SETTINGS); } catch {}
    inside.q(".show-text")?.click();
    try { if (before === null) localStorage.removeItem(SETTINGS); else if (before !== undefined) localStorage.setItem(SETTINGS, before); } catch {}
  }
  function textForShow(on) { textWas ??= inside.text; textMine = true; text(on); }
  /** Back at the first scene: the finished picture is what it was, with the texts on the clouds, unless the visitor has switched them or draws. */
  let textOwn = false; function whole3() { if (scene !== "draw" || !only3 || show || !tool || visited || kept) return; if (wall.stage?.x > 0.0006) return void setTimeout(whole3, 150); remake(); if (!textOwn) textForShow(true); }
  /** As the visitor had it, unless they switched it themselves since. */
  function textBack() { if (textMine) text(textWas); textMine = false; textWas = undefined; }

  /* ---------- 4 the show, in steps. Each can start on its own: it is given its page and its notes first. ---------- */
  const strip = $("steps"), buttons = [...strip.querySelectorAll("[data-step]")], told = $("told");
  const ABOUT = { draw: 4000, live: 3900, highlight: 4600, notes: 2200, text: 1100 }, TEMPO = 0.76; // (how much quicker than a real hand)
  function mark(name, past = []) { // the strip: what is on now
    const c = wall.steps.draw; if (name) c.run(SHOWS.indexOf(name), ABOUT[name]); else c.end(!past.length); // (no `past`: it was broken off)
  }
  const NOTES_BEFORE = { draw: 0, live: 1, highlight: 2, notes: 3, text: 3 }, SHOWS = ["draw", "live", "highlight", "notes", "text"];

  let only3 = false; // the three notes stand because the scroll went on, not because the show ended
  function start(steps, asked) {
    if (busyLive()) return host.notify("The demo does not play during a Live session."); // (its notes would go to the others)
    show?.stop(); if (tool.adding || tool.state !== "idle") tool.stopDrawing(); inside.list(false); textBack();
    const n = NOTES_BEFORE[steps[0]];
    only3 = false; if (asked) told.textContent = steps.length === SHOWS.length ? "Playing the demo" : `Playing: ${buttons.find((b) => b.dataset.step === steps[0]).textContent}`;
    if (calm) { // the end of the step, standing still
      const last = steps.at(-1), done = { draw: 1, live: 2 }[last] ?? 3; state(done, true); only(done); mark(steps.length === 1 ? last : "", steps); setTimeout(() => { if (last === "notes") inside.list(true); if (last === "text") textForShow(true); }, 80); return;
    }
    state(n, true); only(n); textForShow(false); show = play(steps);
  }

  function play(steps) {
    const OVER = "over", t0 = performance.now(); let gone = false, second, drop, joined = false, looking = false;
    const mouse = make("div", "gm"); mouse.innerHTML = '<svg viewBox="0 0 26 30" width="26" height="30"><path d="M3 2.4v21.2l5.7-5.2 3.5 8.3 4.3-1.8-3.5-8.2h7.6z" fill="#0b0b0c" stroke="#fff" stroke-width="1.9" stroke-linejoin="round"/></svg>';
    mouse.setAttribute("aria-hidden", "true"); document.body.append(mouse); const away = () => mouse.remove(), top0 = scrollY;
    // (Away from here by a link or the scrollbar: the show is over, too.)
    const scrolled = () => Math.abs(scrollY - top0) > 48 && stop(); addEventListener("scroll", scrolled, { passive: true });
    const awake = () => new Promise((ok) => { if (!document.hidden) return ok(); const f = () => { if (!document.hidden) { document.removeEventListener("visibilitychange", f); ok(); } }; document.addEventListener("visibilitychange", f); });
    const wait = async (ms) => { await new Promise((ok) => setTimeout(ok, ms * TEMPO)); await awake(); if (gone) throw new Error(OVER); };
    const frames = (ms, step) => new Promise((ok, no) => { let t = 0, was; const f = (n) => { if (gone) return no(new Error(OVER)); t += Math.min(50, n - (was ?? n)); was = n; const k = Math.min(1, t / (ms * TEMPO)); step(k); k < 1 ? requestAnimationFrame(f) : ok(); }; requestAnimationFrame(f); });
    const soft = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2), quiet = (p) => p.catch(() => undefined);

    /** A hand: where it is in the window, and how it shows itself and writes. */
    const hand = (x, y, draw, down, write) => {
      const h = { at: { x, y }, show: () => draw(h.at), down, write };
      h.glide = async (to, ms) => { const a = { ...h.at }, z = to(), d = Math.hypot(z.x - a.x, z.y - a.y), bow = Math.min(56, d * 0.11); await frames(ms ?? Math.min(820, 300 + d * 0.55), (k) => { const e = soft(k), p = to(); h.at = { x: a.x + (p.x - a.x) * e + Math.sin(e * Math.PI) * bow * 0.35, y: a.y + (p.y - a.y) * e - Math.sin(e * Math.PI) * bow }; h.show(); }); };
      h.press = async (el) => { await h.glide(() => { const r = el().getBoundingClientRect(); return { x: r.x + r.width * 0.52, y: r.y + r.height * 0.6 }; }); await wait(130); h.down(true); await wait(110); el().click(); inside.blur(); h.down(false); };
      return h;
    };
    const mine = hand(innerWidth * 0.62, innerHeight * 0.97, (p) => (mouse.style.transform = `translate(${p.x}px,${p.y}px)`), (on) => mouse.toggleAttribute("data-down", on), (n) => put(n));
    // The second one's pointer, name, disc and notes are the Live add-on's own; their moves come some twenty times a second.
    let toldAt = 0, wroteAt = 0;
    const hers = hand(innerWidth * 0.985, innerHeight * 0.3, (p) => { const t = performance.now(); if (t - toldAt > 45) { toldAt = t; second?.point(placeOf(p)); } }, (on) => on && second?.point(placeOf(hers.at), true), (n, last) => { const t = performance.now(); if (last || t - wroteAt > 45) { wroteAt = t; second?.write(n); } });

    async function comment(h, p, made) {
      await wait(130); h.down(true); await wait(80); h.down(false); inside.open(p.n); inside.blur(); await wait(240);
      for (let i = 1; i <= p.say.length; i++) { h.write(made(p.say.slice(0, i)), true); await wait(p.say[i - 1] === " " ? 42 : 20 + Math.random() * 26); }
      await wait(700); tool.stopDrawing(); inside.blur(); await wait(110);
    }
    async function draw(h, p) {
      const area = () => p.el.getBoundingClientRect(), on = (q) => { const o = area(), k = o.width / p.el.offsetWidth; return { x: o.x + q.x * k, y: o.y + q.y * k }; }; let made;
      if (p.words) { // the Highlight tool, on, and the words selected with it
        const t = p.el.firstElementChild.firstChild, r = document.createRange(), spot = (c) => { r.setStart(t, 0); r.setEnd(t, Math.max(1, c)); const q = r.getBoundingClientRect(); return { x: c ? q.right : q.left, y: q.y + q.height * 0.6 }; };
        tool.startHighlighting(); inside.blur(); await wait(120); await h.press(() => inside.ink("red")); await wait(140); await h.glide(() => spot(0)); await wait(260); h.down(true); light(p.color, spot(4)); const sel = getSelection(); let had = 0;
        await frames(220 + p.words.length * 42, (k) => { const c = Math.max(1, Math.round(p.words.length * k)); h.at = spot(c); h.show(); if (c !== had) { had = c; sel.setBaseAndExtent(t, 0, t, c); } });
        h.down(false); sel.removeAllRanges(); inside.ink("yellow")?.click(); tool.stopDrawing(); // (Highlight has its own yellow again)
         inside.blur(); made = (say) => note(p, { words: p.words, comment: say });
      } else {
        const path = p.box ? () => boxed(p) : p.path(), pts = [path(0)];
        await h.glide(() => on(pts[0])); await wait(90); h.down(true); const o = area(); light(p.color, { x: o.x + o.width / 2, y: o.y + o.height / 2 });
        await frames(p.ms, (k) => { let shape; if (p.box) { shape = boxed(p, soft(k)); h.at = on({ x: shape.x + shape.width, y: shape.y + shape.height }); } else { const q = path(k); pts.push(q); h.at = on(q); shape = pen(p.n, [...pts], p.color); } h.show(); if (k > 0.03) h.write(note(p, { shapes: [shape] })); });
        const shape = p.box ? boxed(p) : pen(p.n, [...pts], p.color); made = (say) => note(p, { shapes: [shape], comment: say }); h.down(false); h.show();
      }
      h.write(made(""), true); await comment(h, p, made); state(p.n); white(40);
    }
    const leaves = () => { if (!joined) return; joined = false; second.leave(); const d = drop; drop = undefined; setTimeout(() => { d?.(); stands = false; realLive(); }, 60); };

    const STEP = {
      async draw() { await draw(mine, PLAN[0]); await wait(1150); },
      async live() {
        const made = await local(); await fetchLive(); if (gone) throw new Error(OVER);
        if (made) { await unreal(); stands = true; second = made.secondPerson({ me: "Mira", name: "Mesa", color: 2, pressed: () => undefined }); drop = tool.use(second.addon); await second.join(); joined = true; }
        quiet(mine.glide(() => { const r = $("word").getBoundingClientRect(); return { x: r.right + 60, y: r.bottom + 34 }; }, 1300)); hers.show(); await wait(420);
        await draw(made ? hers : mine, PLAN[1]); await wait(480);
        quiet(hers.glide(() => { const r = $("win").getBoundingClientRect(); return { x: r.x + r.width * 0.6, y: r.y + r.height * 0.85 }; }, 900)); if (steps.length === 1) { await wait(900); leaves(); await wait(500); } else await wait(360);
      },
      async highlight() { await draw(mine, PLAN[2]); if (joined) { await wait(650); quiet(hers.glide(() => ({ x: innerWidth * 0.99, y: innerHeight * 0.5 }), 420)); await wait(420); leaves(); await wait(250); } else await wait(1300); },
      async notes() { await mine.press(() => inside.q(".notes-list")); looking = true; await wait(260); await mine.glide(() => { const r = (inside.q(".list .row:last-child") ?? inside.q(".dock")).getBoundingClientRect(); return { x: r.x + r.width * 0.72, y: r.y + r.height * 0.7 }; }, 700); await wait(850); await mine.press(() => inside.q(".list .close-list") ?? inside.q(".notes-list")); looking = false; await wait(160); },
      async text() { await mine.glide(() => { const r = inside.q(".show-text").getBoundingClientRect(); return { x: r.x + r.width * 0.52, y: r.y + r.height * 0.6 }; }); await wait(130); mine.down(true); await wait(110); only(3); textForShow(true); inside.blur(); mine.down(false); await wait(420); },
    };
    async function run() {
      await wait(steps[0] === "draw" ? 420 : 260); mine.show(); mouse.setAttribute("data-on", "");
      for (const [i, s] of steps.entries()) { mark(s, steps.slice(0, i)); await STEP[s](); }
      root.dataset.took = ((performance.now() - t0) / 1000).toFixed(1); root.dataset.played = steps.join(" ");
      mark("", steps); over(); if (steps.length > 1) setTimeout(() => show || scene !== "draw" || wall.story?.auto || host.notify("Your turn."), 260);
    }
    function over() { if (gone) return false; gone = true; show = undefined; removeEventListener("scroll", scrolled); mark(""); mouse.removeAttribute("data-on"); setTimeout(away, 450); white(150); leaves(); return true; }
    /** The visitor is there: it all goes at once, and the page is clean. */
    function stop() { if (!over()) return; getSelection()?.removeAllRanges(); if (tool.adding || tool.state === "viewing") tool.stopDrawing(); if (looking) inside.list(false); inside.hush(); clean(); }
    run().catch((e) => { if (e.message !== OVER) { console.error(e); stop(); } });
    return { stop };
  }
  /** None of the demo's notes, the page put right, the visitor's own setting. */
  function clean() { only(0); state(3); textBack(); }

  /** A place in the window as the Live add-on passes it on: how far into which child of the page. Here always the whole body. */
  function placeOf({ x, y }) { const o = document.body.getBoundingClientRect(), part = (v) => String(Math.round(clamp(v, 0, 1) * 1e5) / 1e5); return `${part((x - o.x) / o.width)}/${part((y - o.y) / o.height)}/`; }

  /* ---------- 5 the tool ---------- */
  let localOne; const local = () => (localOne ??= import("./local.js").catch(() => undefined));
  const load = (src, module) => new Promise((ok, no) => { const s = document.createElement("script"); if (module) s.type = "module"; else s.dataset.theme = "light"; s.src = src; s.onload = ok; s.onerror = no; document.body.append(s); });
  // The site's own Live add-on. It steps aside while the demo has a second person, and comes back after: so it is taken in once,
  // and put on and off from here. `open`: the visitor pressed Live while the demo had its own, and their press counts.
  let liveAddon, liveOff, stands = false; // `stands`: the demo's is in its place
  function fetchLive() { return (real ??= (async () => { const use = tool.use; tool.use = (addon) => { if (addon.name !== "live" || liveAddon) return use.call(tool, addon); liveAddon = addon; return () => undefined; }; try { await load("./tool/doodl-notes-live.js", true); } catch {} tool.use = use; })()); }
  async function realLive(open) {
    await fetchLive(); if (!liveAddon || liveOff || stands) return; let run;
    liveOff = tool.use(open ? { ...liveAddon, setup: (h) => liveAddon.setup(Object.create(h, { setButton: { value: (b) => { run = b?.run; h.setButton(b); } } })) } : liveAddon); if (open) run?.();
  }
  /** Is the visitor in a session of their own? Then the demo has no second person to add. */
  const busyLive = () => { try { return !!sessionStorage.getItem("doodl-notes:live"); } catch { return false; } };
  async function unreal() { await fetchLive(); liveOff?.(); liveOff = undefined; }

  let busy = false;
  function look() { // the tool tells of changed notes, but not of a session that starts or ends
    if (show) return; const on = tool.adding;
    if (on && !busy) { visited = true; if (scene === "draw") clean(); }
    if (on !== busy) { busy = on; if (busy) glow.dataset.hand = ""; else { delete glow.dataset.hand; white(400); } hear.busy.forEach((f) => f(busy)); }
  }
  function begin() {
    tool.use({ name: "wall", setup(h) {
      host = h; const own = () => h.getNotes().some((n) => !MINE.test(n.id)); kept = linked || inSession || own(); only(0);
      h.onNotes((c) => { const n = c.put.findLast((x) => !MINE.test(x.id)); if (n) { visited = true; light(colorOf(n)); } hear.notes.forEach((f) => f()); });
      const soon = (e) => { if (e.isTrusted) { if (e.type === "click" && e.composedPath().some((n) => n.classList?.contains("show-text"))) { textMine = false; textOwn = true; } setTimeout(look, 0); setTimeout(look, 130); } }; for (const t of ["click", "pointerup", "keyup"]) addEventListener(t, soon, true);
      // Whatever the visitor does ends the show, before it does what it does.
      const enough = (e) => { if (!e.isTrusted || !show || (e.type === "pointerdown" && e.target.closest?.("#ship"))) return; // (only taking the balloon somewhere ends it)
        const live = e.type === "pointerdown" && e.composedPath().some((n) => n.classList?.contains("addon")); show.stop(); told.textContent = ""; if (live) setTimeout(() => realLive(true), 80); };
      for (const t of ["pointerdown", "keydown", "wheel"]) addEventListener(t, enough, { capture: true, passive: true });
      addEventListener("pointermove", (e) => busy && tool.adding && shine({ x: e.clientX, y: e.clientY }), { capture: true, passive: true });
      addEventListener("keydown", (e) => { const c = Object.values(INKS)[+e.key - 1]; if (c && tool.state === "drawing" && !e.metaKey && !e.ctrlKey && !e.altKey) light(c); }, true);
    } });
    strip.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; wall.story?.play(); start(SHOWS.slice(SHOWS.indexOf(b.dataset.step)), true); });
    hear.ready.forEach((f) => f());
    if (kept) { wall.story?.take(); state(3, true); realLive(); if (linked) strangers(); return; }
    if (scene !== "draw") { state(3, true); fill(); realLive(); return; } // (the page was opened further down)
    realLive(); local(); if (calm) { state(3, true); only(3); setTimeout(() => textForShow(true), 80); } else start(SHOWS);
  }
  /** A share link from another page (the former demo page, say): what it marks is not here. The notes can still be read, in the list. */
  function strangers() { setTimeout(() => { if (inside.q(".note.lost")) { inside.list(true); host.notify("These notes were made on another page. You can read them in the list."); } }, 2700); }
  addEventListener("pagehide", () => { if (!tool) return; show?.stop(); stage([]); textBack(); tool.save(); });
  addEventListener("pageshow", (e) => { if (e.persisted && tool && !visited && !kept) state(3, true); });

  // The dock stands at the right edge, level with the window's middle. The tool starts in corners only (an option for the sides is on its
  // way), so it finds a place there as if a visitor had put it there, and nothing of it is left in the storage. Who has a place keeps it.
  /** The demo's notes belong to this one tab. The tool keeps notes for a path and takes over what another tab of the page has kept: so a second tab, with its own
      demo, would change or clear the finished picture here. What is kept is only what is the visitor's; to this tab's tool the demo's are given back with it. */
  function apart() {
    const KEEP = "doodl-notes:notes:", P = Storage.prototype, { getItem, setItem } = P; let last; const none = (o) => !Object.keys(o ?? {}).length, but = (o, own) => Object.fromEntries(Object.entries(o ?? {}).filter(([id]) => MINE.test(id) === own));
    const theirs = (text) => { const d = JSON.parse(text), notes = (d.notes ?? []).filter((n) => !MINE.test(n.id)), deleted = but(d.deleted, false); return !notes.length && none(deleted) && !d.unsupported?.length ? null : JSON.stringify({ ...d, notes, deleted: none(deleted) ? undefined : deleted }); };
    P.setItem = function (key, text) { if (this !== localStorage || !String(key).startsWith(KEEP)) return setItem.call(this, key, text); let kept = text; try { kept = theirs(text); } catch {} if (kept === null) this.removeItem(key); else setItem.call(this, key, kept); last = { key, text, kept }; };
    P.getItem = function (key) {
      const raw = getItem.call(this, key); if (this !== localStorage || !String(key).startsWith(KEEP)) return raw; if (last?.key === key && raw === last.kept) return last.text; if (raw === null) return raw;
      try { if (last?.key !== key) return theirs(raw); const d = JSON.parse(raw), m = JSON.parse(last.text), deleted = { ...but(d.deleted, false), ...but(m.deleted, true) }; return JSON.stringify({ ...d, notes: [...(d.notes ?? []).filter((n) => !MINE.test(n.id)), ...m.notes.filter((n) => MINE.test(n.id))], deleted: none(deleted) ? undefined : deleted }); } catch { return raw; }
    };
  }
  function besideTheWindow() {
    if (!mouseLike || innerWidth < 1100) return () => undefined; let had, kept = {};
    try { had = localStorage.getItem(SETTINGS); kept = JSON.parse(had ?? "{}") ?? {}; if (kept.dock) return () => undefined; const r = $("wall").getBoundingClientRect(), LONG = 386; /* (65 px wide while a note is added, 44 else) */ mine = Math.max(8, Math.round(innerHeight - (r.y + r.height / 2) - LONG / 2)); localStorage.setItem(SETTINGS, JSON.stringify({ ...kept, dock: { corner: "bottom-right", dx: Math.max(5, Math.round((root.clientWidth - r.right - 65) / 2) + 2), dy: Math.max(8, Math.round(innerHeight - (r.y + r.height / 2) - LONG / 2)), up: true } })); } catch { return () => undefined; }
    return () => { try { if (had === null) localStorage.removeItem(SETTINGS); else localStorage.setItem(SETTINGS, had); } catch {} };
  }
  /** The tool keeps a dock's distance from the corner; ours is meant from the window's middle. So after a resize it is shifted there, until
      somebody takes it by its grip: then the shift goes into its real place, and the place is theirs. */
  let mine; const level = () => { const d = mine !== undefined && tool && inside.q(".dock"); if (!d) return; if (tool.adding) { level.t = setTimeout(level, 300); return; } const px = /(-?[\d.]+)px/.exec(d.style.bottom)?.[1]; if (Math.abs(px - mine) > 1 || innerWidth < 1100) { d.style.translate = ""; return; } d.style.transition = "translate 0.35s cubic-bezier(0.22, 1, 0.36, 1)"; const r = $("wall").getBoundingClientRect(); d.style.translate = `0 ${Math.round(mine - Math.max(8, innerHeight - (r.y + r.height / 2) - d.offsetHeight / 2))}px`; setTimeout(() => (d.style.transition = ""), 420); };
  addEventListener("resize", () => { clearTimeout(level.t); level.t = setTimeout(level, 240); });
  addEventListener("pointerdown", (e) => { const d = mine !== undefined && tool && e.composedPath().includes(inside.q(".dock")) && inside.q(".dock"); if (!d || !d.style.translate || e.composedPath().some((n) => n.localName === "button" && !/grip|move|handle/.test(n.className))) return; const y = parseFloat(d.style.translate.split(" ")[1]) || 0; d.style.transition = "none"; d.style.translate = ""; d.style.bottom = d.style.bottom.replace(/-?[\d.]+px/, `${mine - y}px`); const old = mine; mine = undefined;
    addEventListener("pointerup", () => setTimeout(() => { d.style.transition = ""; let own; try { own = JSON.parse(localStorage.getItem(SETTINGS) ?? "{}")?.dock; } catch {} if (own) return; d.style.bottom = d.style.bottom.replace(/-?[\d.]+px/, `${old}px`); d.style.translate = `0 ${y}px`; mine = old; }, 60), { once: true, capture: true }); // (only pressed, not moved)
  }, true);
  let shown = 3; // (without the tool: how many notes stand)
  const putBack = wants ? besideTheWindow() : undefined;
  if (wants) apart(), load("./tool/doodl-notes.js").then(() => { putBack(); tool = window.doodlNotes; if (tool) begin(); }).catch((e) => { putBack(); if (e instanceof Error) console.error(e); root.classList.add("no-tool"); });
  else { root.classList.add("no-tool"); state(3, true); still(3); let after; addEventListener("DOMContentLoaded", () => mark(""));
    // (No tool on a phone: the marks come one after the other, as they would be drawn.)
    const roll = (i) => { clearTimeout(after); if (i >= SHOWS.length || calm) { state(3, calm); still(3); return mark("", calm ? [] : SHOWS); } const n = Math.min(3, i + 1), ms = i < 3 ? 1900 : 1100; wall.steps.draw.run(i, ms); if (i < 3) { state(n); still(n); } after = setTimeout(() => (scene === "draw" ? roll(i + 1) : (state(3, true), still(3), mark(""))), ms + 100); };
    wall.replay = () => { if (!calm) { state(0, true); still(0); } roll(0); }; strip.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { wall.story?.play(); roll(SHOWS.indexOf(b.dataset.step)); } }); addEventListener("load", () => setTimeout(() => wall.story?.auto && wall.replay(), 700)); addEventListener("resize", () => still(shown)); }
  /** Without the tool (a phone): the marks and their words, drawn once, as the tool would show them. */
  wall.remark = () => !wants && wall.stage?.marks(shown);
  function still(n) { shown = n; setTimeout(() => wall.stage?.marks(n), calm || n === 3 ? 60 : 1950); }

  /* ---------- for the scroll (stage.js) and the simulation (sim.js) ---------- */
  /** Not over what a visitor opened by a link, nor into a live session: the others would get these notes. */
  const mayPut = () => !linked && !busyLive();
  /** The page as the show leaves it, with its three notes: the scenes further down are about them. */
  function fill() { if (!tool || !host || only3 || !mayPut()) return; only3 = true; show?.stop(); textBack(); state(3, true); only(3); setTimeout(() => { wall.again?.(); hear.notes.forEach((f) => f()); }, 60); }
  /** Before the dock goes on its way: an open list or a note's box is closed. */
  Object.defineProperty(wall, "menu", { get: () => !!(tool && host && inside.q(".menu, .list, .comment")) }); // (something of the tool is open)
  wall.say = (text) => { if (tool && host && !tool.adding) host.notify(text); };
  wall.hush = () => { const on = !!show; show?.stop(); return on; }; if (wants) wall.replay = () => tool && start(SHOWS, true);
  wall.settle = () => { if (!tool) return; inside.list(false); if (tool.state === "viewing") tool.stopDrawing(); inside.hush(true); };
  function go(name) { if (scene === name) return; scene = name; if (name !== "draw") { show?.stop(); if (!tool) state(3, true); fill(); } else setTimeout(whole3, 60); board.dataset.sky = name === "live" ? "dusk" : name === "end" ? "night" : site.hasAttribute("data-dawn") ? "dawn" : "night"; }
  Object.defineProperties(wall, Object.getOwnPropertyDescriptors({ INKS, colorOf, calm, wants, clamp, go, mayPut, follow, local, plan: () => PLAN.map(whole), get tool() { return host && tool; }, get busy() { return busy; } }));

  // ── How one gets it: the script tag, or a package manager. Only the words change; every box keeps its place and size. ──
  for (const group of document.querySelectorAll(".get-group")) {
    const picks = [...group.querySelectorAll("[data-way]")], KEY = "doodl-site:install";
    // The pill stands behind the chosen one. It glides there; only the first time, and when the type has changed its widths, it is simply there.
    const pill = group.querySelector(".get-pill"), slide = () => { const on = picks.find((b) => b.getAttribute("aria-checked") === "true"); if (!pill || !on) return; const r = on.getBoundingClientRect(); pill.style.setProperty("--x", `${r.x - on.parentElement.getBoundingClientRect().x}px`); pill.style.setProperty("--w", `${r.width}px`); }, settle = () => { if (pill) { pill.dataset.still = ""; slide(); requestAnimationFrame(() => requestAnimationFrame(() => delete pill.dataset.still)); } };
    const pick = (way, keep) => { if (!picks.some((b) => b.dataset.way === way)) return; for (const b of picks) { const on = b.dataset.way === way; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; } for (const c of group.querySelectorAll("[data-code]")) c.toggleAttribute("data-on", c.dataset.code === way); const kind = way === "tag" ? "tag" : "package"; group.dataset.kind = kind; for (const p of group.querySelectorAll("[data-next]")) p.toggleAttribute("data-on", p.dataset.next === kind); group.querySelector(".get-codes").scrollLeft = 0; slide(); if (keep) try { localStorage.setItem(KEY, way); } catch {} };
    group.addEventListener("click", (e) => { const b = e.target.closest("[data-way]"); if (b) pick(b.dataset.way, true); });
    group.addEventListener("keydown", (e) => { const i = picks.indexOf(e.target), d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key], n = i < 0 ? undefined : d ? (i + d + picks.length) % picks.length : { Home: 0, End: picks.length - 1 }[e.key]; if (n === undefined) return; e.preventDefault(); pick(picks[n].dataset.way, true); picks[n].focus(); });
    try { pick(localStorage.getItem(KEY)); } catch {} settle(); addEventListener("resize", settle); document.fonts?.ready.then(settle);
    let back; const b = group.querySelector(".get-copy"); b.addEventListener("click", async () => {
      const code = group.querySelector("[data-code][data-on]"); let ok = true;
      try { await navigator.clipboard.writeText(code.textContent); } catch { const r = document.createRange(), q = getSelection(); r.selectNodeContents(code); q.removeAllRanges(); q.addRange(r); ok = document.execCommand("copy"); }
      told.textContent = ok ? `Copied ${code.dataset.code === "tag" ? "the script tag" : "the command"}` : "Copying was blocked"; b.toggleAttribute("data-done", ok); clearTimeout(back); back = setTimeout(() => { b.removeAttribute("data-done"); told.textContent = ""; }, 2600);
    });
  }
})();
