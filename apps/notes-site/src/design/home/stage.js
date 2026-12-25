// The scroll goes through one stage that stands still, and one window goes through seven scenes: the first screen; the page opened like
// a book (layers.js); the brief; the page rearranged; the window divided, and a link that goes from one half to the other (link.js); two
// people at once (sim.js); and closed again, at night. Everything here follows one number, a spring on the scroll: the way back is the way
// there, each scene ends exactly at its end, and nothing runs at rest.
// 1 the way · 2 the copies and the marks · 3 where everything stands · 4 the picture for each number · 5 by hand
(() => {
  const $ = (id) => document.getElementById(id), wall = window.wall, { calm, clamp, colorOf } = wall;
  const stage = $("stage"), box = $("wall"), live = $("live"), site = $("site"), space = $("space"), pull = $("pull"), layers = wall.layers;
  const part = (v, a, b) => clamp((v - a) / (b - a), 0, 1), mix = (a, b, k) => a + (b - a) * k, ease = (k) => k * k * (3 - 2 * k);

  /* ---------- 1 the way: one number; the scenes are its whole values ---------- */
  const NAMES = ["draw", "apart", "brief", "again", "link", "live", "end"], LAST = NAMES.length - 1, FRONT = -4, WAY = JSON.parse($("track").dataset.way); // in hundredths of the stage's height
  // Four springs: the scroll, the angle of the layers, the rearranged page (its button), and the dock on its way into Mira's window.
  const at = { x: 0, v: 0, to: 0 }, yaw = { x: FRONT, v: 0, to: FRONT }, moved = { x: 1, v: 0, to: 1 }, dock = { x: 0, v: 0, to: 0 };
  let held = false, W = 0, H = 0, pad = 0, raf = 0, last = 0, raw = 0, idle, scene = "", shown = "", light = "", playing = "", tall = false, freed = false, fresh = true;
  function size() {
    pad = parseFloat(getComputedStyle($("win")).paddingLeft); W = box.clientWidth - 2 * pad; H = box.clientHeight - 2 * pad; tall = box.clientWidth < box.clientHeight * 1.25; box.toggleAttribute("data-tall", tall);
    box.style.setProperty("--w0", `${W}px`); box.style.setProperty("--h0", `${H}px`); box.style.setProperty("--bar-all", `${bar()}px`); space.style.left = space.style.top = `${pad}px`; for (const [k, v] of [["--wt", box.offsetTop], ["--wh", box.clientHeight]]) stage.style.setProperty(k, `${v}px`); places3();
  }
  const bar = () => Math.round(clamp(box.clientHeight * 0.075, 26, 40));
  const places = [[0.02, 0.4], [0.4, 0.7], [0.7, 1]];
  const way = () => { const v = (scrollY / stage.clientHeight) * 100; return WAY.reduce((n, w) => n + part(v, ...w), 0); };
  /** The scroll leads. Where it rests between two scenes, the picture goes on to the nearer one by itself, and the page is not
      scrolled for it; when the scroll goes on, the picture takes it up in the direction it goes. */
  // On a phone the scenes have rooms of their own: text, button or card, and the window stand together. There are three sizes of the window:
  // for the first screen, for the scenes, and for the end. Between two of them it fades out in the one and in again in the other.
  const phone = matchMedia("(max-width: 640px) and (min-height: 540px)"), roomOf = (n) => (n <= 0 ? "first" : n >= LAST ? "last" : "mid"); let room = "", moving;
  function need(name) { // how high a scene's text is, with its button or card
    const t = document.querySelector(`[data-text="${name}"]`), act = document.querySelector(`[data-foot="${name}"]`) ?? (/draw|end/.test(name) ? document.querySelector(".get-group") : null), tall = (e) => [...e.children].reduce((n, c) => n + (c.offsetHeight ? c.offsetHeight + parseFloat(getComputedStyle(c).marginTop) : 0), 0), side = t.querySelector(".side");
    return tall(t.firstElementChild) + (side?.offsetHeight ? tall(side) + 10 : 0) + (act ? act.offsetHeight + 16 : 0);
  }
  function furnish(r) {
    room = r; if (!r) { delete stage.dataset.room; stage.style.removeProperty("--band"); } else { stage.dataset.room = r; stage.style.setProperty("--band", `${Math.ceil(r === "mid" ? Math.max(...NAMES.slice(1, -1).map(need)) : need(r === "first" ? "draw" : "end"))}px`); }
    size(); wall.refit?.(); places3(); if (shown && shown !== "flat") copy(); else wall.remark?.();
  }
  function move(r) {
    if (moving) return; cancelAnimationFrame(raf); raf = last = 0; box.dataset.leap = ""; for (const e of document.querySelectorAll(".band [data-on], .strip[data-on]")) if (!e.closest(".get-card") && !e.closest(".play")) { e.removeAttribute("data-on"); e.inert = true; }
    moving = setTimeout(() => { moving = undefined; scene = ""; furnish(roomOf(Math.round(at.to))); paint(); delete box.dataset.leap; goal(); }, 280);
  }
  function look(event) {
    const was = raw; raw = way(); const dir = Math.sign(raw - was); clearTimeout(idle); if (held) { at.to = raw; return goal(); } // (the balloon of the tracker is in a hand)
   
    if (!event) at.to = Math.round(raw); else if (dir) at.to = dir > 0 ? Math.max(raw, at.to) : Math.min(raw, at.to);
    idle = setTimeout(rest, 170); goal();
  }
  function rest() { at.to = Math.round(raw); goal(); }
  function goal() {
    if (calm) at.to = Math.round(raw);
    const near = Math.round(at.to), to = wall.busy && (near === 1 || near === 2) ? 0 : wall.busy && near === 4 ? 3 : at.to, name = NAMES[Math.round(to)]; at.goal = to; if (near !== 3) moved.to = 1;
    if (moving) return; const r = phone.matches ? roomOf(near) : ""; if (r !== room) { if (fresh || calm || !r || !room) { scene = ""; furnish(r); } else return move(r); }
    if (wall.dock?.held && dock.x < 0.02) freed = true; if (near !== 5 && !wall.dock?.held) freed = false;
    dock.to = freed || wall.busy ? 0 : to <= 5 ? part(to, 4.1, 5) : 1 - part(to, 5, 5.9);
    if (name !== scene) scenery(name);
    wall.go(to > 0 || at.x > 0.001 ? (name === "draw" ? "apart" : name) : "draw");
    // (A long way at once, by a link or the End key: the picture is not run through it, it fades from one to the other.)
    if (fresh) { fresh = false; Object.assign(at, { x: to, v: 0 }); Object.assign(dock, { x: dock.to, v: 0 }); } else if (Math.abs(to - at.x) > 1.6 && !calm && !held) return leap();
    wake();
  }
  /** The words, the steps and the one thing to do of a scene. What belongs to another can't be reached at all. */
  function scenery(name) {
    scene = name; for (const k of ["text", "strip", "foot", "get"]) for (const e of document.querySelectorAll(`[data-${k}]`)) { const on = e.dataset[k].split(" ").includes(name); e.toggleAttribute("data-on", on); e.inert = !on; }
    if (name !== "apart") layers.only(""); wall.follow(700); wall.hear.scene?.forEach((f) => f(name, NAMES.indexOf(name)));
  }
  let leaping; function leap() {
    if (leaping) return; box.dataset.leap = ""; cancelAnimationFrame(raf); raf = last = 0; leaping = setTimeout(() => { leaping = undefined; for (const s of [at, moved, dock]) Object.assign(s, { x: s === at ? at.goal : s.to, v: 0 }); paint(); delete box.dataset.leap; wake(); }, 190);
  }
  function wake() { if (leaping || moving) return; if (calm) { at.x = at.goal; for (const s of [yaw, moved, dock]) s.x = s.to; paint(); } else raf ||= requestAnimationFrame(tick); }
  /** Where the scroll stands for a scene. */
  const place = (n) => (n <= 0 ? 0 : n >= WAY.length ? (WAY.at(-1)[1] / 100) * stage.clientHeight : ((WAY[n - 1][1] + 5) / 100) * stage.clientHeight);
  // Springs that never run past their end: they are damped so that they only arrive.
  function tick(t) {
    let dt = last ? Math.min((t - last) / 1000, 0.05) : 1 / 60, busy = true; last = t;
    for (; dt > 1e-6; dt -= 1 / 240) { busy = false; const h = Math.min(dt, 1 / 240); for (const [s, to, k, fine] of [[at, at.goal, 110, 0.0005], [yaw, yaw.to, 160, 0.02], [moved, moved.to, 210, 0.0005], [dock, dock.to, 42, 0.004]]) { s.v += (k * (to - s.x) - 2.05 * Math.sqrt(k) * s.v) * h; s.x += s.v * h; if (Math.abs(to - s.x) < fine && Math.abs(s.v) < fine * 20) { s.x = to; s.v = 0; } else busy = true; } }
    paint(); if (busy) raf = requestAnimationFrame(tick); else { raf = last = 0; if (at.x === 0) wall.go("draw"); }
  }

  /* ---------- 2 the copies and the marks ---------- */
  const rules = new CSSStyleSheet(); rules.replaceSync($("site-css").textContent + ":host{display:block}");
  // Copies live in shadow roots: the tool looks for its notes in the page's own words, and finds them once.
  const shadow = (e) => { const s = e.attachShadow({ mode: "open" }); s.adoptedStyleSheets = [rules]; return s; };
  const cuts = ["cut", "cut-a", "cut-b"].map((id) => shadow($(id)));
  const clone = (cls) => { const c = site.cloneNode(true); c.querySelectorAll(".pinned").forEach((e) => e.remove()); c.className = `site ${cls ?? ""}`; c.removeAttribute("role"); return c; };
  const trace = (s) => {
    if (s.type === "freehand") { const p = s.points; let d = `M${p[0].x} ${p[0].y}`; for (let i = 1; i < p.length; i++) { const a = p[i], b = p[i + 1]; d += b && s.pathMode !== "linear" ? `Q${a.x} ${a.y} ${(a.x + b.x) / 2} ${(a.y + b.y) / 2}` : `L${a.x} ${a.y}`; } return d + (s.closed ? "Z" : ""); }
    if (s.type === "rect") return `M${s.x} ${s.y}h${s.width}v${s.height}h${-s.width}Z`;
    if (s.type === "ellipse") return `M${s.cx - s.rx} ${s.cy}a${s.rx} ${s.ry} 0 1 0 ${2 * s.rx} 0a${s.rx} ${s.ry} 0 1 0 ${-2 * s.rx} 0Z`;
    return "";
  };
  const wordsIn = (el, words) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), all = []; let text = ""; for (let n; (n = w.nextNode()); ) { all.push([n, text.length]); text += n.data; } const from = text.indexOf(words); if (from < 0) return; const r = document.createRange(), at = (i) => { const [n, o] = all.findLast(([, o]) => o <= i); return [n, i - o]; }; r.setStart(...at(from)); const [n, o] = at(from + words.length - 1); r.setEnd(n, o + 1); return r; };
  const notes = () => (wall.tool && wall.mayPut() ? wall.tool.getDocument().notes ?? [] : wall.plan());
  /** Where a mark hangs in a copy of the page: by which element, and in that element's own px. */
  function own(el, n, b) {
    let e = el; while (!(e instanceof HTMLElement)) e = e.parentElement; const path = []; for (let p = e; p !== site; p = p.parentElement) path.unshift([...p.parentElement.children].indexOf(p));
    const h = e.getBoundingClientRect(), inv = e.offsetWidth / (h.width || 1); return { path, inv, lx: (b.x - h.x) * inv, ly: (b.y - h.y) * inv, lk: ((clamp(b.width / n.target.box.width, 0.5, 2) || 1) * inv), hx: h.x, hy: h.y };
  }
  /** Every mark, hung into a copy: from then on it goes where its element goes. */
  function pin(root, seen) {
    root.querySelectorAll(".pinned").forEach((e) => e.remove());
    for (const m of seen) {
      let e = root; for (const i of m.path) e = e?.children[i]; if (!e) continue; const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), c = m.inv, X = m.rect ? (m.rect.x - m.hx) * c : m.lx, Y = m.rect ? (m.rect.y - m.hy) * c : m.ly, few = W <= 470, line = few && !m.rect && m.ds.length === 1 && !/Z$/.test(m.ds[0]), px = X + (m.rect ? (few ? m.rect.width * c + 2 : 0) : (m.x - m.ax) * c), py = Y + (m.rect ? 0 : (m.y - m.ay) * c); // (on a phone the numbers stand where neither a word nor the arrow's head is)
      s.setAttribute("class", "pinned");
      s.innerHTML = `${m.rect ? `<rect x="${X}" y="${Y}" width="${m.rect.width * c}" height="${m.rect.height * c}" fill="${m.color}" fill-opacity=".4"/>` : `<g transform="translate(${X} ${Y}) scale(${m.lk})" stroke="${m.color}">${m.ds.map((d) => `<path d="${d}" stroke-width="${m.width}"/>`).join("")}</g>`}<g transform="translate(${px} ${py})"><g class="pin"><g transform="scale(${c})${line ? " translate(-3 -5)" : ""}"><circle r="${few ? 8 : 9}" fill="${m.color}"/><text y="4" fill="${layers.inkOn(m.color)}">${m.i + 1}</text></g></g></g>`; e.append(s);
    }
  }
  // A note can come from storage, a link or a session, and its mark goes into markup here (and in layers.js): only a shape
  // whose places and width are numbers is drawn. (Its colour is checked in colorOf.)
  const PLACE = { rect: ["x", "y", "width", "height"], ellipse: ["cx", "cy", "rx", "ry"] }, numbers = (o, keys) => keys.every((k) => Number.isFinite(o?.[k]));
  const sound = (s) => (s.style?.strokeWidth === undefined || Number.isFinite(s.style.strokeWidth)) && (Object.hasOwn(PLACE, s.type) ? numbers(s, PLACE[s.type]) : Array.isArray(s.points) && s.points.length > 0 && s.points.every((p) => numbers(p, ["x", "y"])));
  /** What each note looks like on the page, and the point its thread goes through (its middle; for a line, where the pen began), in the page's own px. The page is laid flat to be measured; nobody sees it. */
  function measure(list) {
    live.style.scale = "none"; const o = live.getBoundingClientRect(), found = [];
    list.forEach((n, i) => {
      const css = n.target.selectors.find((s) => s.type === "CssSelector")?.value; let el; try { el = document.querySelector(css); } catch {}
      if (!el || !live.contains(el) || (n.kind !== "highlight" && !n.shapes.every(sound))) return; const b = el.getBoundingClientRect(), k = clamp(b.width / n.target.box.width, 0.5, 2) || 1, m = { i, color: colorOf(n), say: n.comment, air: !!el.closest(".balloon"), k }; Object.assign(m, own(el, n, b));
      if (n.kind === "highlight") { const r = wordsIn(el, n.words ?? ""); if (!r) return; const q = r.getBoundingClientRect(); Object.assign(m, { rect: q, x: q.x - o.x, y: q.y - o.y, cx: q.x - o.x + q.width / 2, cy: q.y - o.y + q.height / 2 }); }
      else { const pts = n.shapes.flatMap((s) => s.points ?? [{ x: s.x ?? s.cx - s.rx, y: s.y ?? s.cy - s.ry }, { x: s.x === undefined ? s.cx + s.rx : s.x + s.width, y: s.y === undefined ? s.cy + s.ry : s.y + s.height }]); if (!pts.length) return; const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), l = b.x - o.x + Math.min(...xs) * k, t = b.y - o.y + Math.min(...ys) * k; Object.assign(m, { ds: n.shapes.map(trace), ax: b.x - o.x, ay: b.y - o.y, width: n.shapes[0]?.style?.strokeWidth ?? 3, x: l, y: t, cx: (l + b.x - o.x + Math.max(...xs) * k) / 2, cy: (t + b.y - o.y + Math.max(...ys) * k) / 2 }); { const y = Math.min(...ys), at = n.shapes[0].type === "freehand" ? pts.filter((p) => p.y < y + 3) : [{ x: (Math.min(...xs) + Math.max(...xs)) / 2 }]; m.tx = b.x - o.x + (at.reduce((q, p) => q + p.x, 0) / at.length) * k; m.ty = t; if (n.shapes[0].type === "freehand" && !n.shapes[0].closed) { const mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (y + Math.max(...ys)) / 2, c = pts.reduce((q, p) => (Math.hypot(p.x - mx, p.y - my) < Math.hypot(q.x - mx, q.y - my) ? p : q)); m.tx = b.x - o.x + c.x * k; m.ty = b.y - o.y + c.y * k; } } // (where its word's line ends: at a calm point of the stroke)
        const f = n.shapes.length === 1 && n.shapes[0].type === "freehand" && !n.shapes[0].closed && n.shapes[0].points[0]; if (f) { m.cx = b.x - o.x + f.x * k; m.cy = b.y - o.y + f.y * k; } }
      found.push(m);
    });
    live.style.scale = ""; return found;
  }
  let seen = [];
  function copy() { size(); live.style.setProperty("scale", "none"); stand(site, HOME()); live.style.scale = ""; seen = measure(notes()); layers.fill(seen, clone, W, H, shadow); for (const s of cuts) { const c = clone(`lit${calm ? " still" : ""}`); s.replaceChildren(c); pin(c, seen); for (const k of ["one", "two"]) { const b = c.querySelector(".balloon").cloneNode(true); b.className = `pale ${k}`; b.removeAttribute("id"); b.querySelectorAll(".pinned").forEach((e) => e.remove()); c.append(b); } } light = ""; }

  /* ---------- 3 where everything stands: the page as it was, rearranged, in one half of the window, and at the end ---------- */
  let P = {}, last3 = new WeakMap();
  /** All in the px of the box. `c`: the clouds that carry the texts of the notes, and the fourth. `bx`: the balloon's middle. */
  function places3() {
    if (!W || !H) return; const sk = H / 444, k = W <= 760 ? Math.min(W / 800, H / 420) : Math.min(W / 1242, H / 444), num = (n) => parseFloat(site.style.getPropertyValue(n)) || 0, hw = $("win-a").offsetWidth - 2 * pad, x = (a) => 0.62 * W + (a - 770) * sk, head = 410 * k, off = W - hw;
    const home = { bx: 0.62 * W, by: 0, bs: 1, tx: 0, ts: 1, ty: 0, su: 1, e: 0, c: [[x(1076 + num("--c1x")), (90 + num("--c1y")) * sk], [x(574 + num("--c2x")), 232 * sk], [x(535 + num("--c3x")), (238 + num("--c3y")) * sk], [x(1112 + num("--c4x")), 264 * sk]] };
    // (In a narrow window the balloon goes right to the edge, and the words begin after its arrow.)
    const thin = W <= 760, wide = 1.79 * 121.6 * Math.min((1.03 * H) / 444, (W <= 420 ? 0.00149 : 0.00125) * W), left = wide / 2 + 12 + 0.006 * W;
    const again = { ...home, bx: thin ? left : 0.2834 * W, tx: thin ? left + 0.9725 * wide + 6 + 0.022 * W - 34 * k : Math.min(0.5233 * W, W - 34 * k - head - 0.02 * W), c: [[0.925 * W, 0.17 * H], [0.09 * W, 0.62 * H], [0.004 * W, 0.27 * H], [1.2 * W, 0.4 * H]] };
    const half = (o) => { const bx = 0.665 * hw, bs = Math.min(0.78, (hw - bx - 13) / (218 * sk)), ts = Math.min(1, Math.max(0.42, (bx - 112 * sk * bs - 16 - 34 * k) / head)); return { bx: bx + o, by: bar() * 0.75 + (thin ? 0.11 * H : 0), bs, tx: o, ts, ty: 148 * k * (ts - 1) + bar() * 0.35 - (hw < 230 ? 68 * k : 0), su: hw < 230 ? 0 : 1, hy: bar() * 0.6, e: 0, c: [[o + 1.4 * hw, 0], [o - 0.6 * hw, 0.5 * H], [o + 1.6 * hw, 0.4 * H], [o + 1.5 * hw, 0.6 * H]].map((c, i) => (o ? [c[0] + (i === 1 ? -hw : 0), c[1]] : [c[0] + (i === 1 ? 0 : 0.8 * hw), c[1]])) }; };
    P = { home, again, a: half(0), b: half(off), end: { ...home, by: -1.45 * H, e: 1, c: [home.c[0], home.c[1], home.c[2], [x(1096), 214 * sk]] }, sk };
    if (tall) P.a = P.b = undefined; const up = limits.classList.contains("flat") ? 0 : Math.max(0, (limits.offsetHeight + 0.034 * H + 20) / sk - 38); P.up = up; for (const e of [site, ...pages()]) e?.style.setProperty("--raise", up.toFixed(1));
  }
  /** One window over the other, on a phone: under its bar the page has only two thirds of the height, so what flies there gets smaller, with room for its marks, and the page's name goes (the address says it). */
  function low(el, k) {
    const h = $("win-a").offsetHeight - 2 * pad, sk = Math.min((1.03 * h) / 444, 0.00149 * W), y = Math.max(0.055 * h, 26), foot = y + 217 * sk, head = y - 3 * sk, b = bar(), bs = Math.min(1, (h - b - 18) / (423 * sk)), by = b + 13 - (foot - (foot - head) * bs);
    for (const [n, v] of [["--bs", mix(1, bs, k).toFixed(4)], ["--by", `${(by * k).toFixed(2)}px`], ["--hy", `${(0.36 * b * k).toFixed(2)}px`], ["--ty", `${(0.36 * b * k).toFixed(2)}px`], ["--nm", (1 - k).toFixed(3)]]) el.style.setProperty(n, v);
  }
  const HOME = () => (P.home ?? (places3(), P.home)), between = (a, b, k) => (k <= 0 ? a : k >= 1 ? b : Object.fromEntries(Object.keys(a).map((n) => [n, n === "c" ? a.c.map((p, i) => [mix(p[0], b.c[i][0], k), mix(p[1], b.c[i][1], k)]) : mix(a[n] ?? 0, b[n] ?? 0, k)])));
  /** Puts a page (the real one or a copy) there. The land goes with the balloon; the clouds go their own way. */
  function stand(el, p) {
    if (!el || !p) return; const ax = p.bx - P.home.bx, v = { "--ax": `${ax.toFixed(2)}px`, "--by": `${p.by.toFixed(2)}px`, "--bs": p.bs.toFixed(4), "--tx": `${p.tx.toFixed(2)}px`, "--ts": p.ts.toFixed(4), "--ty": `${p.ty.toFixed(2)}px`, "--su": (p.su ?? 1).toFixed(3), "--hy": `${(p.hy ?? 0).toFixed(2)}px`, "--e": p.e.toFixed(4) };
    p.c.forEach(([x, y], i) => { const [hx, hy] = P.home.c[i]; v[`--k${i + 1}x`] = ((x - hx - ax) / P.sk).toFixed(2); v[`--k${i + 1}y`] = ((y - hy) / P.sk).toFixed(2); });
    const key = JSON.stringify(v); if (last3.get(el) === key) return false; last3.set(el, key); for (const n in v) el.style.setProperty(n, v[n]); return true;
  }

  /* ---------- 4 the picture for each number ---------- */
  const sheet = $("sheet"), limits = $("limits"), frost = $("frost"), field = $("win-b").querySelector(".st-bar span"), pages = () => cuts.map((s) => s.firstElementChild);
  let sentTo = null, clear4 = false, clear5 = false, wipe = 0;
  /** What stands in the address field of the second window: a home address, a link, or nothing yet. */
