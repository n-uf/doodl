// Live sharing, acted out in two drawn browsers. In each is a small page (pane.html) with the real dock, the real Live add-on
// and its real cards. What would be a network is a wire in here: no relay, no STUN server, no other browser is ever asked.
(() => {
  const $ = (id) => document.getElementById(id), root = document.documentElement, calm = root.classList.contains("calm"), box = $("wall"), between = $("between"), parcel = $("parcel");
  const views = ["win-a", "win-b"].map((id) => { const e = $(id); return { e, view: e.querySelector(".st-pane-view"), frame: e.querySelector("iframe"), addr: e.querySelector(".st-bar span") }; });
  const HOME = "montgolf.example", soft = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);

  // Each page in there is as wide as it needs to be for the dock, and is made smaller where there is no room.
  function fit() { const r = views[0].view.getBoundingClientRect(), lw = Math.max(540, Math.min(r.width, 760)), s = r.width / lw; box.style.setProperty("--lw", `${lw}px`); box.style.setProperty("--lh", `${(r.height / s).toFixed(1)}px`); box.style.setProperty("--s", s.toFixed(4)); }
  addEventListener("resize", () => run && fit());

  /* ---------- the wire ---------- */
  let ends = new Map(), run = 0, waiting;
  window.simulation = {
    connect(_key, events) {
      const me = `end-${ends.size}`, there = ends, later = (f, ms) => setTimeout(() => there === ends && f(), ms);
      const meet = () => { for (const [id, other] of there) if (id !== me) { events.joined(id); other.joined(me); } };
      there.set(me, events); if (there.size > 1) later(meet, calm ? 0 : 1500); // (the time it takes to be introduced)
      return { send: (data, to) => { const text = JSON.stringify(data); for (const [id, other] of there) if (id !== me && (!to || to === id)) later(() => other.message(JSON.parse(text), me), 25); }, leave() { there.delete(me); for (const [, other] of there) later(() => other.left(me), 0); }, self: async () => me };
    },
    ready: (w) => waiting?.(w),
  };

  /* ---------- Mira's window stands ready before the dock goes there: the page is open in it, and its own dock unseen ---------- */
  let ready, loading = 0, used = false, loads = 0; const paneDock = (on) => { const d = ready?.pane.q(".dock"); if (d) d.style.visibility = on ? "" : "hidden"; };
  function prepare() {
    if (loading || (ready && !used)) return; loading = 1; used = false; ready = undefined; ends = new Map(); fit(); const v = views[0]; delete v.view.dataset.on;
    waiting = (w) => { waiting = undefined; loading = 0; ready = w; paneDock(calm || !wall.tool); v.view.dataset.on = ""; wall.stage?.wake(); }; v.frame.src = `./pane.html?m${++loads}`;
  }
  const wall = window.wall, lend = (d) => { if (!ready) return false; fit(); const v = views[0].view.getBoundingClientRect(), s = v.width / ready.innerWidth, ok = d.make(ready, v, s); if (ok) paneDock(false); return ok; };

  /* ---------- the play ---------- */
  const TEMPO = 0.6, steps = wall.steps.live, mark = (i, ms) => (i < 0 ? steps.reset() : i >= steps.N ? steps.end() : steps.run(i, ms * TEMPO)); // (how much quicker than a real hand)
  async function play() {
    const turn = ++run, check = () => { if (turn !== run) throw new Error("over"); };
    const awake = async () => { while (document.hidden || wall.paused || wall.halted) await new Promise((ok) => setTimeout(ok, 120)); }; // (`halted`: the visitor stopped the story)
    const wait = async (ms) => { await new Promise((ok) => setTimeout(ok, calm ? Math.min(ms, 30) : ms * TEMPO)); await awake(); check(); };
    const frames = (ms, step) => new Promise((ok, no) => { if (calm) { step(1); return ok(); } let t = 0, was; const f = (n) => { if (turn !== run) return no(new Error("over")); if (!wall.paused && !wall.halted) t += Math.min(50, n - (was ?? n)); was = n; const k = Math.min(1, t / (ms * TEMPO)); step(k); k < 1 ? requestAnimationFrame(f) : ok(); }; requestAnimationFrame(f); });
    const open = (v, url) => new Promise((ok) => { waiting = (w) => { waiting = undefined; v.view.dataset.on = ""; ok(w.pane); }; v.frame.src = url; });
    const glide = (p, to, ms) => { const a = { ...p.at }, z = to(), d = Math.hypot(z.x - a.x, z.y - a.y); return frames(ms ?? Math.min(850, 320 + d * 0.9), (k) => { const e = soft(k), t = to(); p.move(a.x + (t.x - a.x) * e, a.y + (t.y - a.y) * e - Math.sin(e * Math.PI) * Math.min(30, d * 0.09)); }); };
    const press = async (p, el, ready) => { await glide(p, () => { const r = el().getBoundingClientRect(); return { x: r.x + r.width * 0.55, y: r.y + r.height * 0.6 }; }); await wait(130); p.down(true); await wait(110); ready?.(); el().click(); p.down(false); };
    const name = async (p, text) => { const f = p.q(".live-field input"); await glide(p, () => { const r = f.getBoundingClientRect(); return { x: r.x + r.width * 0.4, y: r.y + r.height * 0.6 }; }); p.press(); f.value = ""; for (let i = 1; i <= text.length; i++) { f.value = text.slice(0, i); await wait(95); } await wait(200); };

    // from the start: Mira has the page open, with the dock that came to it; Mesa's window is frosted, its address empty
    for (const p of [parcel]) p.style.opacity = 0; delete between.dataset.via; delete between.dataset.direct; mark(-1); delete views[1].view.dataset.on; if (wall.stage.frosted) wall.stage.open(0, ""); else { wall.stage.open(0, ""); if (!calm) $("frost").animate([{ opacity: 0 }, { opacity: 1 }], 260); }
    if (used || !ready) { wall.dock.cover(true); prepare(); while (!ready) await wait(40); if (wall.tool && !calm) { await wait(780); lend(wall.dock); wall.dock.paint(1); } }
    used = true; fit(); const mira = ready.pane; paneDock(true); wall.dock.cover(false); berth(true); views[1].frame.removeAttribute("src"); await wait(calm ? 0 : 500);

    mark(0, 4300); let link = ""; mira.onCopy((t) => (link = t)); mira.mouse(!calm);
    await press(mira, () => mira.q(".addon")); await wait(500); await name(mira, "Mira"); await press(mira, () => mira.q(".live-yes"), () => mira.ink(0.55)); await wait(700);

    // The link: the real one of this session, with the drawn browser's address before it.
    mark(1, 2500); const key = link.slice(link.indexOf("#")), base = box.getBoundingClientRect(), from = views[0].view.getBoundingClientRect(), s = from.width / mira.site.ownerDocument.defaultView.innerWidth, chip = (mira.q(".panel .primary") ?? mira.q(".dock")).getBoundingClientRect(), to = views[1].addr.getBoundingClientRect();
    parcel.textContent = `${HOME}/${key}`; const a = { x: from.x - base.x + chip.x * s - 60, y: from.y - base.y + chip.y * s - 8 }, z = { x: to.x - base.x + 6, y: to.y - base.y - 1 };
    if (!calm) { parcel.animate([{ transform: `translate(${a.x}px,${a.y}px) scale(.7)`, opacity: 0 }, { transform: `translate(${a.x}px,${a.y - 12}px)`, opacity: 1, offset: 0.2, easing: "cubic-bezier(.5,0,.2,1)" }, { transform: `translate(${z.x}px,${z.y}px)`, opacity: 1, offset: 0.9 }, { transform: `translate(${z.x}px,${z.y}px)`, opacity: 0 }], { duration: 1700 * TEMPO }); await wait(1560); }
    wall.stage.open(0, `${HOME}/${key}`); await wait(260);
    const mesa = await open(views[1], `./pane.html?${turn}${key}`); check(); await wait(720); if (calm) $("frost").animate([{ opacity: 1 }, { opacity: 0 }], 200); await frames(720, (k) => wall.stage.open(soft(k))); wall.stage.open(1, HOME); await wait(420);

    mark(2, 4000); mesa.mouse(!calm); await name(mesa, "Mesa"); await press(mesa, () => mesa.q(".live-yes"), () => mesa.ink(0.3)); await wait(150); between.dataset.via = ""; await wait(1500); between.dataset.direct = ""; await wait(500); delete between.dataset.via;
    for (const p of [mira, mesa]) p.q(".close-panel")?.click(); await wait(450);

    // both draw; each note is one note, in both browsers
    mark(3, 12000); const both = (k) => [mira, mesa].forEach((p) => p.state(k)), doc = (p) => p.site.ownerDocument, el = (p, id) => doc(p).getElementById(id);
    const path = (n, k, at) => { const all = Math.max(3, Math.round(n * k)); return Array.from({ length: all }, (_, i) => at((i / (all - 1)) * k)); };
    const note = (p, n, id, x) => { const e = el(p, id), r = e.getBoundingClientRect(), w = doc(p).defaultView, text = e.textContent.trim(); let h = 0x811c9dc5; for (const c of text.slice(0, 64)) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return { id: `sim-${n}`, comment: "", createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString(), mode: "document", shapes: [], viewport: { width: w.innerWidth, height: w.innerHeight, dpr: w.devicePixelRatio, scrollY: 0 }, target: { selectors: [{ type: "CssSelector", value: `#${id}` }, ...(x.words ? [{ type: "TextQuoteSelector", exact: x.words, prefix: "", suffix: "" }] : [])], fingerprint: "t:" + (h & 0xffffff).toString(16).padStart(6, "0"), box: { x: r.x, y: r.y, width: e.offsetWidth, height: e.offsetHeight }, element: { tag: e.localName } }, ...x }; };
    const say = async (p, make, words) => { await wait(130); p.openNote(make("").id); await wait(230); for (let i = 1; i <= words.length; i++) { p.put(make(words.slice(0, i))); await wait(words[i - 1] === " " ? 45 : 30 + Math.random() * 28); } await wait(750); p.tool.stopDrawing(); await wait(120); };

    // Mira: where a second one should fly. It rises in both browsers at the same moment.
    const spot = el(mira, "spot"), W = spot.offsetWidth, H = spot.offsetHeight, o = spot.getBoundingClientRect(), RED = "#e5484d", GREEN = "#30a46c", stroke = (c) => ({ fill: "none", stroke: c, strokeWidth: 3.5, strokeOpacity: 1, blendMode: "normal" });
    const ringAt = (k) => { const a = -1.9 + k * 6.5, w = 1 + k * 0.03; return { x: W / 2 + Math.cos(a) * W * 0.62 * w, y: H / 2 + Math.sin(a) * H * 0.6 * w }; }, round = (k) => ({ id: "round", type: "freehand", closed: false, pathMode: "smooth", points: path(70, k, ringAt), style: stroke(RED) }), first = (k) => note(mira, 1, "spot", { kind: "drawing", color: RED, shapes: [round(k)] });
    await glide(mira, () => { const p = ringAt(0); return { x: o.x + p.x, y: o.y + p.y }; }); mira.down(true);
    await frames(950, (k) => { const p = ringAt(k); mira.move(o.x + p.x, o.y + p.y); if (k > 0.04) mira.put(first(k)); }); mira.down(false);
    const one = first(1), near = glide(mesa, () => { const r = el(mesa, "word").getBoundingClientRect(); return { x: r.right + 30, y: r.bottom + 34 }; }, 1300).catch(() => undefined);
    await say(mira, (comment) => ({ ...one, comment }), "One more, here."); await near; both("data-second"); await wait(1700);

    // Mesa answers, on the word that is not right any more.
    const w = el(mesa, "word"), R = w.getBoundingClientRect(), line = (k) => ({ x: R.width * (0.11 + 0.87 * k), y: R.height * 1.13 + Math.sin(k * Math.PI * 9) * 2.6 }), under = (k) => note(mesa, 2, "word", { kind: "drawing", color: GREEN, shapes: [{ id: "under", type: "freehand", closed: false, pathMode: "smooth", points: path(60, k, line), style: stroke(GREEN) }] });
    await glide(mesa, () => ({ x: R.x + line(0).x, y: R.y + line(0).y })); mesa.down(true); await frames(620, (k) => { const p = line(k); mesa.move(R.x + p.x, R.y + p.y); if (k > 0.05) mesa.put(under(k)); }); mesa.down(false);
    const lit = under(1), off = glide(mira, () => ({ x: o.x + W * 0.1, y: o.y + H * 1.32 }), 1200).catch(() => undefined);
    await say(mesa, (comment) => ({ ...lit, comment }), "Then it is for two."); await off; both("data-pair"); await wait(900);
    await glide(mesa, () => ({ x: R.right + 44, y: R.y + R.height * 0.4 }), 700);
    await wait(900); mark(steps.N); root.dataset.sim = "done";
  }
  const go = () => { delete root.dataset.sim; play().catch((e) => { if (e.message !== "over") console.error(e); }); };
  function berth(on) { const b = $("berth"), r = on && wall.tool && !calm && wall.dock.rect, o = box.getBoundingClientRect(); b.hidden = !r; if (r) b.style.cssText = `left:${r.x - o.x}px;top:${r.y - o.y}px;width:${r.width}px;height:${r.height}px`; }
  // It plays when the dock has come into Mira's window; it stops when the scroll goes on or the visitor takes the dock.
  wall.sim = {
    prepare, lend, enter: go, again: go,
    leave() { run++; berth(false); steps.stop(); parcel.getAnimations().forEach((a) => a.cancel()); delete between.dataset.via; delete between.dataset.direct; wall.stage.finish(); if (wall.tool && !calm) { lend(wall.dock); wall.dock.cover(true); } },
    clear(x) { if (used || views[1].frame.hasAttribute("src")) ends = new Map(); /* (what is still on the wire has nobody to go to) */ if (views[1].view.dataset.on !== undefined || views[1].frame.hasAttribute("src")) { delete views[1].view.dataset.on; views[1].frame.removeAttribute("src"); } if (used && !loading) { if (x > 3.5 && x < 4.6) return prepare(); used = false; ready = undefined; delete views[0].view.dataset.on; views[0].frame.removeAttribute("src"); mark(-1); } if (x < 3 && ready) { ready = undefined; delete views[0].view.dataset.on; views[0].frame.removeAttribute("src"); } },
  };
  // Mira's dock is the visitor's: a press on it stops the play, the dock goes home and does what it always does.
  $("berth").addEventListener("pointerdown", (e) => { e.preventDefault(); const b = wall.dock.press(e.clientX, e.clientY); wall.stage.home(); b?.click(); });
})();