let leaves; function address(text) {
    if (text === sentTo) return; sentTo = text; clearTimeout(leaves); const old = field.querySelector("mark"), i = text.indexOf("/#");
    const set = () => { field.toggleAttribute("data-empty", !text); field.textContent = i < 0 ? text : text.slice(0, i); if (i >= 0) { const m = document.createElement("mark"); m.textContent = text.slice(i); field.append(m); } };
    // As the real tool does it: it takes its part off the address as soon as it stands on the page.
    if (old && text && i < 0 && !calm) { old.dataset.gone = ""; leaves = setTimeout(set, 480); } else set();
  }
  function paint() {
    const x = at.x, flat = x < 0.0006 || (x >= 2.42 && x <= 3.0005), state = flat ? "flat" : x < 2.42 ? "apart" : "cut", m = ease(part(x, 2.42, 2.92)) * moved.x;
    if (!P.home) places3(); if (x <= 3.0005 && stand(site, between(P.home, P.again, x < 2.42 ? 0 : m)) && x >= 2.42) wall.follow(140);
    if (state !== shown) { // the live page, its layers, or its picture: they look the same in the moment they change places
      if (shown === "flat" || (!shown && state !== "flat")) { copy(); if (x > 2.42 && x <= 3.0005) stand(site, between(P.home, P.again, m)); } shown = state; box.toggleAttribute("data-flat", state === "flat"); box.toggleAttribute("data-apart", state === "apart"); live.classList.toggle("live-flat", flat);
    }
    // the layers open, and close again for the brief
    const q = x <= 1 ? clamp(x, 0, 1) : 1 - part(x, 1.05, 1.62), into = ease(part(x, 1, 1.72)), b = ease(part(x, 1.12, 1.95)), gone2 = ease(part(x, 2, 2.42));
    if (state === "apart") { const [hx, hy] = layers.paint(q, yaw.x, into, wall.brief?.spots); pull.style.transform = `translate(${(pad + hx).toFixed(1)}px,${(pad + hy).toFixed(1)}px)`; const a = Math.round(yaw.x); pull.setAttribute("aria-valuenow", a); pull.setAttribute("aria-valuetext", `${a} degrees`); }
    const ready = state === "apart" && Math.abs(x - 1) < 0.07; pull.toggleAttribute("data-on", ready); pull.tabIndex = ready ? 0 : -1;
    if (x < 1.6 && !layers.lone) { const i = x <= places[0][0] ? -1 : x >= 0.995 ? 3 : places.findIndex((q) => x < q[1]); wall.steps.apart.set(i, i < 0 || i > 2 ? 0 : part(x, ...places[i])); }
    // the brief: the sheet comes up in front of the page, and sinks back
    const s2 = x > 1.05 && x < 2.42 ? b * (1 - gone2) : 0; sheet.style.visibility = s2 > 0.001 ? "visible" : "hidden"; sheet.style.opacity = Math.min(1, s2 * 1.8); sheet.style.transform = `translateY(${(((1 - b) * 0.09 + gone2 * 0.07) * H).toFixed(1)}px) scale(${(0.93 + 0.07 * b - 0.05 * gone2).toFixed(4)})`; sheet.style.setProperty("--told", part(x, 1.66, 1.9).toFixed(3));
    // The window divides: a slit opens in its middle and lays the two halves bare, rims and corners and all. At the end it closes the same way.
    const late = x > 4.5, t = late ? 1 - part(x, 5.42, 6) : part(x, 3, 3.6), two = t > 0.0005, w = box.clientWidth, h = box.clientHeight, half = $("win-a")[tall ? "offsetHeight" : "offsetWidth"], c = (tall ? h : w) / 2, gone = t >= (tall ? 0.98 : 0.7); box.toggleAttribute("data-two", two); box.toggleAttribute("data-parted", gone);
    if (two && !gone) {
      const o = 14, z = tall ? ease(part(t, 0, 0.98)) * (c + o) : ease(part(t, 0, 0.7)) * (18 + pad * 4.4), P2 = tall ? `polygon(${-o}px ${-o}px,${w + o}px ${-o}px,${w + o}px ${c - z}px,${-o}px ${c - z}px,${-o}px ${-o}px,${-o}px ${h + o}px,${w + o}px ${h + o}px,${w + o}px ${c + z}px,${-o}px ${c + z}px,${-o}px ${h + o}px)` : `polygon(${-o}px ${-o}px,${c - z}px ${-o}px,${c - z}px ${h + o}px,${-o}px ${h + o}px,${-o}px ${-o}px,${c + z}px ${-o}px,${w + o}px ${-o}px,${w + o}px ${h + o}px,${c + z}px ${h + o}px,${c + z}px ${-o}px)`;
      $("win").style.clipPath = P2; $("win-a").style.clipPath = tall ? `inset(${c - z}px ${-o}px ${-o}px ${-o}px)` : `inset(${-o}px ${-o}px ${-o}px ${c - z}px)`; $("win-b").style.clipPath = tall ? `inset(${-o}px ${-o}px ${half - (z - (c - half))}px ${-o}px)` : `inset(${-o}px ${half - (z - (c - half))}px ${-o}px ${-o}px)`;
    } else for (const id of ["win", "win-a", "win-b"]) $(id).style.clipPath = "";
    const open = ease(part(t, tall ? 0.5 : 0.72, 1)); box.style.setProperty("--open", open.toFixed(3)); box.style.setProperty("--bar", `${(bar() * open).toFixed(2)}px`);
    // The pages in the halves: each moves over until it is a whole page of its own; and at the end they are the two halves of one night.
    if (state === "cut") {
      const [one, a, b2] = pages(), e = ease(part(x, 5, 5.42)), n = ease(part(x, 3.42, 4)); stand(one, late ? P.end : P.again);
      if (tall) for (const p of [a, b2]) { p.style.setProperty("--e", e); low(p, open); } else { stand(a, late ? between(P.a, P.end, e) : between(P.again, P.a, n)); stand(b2, late ? between(P.b, P.end, e) : between(P.again, P.b, n)); }
      const now = x < 4.3 ? "dawn" : x < 5.12 ? "dusk" : "night"; if (now !== light) { light = now; for (const p of [one, a, b2]) { p.toggleAttribute("data-dawn", now === "dawn" && site.hasAttribute("data-dawn")); p.toggleAttribute("data-dusk", now === "dusk"); p.toggleAttribute("data-pair", now !== "dawn" && site.hasAttribute("data-dawn")); } }
      for (const p of [one, a, b2]) { p.style.setProperty("--say", (1 - part(x, 4.46, 4.7)).toFixed(3)); p.style.setProperty("--fly", x > 4.95 ? 0 : 1); }
      const marks = 1 - part(x, 4.02, 4.3); one.style.setProperty("--seen", late ? 0 : 1); a.style.setProperty("--seen", marks); b2.style.setProperty("--seen", x < 3.5 ? 1 : x < 4.5 && clear4 ? marks * unfolded : 0); b2.style.setProperty("--unf", x < 3.5 || !clear4 ? 1 : unfolded);
    }
    // The frost on the second window: nobody sees a page there before its address is opened.
    if (x < 3.02) { clear4 = false; wipe = 0; unfolded = 0; } if (x < 4.02 || x > 5.36) clear5 = false; if (x >= 4.36 && playing !== "live" && !clear5) wipe = 0; if (x < 4.36 && x > 3.9 && clear4) wipe = 1;
    const ice = x < 4.0005 ? (clear4 ? 1 : part(x, 3.02, 3.4)) : late || x >= 4.0005 ? (x > 5 ? 1 - part(x, 5, 5.3) : clear5 ? 1 : part(x, 4.02, 4.34)) : 0, w1 = x < 4.0005 ? wipe : clear5 || (x === 5 && wipe) ? wipe : 0;
    frost.style.opacity = ice.toFixed(3); frost.style.visibility = ice > 0.001 && w1 < 1 && two ? "visible" : "hidden"; frost.style.setProperty("--w", w1.toFixed(4)); frost.style.setProperty("--eve", part(x, 4.02, 4.34).toFixed(3));
    if (x >= 3 && x < 4.34) address(clear4 || wall.linkSent ? wall.linkSent || "" : ""); else if (x >= 4.34 && playing !== "live" && !clear5) address("");
    box.style.setProperty("--pane", (x > 5 ? 1 - part(x, 5, 5.32) : part(x, 4.68, 4.95)).toFixed(3)); box.toggleAttribute("data-way", x !== 5); wall.link?.fade(x < 3.98 ? 0 : 1 - part(x, 4, 4.25));
    // the end: what the tool doesn't do, small on the hill; the next balloon is the visitor's own
    const last1 = part(x, 5.86, 6); limits.style.opacity = last1 * (wall.aside ?? 1); limits.style.visibility = last1 * (wall.aside ?? 1) > 0 ? "visible" : "hidden"; limits.inert = x !== LAST; wall.end?.(last1, { sk: P.sk, x: pad + (room === "last" ? 0.735 : 0.62) * W, y: pad, hill: (402 - P.up) * P.sk });
    const there = !held && x === at.goal && Number.isInteger(x) && (x !== 5 || ((dock.x === 1 || !wall.tool || calm) && !freed && !wall.busy)) ? NAMES[x] : ""; if (there !== playing) { const was = playing; playing = there; if (was === "link") wall.link?.leave(); if (was === "live") { wall.sim?.leave(); } if (there === "link") { const done = clear4; wall.link?.enter(done); } if (there === "live") wall.sim?.enter(clear5); if (there === "end") wall.end?.(1, undefined, true); }
    carry(x); if (x > 3.5 && x < 4.6) wall.sim?.prepare(); if (x <= 4.6 || x >= 5.32) wall.sim?.clear(x);
    wall.track?.(x);
  }
  let unfolded = 0, taken = false;
  /** The dock on its way: a picture of it is made when it sets out, and dropped when it is home. */
  function carry(x) {
    const d = wall.dock; if (!d || !wall.tool || calm) { if (d && wall.tool && calm) d.fade?.(x === 5); return; }
    // (A page opened at Live sharing: the window it goes to is not there yet, and the play may set the dock in it before this does. That picture
    // is then taken over as it is, and dropped like any other when the dock goes home; else it stayed on the page.)
    if (dock.x <= 0.0005 && dock.to === 0) { if (taken || d.up) { taken = false; d.paint(0); } return; }
    if (!taken && d.up && dock.to === 1) { taken = true; dock.x = 1; dock.v = 0; }
    if (!taken) { wall.settle?.(); wall.sim?.prepare(); taken = wall.sim?.lend(d) ?? false; if (!taken) { dock.x = dock.v = 0; return; } }
    d.paint(dock.x);
  }
  wall.stage = {
    /** The link has arrived: the address stands in the field, and the frost goes, from there downward. */
    landed(yes, text, k) { if (!yes) { wall.linkSent = ""; if (clear4) { clear4 = false; } wipe = 0; address(""); frost.style.setProperty("--w", 0); frost.style.visibility = "visible"; frost.style.opacity = 1; return; } wall.linkSent = k >= 1 ? text.split("/#")[0] : text; address(wall.linkSent); clear4 = true; wipe = k; frost.style.setProperty("--w", k); frost.style.visibility = k < 1 ? "visible" : "hidden"; },
    unfold(k) { unfolded = k; const b = pages()[2]; b?.style.setProperty("--seen", k); b?.style.setProperty("--unf", k); },
    /** The same for the second scene, from the simulation. */
    get frosted() { return !clear5 && at.x === 5; },
    finish() { if (clear5) wipe = 1; },
    open(k, text) { if (text !== undefined) address(text); if (k > 0) clear5 = true; else if (k === 0) clear5 = false; wipe = k; frost.style.setProperty("--w", k); frost.style.opacity = 1; frost.style.visibility = k < 1 ? "visible" : "hidden"; },
    /** Without the tool (a phone): the marks are hung into the page itself. */
    marks(n) { size(); pin(site, measure(wall.plan().slice(0, n))); },
    home() { freed = true; goal(); }, hold(on) { held = on; clearTimeout(idle); paint(); }, seek(x) { const n = Math.min(WAY.length - 1, Math.floor(x)), [a, b] = WAY[n]; scrollTo({ top: ((a + (b - a) * (x - n)) / 100) * stage.clientHeight, behavior: "instant" }); }, go(n) { const y = place(n); scrollTo({ top: y, behavior: "instant" }); }, place, arrange() { moved.to = moved.to ? 0 : 1; wake(); return moved.to; }, fit() { size(); wall.refit?.(); places3(); paint(); }, get x() { return at.x; }, get dock() { return dock.x; }, get still() { return !raf && !leaping; }, wake: () => wake(),
  };

  /* ---------- 5 by hand: the handle on the front sheet's edge follows the pointer ---------- */
  const turn = (d) => { yaw.to = clamp(yaw.to + d, -10, 10); wake(); }; let grip;
  box.addEventListener("pointerdown", (e) => { if (!pull.hasAttribute("data-on") || e.button) return; grip = { id: e.pointerId, x: e.clientX }; box.setPointerCapture(e.pointerId); e.preventDefault(); pull.focus({ preventScroll: true, focusVisible: false }); });
  box.addEventListener("pointermove", (e) => { if (!grip || e.pointerId !== grip.id) return; turn(((e.clientX - grip.x) / (W * 0.3)) * -18); grip.x = e.clientX; });
  for (const t of ["pointerup", "pointercancel"]) box.addEventListener(t, (e) => { if (grip?.id === e.pointerId) grip = undefined; });
  pull.addEventListener("keydown", (e) => { const d = { ArrowRight: -2, ArrowUp: -2, ArrowLeft: 2, ArrowDown: 2 }[e.key]; if (d) { e.preventDefault(); turn(d); } if (e.key === "Home") { e.preventDefault(); yaw.to = 0; wake(); } });

  // What the tool doesn't do has no room in a small window.
  const small = matchMedia("(max-width: 640px), (max-height: 539px), (max-height: 600px) and (max-width: 1099px) and (hover: hover) and (pointer: fine)"), home2 = limits.previousElementSibling, lay = () => { const on = small.matches; if (on === limits.classList.contains("flat")) return; limits.classList.toggle("flat", on); if (on) document.getElementById("questions").prepend(limits); else home2.after(limits); };
  lay(); small.addEventListener("change", () => { lay(); size(); fresh = true; look(); paint(); });
  document.fonts?.ready.then(() => room && furnish(room));
  size(); look(); addEventListener("scroll", look, { passive: true });
  let resized; addEventListener("resize", () => { if (room && phone.matches) furnish(room); size(); wall.refit?.(); places3(); clearTimeout(resized); resized = setTimeout(() => { if (shown !== "flat") copy(); fresh = true; look(); paint(); }, 120); paint(); });
  // The visitor starts or stops drawing, or a note changes: what is shown of it is made again.
  wall.hear.busy.push(() => { goal(); }); wall.hear.notes.push(() => { if (shown === "apart") { copy(); paint(); } });
  wall.hear.ready.push(() => { shown = ""; look(); }); wall.again = () => { if (shown !== "flat") { copy(); paint(); } };
})();
