// What one can do in the later scenes, and what they show in words: 1 the brief · 2 the buttons · 3 who can see what · 4 the tracker · 5 the end.
(() => {
  const $ = (id) => document.getElementById(id), wall = window.wall, { calm, clamp, colorOf, hear } = wall, box = $("wall"), told = $("told"), make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const NS = "http://www.w3.org/2000/svg", part = (v, a, b) => clamp((v - a) / (b - a), 0, 1), ease = (k) => k * k * (3 - 2 * k);

  /* ---------- 1 the brief: the real one for the notes on this page, set as a page ---------- */
  const sheet = $("sheet"), brief = $("brief");
  const FALLBACK = () => `# Review notes: Montgolf\n\n- Page: ${location.href.split("#")[0]}\n- Notes: 3 (3 exact)\n\nThese notes were drawn on the page in the browser by a person reviewing it. Each one is a change to make. Find the element by its selector first, then by the selected text or nearby text.\n\n` + wall.plan().map((n, i) => `## Note ${i + 1} of 3\n\n> ${n.comment}\n\n- Status: exact\n- Element: \`<${n.target.element.tag}>\`\n- Selector: \`${n.target.selectors[0].value}\`\n${n.words ? `- Selected text: "${n.words}"\n` : ""}- Marked: ${n.words ? "highlighted" : n.shapes[0].type === "rect" ? "boxed" : "freehand line"}\n`).join("\n");
  function write() {
    const tool = wall.tool, list = tool && wall.mayPut() ? tool.getDocument().notes ?? [] : wall.plan(), text = list.length ? (tool && wall.mayPut() ? tool.getBrief() : FALLBACK()) : "", top = {}, notes = []; let guide = "", code = false;
    for (const s of text.split("\n")) { if (s.startsWith("```")) { code = !code; continue; } if (code) continue; const f = /^- ([^:]+): (.*)$/.exec(s), h = /^## Note (\d+) of/.exec(s); if (h) notes.push({ i: +h[1] - 1, say: "", facts: {} }); else if (s.startsWith("## ")) break; else if (s.startsWith("> ")) { const n = notes.at(-1); if (n) n.say += (n.say ? " " : "") + s.slice(2); } else if (f) (notes.length ? notes.at(-1).facts : top)[f[1]] = f[2].replaceAll("`", ""); else if (s && !s.startsWith("#") && !guide) guide = s; }
    const cols = make("div", "cols"), few = notes.length > 4 ? notes.slice(0, 3) : notes; brief.replaceChildren(make("p", "t", "Review notes"));
    if (!notes.length) { brief.append(make("p", "g", "The brief appears here when there is a note on the page.")); wall.brief = { spots: [] }; return; }
    const m = make("p", "m"); for (const [k, v] of [["Page", (top.Page ?? "").replace(/^https?:\/\//, "")], ["Notes", top.Notes ?? ""]]) { const s = make("span"); s.append(make("em", "", k), ` ${v}`); m.append(s); } brief.append(m, make("p", "g", guide), cols);
    for (const n of few) { const d = make("div"), c = make("p", "c"), i = make("i", "", n.i + 1), color = colorOf(list[n.i] ?? {}), dl = make("dl"); i.style.cssText = `--c:${color};--i:${wall.layers.inkOn(color)}`; c.append(i, make("span", "", n.say || "(no comment)")); for (const [k, v] of [["Status", n.facts.Status?.replace(/ \(.*/, "")], ["Element", n.facts.Element], ["Selector", n.facts.Selector], ["Text", n.facts["Selected text"]], ["Marked", n.facts.Marked?.replace(/ the selected text$/, "")]]) if (v) dl.append(make("dt", "", k), make("dd", "", v)); d.append(c, dl); cols.append(d); }
    if (few.length < notes.length) cols.append(make("p", "rest", `and ${notes.length - few.length} more`));
    spots(few);
  }
  /** Where each comment stands on the sheet: the words of the scene before it go there. */
  function spots(few) { const all = []; [...brief.querySelectorAll(".c i")].forEach((e, n) => { let x = e.offsetWidth / 2, y = e.offsetHeight / 2; for (let p = e; p && p !== sheet.parentElement; p = p.offsetParent) { x += p.offsetLeft; y += p.offsetTop; } if (few[n]) all[few[n].i] = [x, y]; }); wall.brief = { spots: all }; }
  hear.notes.push(() => { clearTimeout(write.t); write.t = setTimeout(write, 60); }); hear.ready.push(() => setTimeout(write, 200)); addEventListener("resize", () => { clearTimeout(write.r); write.r = setTimeout(write, 160); }); hear.scene.push((n) => n === "brief" || n === "apart" ? write() : undefined); write();

  /* ---------- 2 the buttons ---------- */
  const copied = (b, ok, what) => { b.toggleAttribute("data-done", ok); told.textContent = ok ? what : "Copying was blocked"; clearTimeout(b.t); b.t = setTimeout(() => { b.removeAttribute("data-done"); told.textContent = ""; }, 2600); };
  const put = async (text) => { if (text.then && window.ClipboardItem) try { await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })) })]); return true; } catch {} /* (Safari copies only at once: it is given the promise of the text) */ text = await text; try { await navigator.clipboard.writeText(text); return true; } catch { const a = make("textarea"); a.value = text; a.style.cssText = "position:fixed;opacity:0"; document.body.append(a); a.select(); const ok = document.execCommand("copy"); a.remove(); return ok; } };
  $("take").addEventListener("click", async (e) => { const b = e.currentTarget; copied(b, !!wall.tool && (await put(wall.tool.getBrief())), "Copied the brief"); });
  $("share").addEventListener("click", async (e) => { const b = e.currentTarget; let ok = false; try { ok = await put(Promise.resolve(wall.tool.getLink())); } catch {} copied(b, ok, "Copied the share link"); });
  $("arrange").addEventListener("click", (e) => { const on = wall.stage.arrange(); e.currentTarget.setAttribute("aria-pressed", String(!on)); });

  /* ---------- 3 who can see what: a sheet that comes up over the windows ---------- */
  const who = $("who"), sheetWho = $("who-text"), open = (on, back) => { if (on) { const o = box.getBoundingClientRect(), r = who.getBoundingClientRect(); sheetWho.style.setProperty("--from-l", `${Math.max(0, r.x - o.x).toFixed(0)}px`); sheetWho.style.setProperty("--from-r", `${Math.max(0, o.right - r.right).toFixed(0)}px`); sheetWho.offsetWidth; } wall.paused = on; who.setAttribute("aria-expanded", String(on)); sheetWho.toggleAttribute("data-open", on); sheetWho.inert = !on; if (on) sheetWho.focus({ preventScroll: true }); else if (back) who.focus({ preventScroll: true }); }; sheetWho.tabIndex = -1; open(false);
  const shut = () => !sheetWho.hasAttribute("data-open"); who.addEventListener("click", () => { wall.story?.take(); /* (who reads this is not carried on when it is closed) */ open(shut(), true); });$("who-close").addEventListener("click", () => open(false, true)); addEventListener("pointerdown", (e) => { if (!shut() && !e.target.closest?.("#who, #who-text")) open(false, !e.target.closest?.("a, button")); });
  addEventListener("keydown", (e) => e.key === "Escape" && !shut() && open(false, true)); hear.scene.push((n) => n !== "live" && !shut() && open(false));

  /* ---------- 4 the tracker: where one is in the story. A dot for each scene, where it begins in time, and one for the end; one balloon, which rises with the
     story without a stop, up to the top of its line. It can be taken: then the story goes with the hand. ---------- */
  {
  const nav = $("tracker"), dots = [...nav.querySelectorAll("button")], NAME = dots.map((b) => b.getAttribute("aria-label")), ship = $("ship"), sail = ship.firstElementChild, cloth = sail.firstElementChild, tag = ship.querySelector("span"), LAST = dots.length - 1, STAGE = { draw: 0, link: 4, live: 5 };
  const over = dots.map(() => 0), last = nav.querySelector(".tr-end"), fill = nav.querySelector(".tr-line b"); let x = 0, shown = -1, held;
  const flat = () => nav.clientWidth > nav.clientHeight, any = (a, b) => a + Math.random() * (b - a);

  // What it sends up: 28 units a side, cut from the page's papers, with the light from the upper left and one soft shadow.
  const cut = (d, fill, more = "") => `<path d="${d}" transform="translate(1.6 2.8)" fill="#1d2747" fill-opacity=".2" ${more}/><path d="${d}" fill="${fill}" ${more}/><path d="${d}" fill="url(#tl)" ${more}/>`, line = (d, ink, w) => `<g fill="none" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"><path d="${d}" transform="translate(1.4 2.6)" stroke="#1d2747" stroke-opacity=".2"/><path d="${d}" stroke="${ink}"/></g>`;
  const FIVE = "M14 2.6L17.5 10.2 25.8 11 19.6 16.6 21.4 24.8 14 20.5 6.6 24.8 8.4 16.6 2.2 11 10.5 10.2Z", HAND = (x, y, k, c) => `<g transform="translate(${x} ${y}) scale(${k})">${cut("M2 2L7 15.5 9.3 9.8 15.5 7.5Z", c, 'stroke-linejoin="round"')}</g>`, MIRA = "#be185d", MESA = "#15803d";
  const PAPER = {
    arrow: line("M14.6 25C12.6 19.5 17 14 14.4 4.6M7.6 11.8L14.4 4.2 21.6 11.2", "#e5484d", 4), box: line("M5 6.4H23V22.4H5Z", "#30a46c", 4), marker: cut("M2.6 14.2L22.8 7.8 25.6 9.6 24.6 14.8 26 17 5.4 22.6 2.4 20.8 4 17.4Z", "#ffc93c"),
    number: cut("M14 3A11 11 0 1 1 13.9 3Z", "#e5484d") + '<path d="M10.6 10.2C12 8.4 17 8.2 17 11.3 17 13.4 14.6 13.8 13.2 13.8 15.2 13.8 17.6 14.4 17.6 16.8 17.6 20 12.2 20.2 10.2 18" fill="none" stroke="#260509" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>',
    cloud: cut("M6.4 22.4A5.4 5.4 0 0 1 6.6 11.8 7.4 7.4 0 0 1 20 9.6 6.6 6.6 0 0 1 21.6 22.4Z", "#aab2f5"), sheets: cut("M14 14.2L25.6 19.6 14 25 2.4 19.6Z", "#8d3a86") + cut("M14 8.6L25.6 14 14 19.4 2.4 14Z", "#f0689a") + cut("M14 3L25.6 8.4 14 13.8 2.4 8.4Z", "#ffb84d"),
    spark: cut("M14 1.8C15.6 9.4 18.6 12.4 26.2 14 18.6 15.6 15.6 18.6 14 26.2 12.4 18.6 9.4 15.6 1.8 14 9.4 12.4 12.4 9.4 14 1.8Z", "#ffb224"), pin: cut("M14 26C9 19.6 5.4 15.8 5.4 11.2A8.6 8.6 0 0 1 22.6 11.2C22.6 15.8 19 19.6 14 26ZM14 14.6A3.5 3.5 0 1 0 14 7.6 3.5 3.5 0 0 0 14 14.6Z", "#3e63dd", 'fill-rule="evenodd"'),
    plane: `<path d="M1.8 13.4L26.4 3 17.8 25 12.2 17.2Z" transform="translate(1.6 2.8)" fill="#1d2747" fill-opacity=".2"/><path d="M1.8 13.4L26.4 3 9.6 16.2Z" fill="#a9b9f7"/><path d="M12.2 17.2L26.4 3 17.8 25Z" fill="#7f95ee"/><path d="M9.6 16.2L10.4 23.4 13.4 18.8 12.2 17.2 26.4 3Z" fill="#4a63c9"/>`,
    hands: HAND(0.4, 0.6, 1.02, MIRA) + HAND(11.4, 9.6, 1.02, MESA), mira: HAND(1.6, 1, 1.5, MIRA), mesa: HAND(1.6, 1, 1.5, MESA), star: cut(FIVE, "#ffc53d"), heart: cut("M14 25C6.4 18.8 2.8 14.6 2.8 9.8A5.9 5.9 0 0 1 14 7.4 5.9 5.9 0 0 1 25.2 9.8C25.2 14.6 21.6 18.8 14 25Z", "#ee5a78"),
  };
  const TELLS = { 0: ["arrow", "box", "marker", "number", "cloud"], 1: "sheets", 2: "spark", 3: "pin", 4: ["plane", "plane", "arrow"], 5: ["mira", "plane", "mesa", "hands"], 6: ["star", "star", "heart", "heart"] };
  cloth.insertAdjacentHTML("beforeend", '<defs><linearGradient id="tl" x1="0" y1="0" x2="1" y2="1"><stop offset=".1" stop-color="#fff" stop-opacity=".42"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#2a0a3a" stop-opacity=".16"/></linearGradient></defs><path class="warm" d="M80 6C144 6 198 92 99 168L61 168C-38 92 16 6 80 6Z" fill="#ffe08a" opacity="0"/><g class="flame" opacity="0"><path d="M80 116C88 134 104 146 104 166A24 24 0 0 1 56 166C56 146 72 134 80 116Z" fill="#ffb224"/><path d="M80 142C85 152 92 158 92 168A12 12 0 0 1 68 168C68 158 75 152 80 142Z" fill="#fff6d5"/></g>');
  const [warm, flame] = [".warm", ".flame"].map((s) => sail.querySelector(s)), stage = $("stage"), sky = document.createElement("span"); sky.className = "tr-air"; sky.setAttribute("aria-hidden", "true"); ship.before(sky);
  wall.paper = (name) => `<svg viewBox="0 0 28 28">${PAPER[name]}</svg>`;

  let air = [], side = 1, trailing, seen = true;
  const asleep = () => document.hidden || !seen || !!wall.paused || !!wall.halted;
  const toggle = make("button", "st-auto"), button = () => { toggle.setAttribute("aria-label", auto ? "Pause" : "Play"); toggle.toggleAttribute("data-going", auto); };
  toggle.type = "button"; toggle.id = "auto"; toggle.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path class="pause" d="M7.5 5.5v9M12.5 5.5v9"/><path class="play" d="M7.5 5.2L14.6 10l-7.1 4.8z"/></svg>'; if (!calm) nav.before(toggle);
  /** A dot answers with a short ring. */
  const ring = (b, delay = 0) => b.animate([{ boxShadow: "0 0 0 0 rgb(var(--sh) / 0.34), inset 0 0 0 1.5px rgb(var(--sh) / 0.42)" }, { boxShadow: "0 0 0 5px rgb(var(--sh) / 0.16), inset 0 0 0 1.5px rgb(var(--sh) / 0.7)", offset: 0.4 }, { boxShadow: "0 0 0 9px rgb(var(--sh) / 0), inset 0 0 0 1.5px rgb(var(--sh) / 0.42)" }], { duration: 900, delay, easing: "ease-out", pseudoElement: "::before" });

  /* ---------- the story's time. One number, `now` (seconds of the story), says where everything is, and the balloon's height is that number and nothing else.
     `PLAN`: the way to a scene, the time before its steps, its steps, or how long it stands. What plays tells where it is (`mark`); the time runs on evenly and
     makes up what that differs, never slower than three fifths of its pace. By itself the page goes on from scene to scene (`auto`) until the visitor takes over;
     from then on the scroll leads, and the time follows it both ways. ---------- */
  const GO = 1.9, PLAN = [{ go: 0, pre: 0.6, steps: matchMedia("(hover:hover) and (pointer:fine)").matches ? [4, 3.9, 4.6, 2.2, 1.1] : [2, 2, 2, 1.2, 1.2] }, { go: GO, pre: 4.6 }, { go: GO, pre: 4.8 }, { go: 1.5, pre: 4.6 }, { go: GO, pre: 0.2, steps: [1.7, 2.9, 1.8] }, { go: GO, pre: 1, steps: [2.7, 1.7, 2.6, 7.2] }, { go: GO, pre: 0.1, steps: [2.9, 1.65, 3.15, 2] }];
  const sum = (l = []) => l.reduce((p, q) => p + q, 0), AT = []; { let t = 0; for (const p of PLAN) { AT.push((t += p.go)); t += p.pre + sum(p.steps); } AT.push(t); } // when each scene stands, and the end
  const ALL = AT.at(-1), stay = (n) => AT[n] + PLAN[n].pre + sum(PLAN[n].steps), offset = (n, i) => AT[n] + PLAN[n].pre + sum(PLAN[n].steps?.slice(0, i));
  let now = 0, ref = 0, cap = 0, auto = false, off = 0, vel = 0, fly = 0, then = 0, there = -1, playing = -1, px = 0, told2 = 0, seg, passed = -1, rail = [], still = 0, going;
  /** Where the dots stand: where their scenes begin in the story, but never closer than a finger or an eye can tell apart. */
  function lay() { const L = flat() ? nav.clientWidth : nav.clientHeight, least = flat() ? Math.min(13, L / 8) : Math.min(34, L / 8), g = AT.slice(1).map((t, i) => ((t - AT[i]) / ALL) * L), low = g.map((v) => Math.max(least, v)), more = sum(low) - L, big = sum(low.filter((v) => v > least).map((v) => v - least)) || 1, fit = low.map((v) => (v > least ? v - (more * (v - least)) / big : v)); rail = [0]; for (const v of fit) rail.push(Math.min(1, rail.at(-1) + v / L)); rail[rail.length - 1] = 1; [...dots, last].forEach((b, i) => { b.style.setProperty("--n", rail[i].toFixed(5)); if (flat()) b.style.setProperty("--w", `${Math.min(22, 2 * L * Math.min(...[rail[i] - rail[i - 1], rail[i + 1] - rail[i]].filter((v) => v > 0).map((v) => v / 2))).toFixed(1)}px`); }); show(); }
  const along = (t, from, to) => { const k = clamp(from.findLastIndex((v) => v <= t), 0, from.length - 2); return to[k] + (to[k + 1] - to[k]) * clamp((t - from[k]) / (from[k + 1] - from[k]), 0, 1); }, height = () => along(now, AT, rail) + off;
  function show() { const y = clamp(height(), 0, 1), row = flat(); ship.style.translate = row ? `${(y * nav.clientWidth).toFixed(2)}px 0` : `0 ${(-y * nav.clientHeight).toFixed(2)}px`; fill.style.transform = `scale${row ? "X" : "Y"}(${y.toFixed(5)})`; const n = AT.findLastIndex((t) => t <= now + 0.02); if (n !== passed) { [...dots, last].forEach((b, i) => b.toggleAttribute("data-past", i <= n)); if (n > passed && passed >= 0 && !calm && !held?.on) ring([...dots, last][n]); passed = n; } }
  /** The story goes to a moment that isn't the next one (the visitor goes back, or plays again): the balloon glides there. */
  function jump(t) { if (!calm && rail.length) off += along(now, AT, rail) - along(t, AT, rail); now = t; wake(); }
  function tick(t) {
    let dt = Math.min(0.05, then ? (t - then) / 1000 : 1 / 60); then = t; const n = there;
    if (!asleep() && !held?.on) {
      if (auto || playing >= 0) { ref = Math.min(cap, ref + dt); const top = auto ? Math.min(ALL, cap + 3) : n >= 0 ? stay(n) : now; now = Math.min(top, now + dt * clamp(1 + (ref - now) / 1.5, 0.62, 1.6)); }
      if (auto && n >= 0 && playing < 0) { still += dt; if (still >= (PLAN[n].steps && !over[n] ? PLAN[n].pre + 6 : over[n] ? 0.25 : PLAN[n].pre) && n < LAST) glide(n + 1); }
    }
    for (; dt > 1e-6; dt -= 1 / 240) { const h = Math.min(dt, 1 / 240); vel += (-34 * off - 11.5 * vel) * h; off += vel * h; } if (Math.abs(off) < 0.0002 && Math.abs(vel) < 0.002) off = vel = 0;
    if (!held?.on) show(); if (auto || playing >= 0 || off || vel) fly = requestAnimationFrame(tick); else fly = then = 0;
  }
  const wake = () => { if (!calm) fly ||= requestAnimationFrame(tick); else show(); };
  /** What plays is at this moment now, and has until `till`. */
  function mark(t, till) { ref = t; cap = till; if (Math.abs(now - t) > 4) jump(t); wake(); }
  /** On to a scene: the page itself scrolls, softly. One frame after the visitor has touched anything it doesn't any more. */
  let want; function glide(n) {
    if (going || !auto) return; const from = scrollY; let t = 0, was; going = n; mark(stay(n - 1), AT[n]); trail();
    requestAnimationFrame(function f(s) { if (!auto || going !== n) return; t += Math.min(50, s - (was ?? s)); was = s; const k = Math.min(1, t / (PLAN[n].go * 1000 - 150)), to = wall.stage.place(n); scrollTo({ top: (want = from + (to - from) * (k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2)), behavior: "instant" }); if (k < 1) requestAnimationFrame(f); else { want = undefined; going = undefined; } });
  }
  /** The visitor is there: from here on the page moves only with them. */
  function take() { if (!auto) return; auto = false; going = want = undefined; seg = undefined; signs(); wake(); }
  function goOn() { if (calm) return; auto = true; wall.halted = false; seg = undefined; signs(); wake(); if (sway && seen) sway.play(); }
  for (const t of ["pointerdown", "wheel", "touchstart", "keydown"]) addEventListener(t, (e) => { if (!auto || !(e.isTrusted || e.detail === "test") || wall.paused || e.target.closest?.("#ship, #tracker button, #steps button, #who, #auto")) return; if (t === "keydown" && /^(Shift|Control|Alt|Meta|CapsLock)$/.test(e.key)) return; take(); }, { capture: true, passive: true });
  addEventListener("scroll", () => { if (auto && going === undefined && there >= 0 && Math.abs(scrollY - wall.stage.place(there)) > 3) take(); else if (auto && want !== undefined && Math.abs(scrollY - want) > 60) take(); }, { passive: true });

  /** The burner: the flame flares, its light is in the envelope, and the balloon stretches and leans a little. It goes no way by that. */
  const flare = () => { if (calm) return; flame.animate([[0, "scale(.4,.2)"], [1, "scale(1,1.12)"], [1, "scale(.88,.9)"], [1, "scale(1.05,1.16)"], [0, "scale(.5,.3)"]].map(([opacity, transform]) => ({ opacity, transform })), { duration: 760, easing: "ease-out" }); warm.animate([{ opacity: 0 }, { opacity: 0.5 }, { opacity: 0.36 }, { opacity: 0 }], { duration: 900 }); sail.animate([[1, 1, 0], [1.05, 0.93, -4], [0.93, 1.1, -3], [0.99, 1.02, 4], [1.01, 0.99, -3], [1, 1, 1.6], [1, 1, 0]].map(([w, h, r], k) => ({ offset: [0, 0.05, 0.17, 0.33, 0.52, 0.76, 1][k], transform: `scale(${w}, ${h}) rotate(${r}deg)` })), { duration: 2100, easing: "ease-in-out" }); };
  const sway = calm ? undefined : cloth.animate([{ transform: "translateX(-1.4px) rotate(-3deg)" }, { transform: "translateX(1.6px) rotate(3.2deg)" }], { duration: 2100, iterations: Infinity, direction: "alternate", easing: "ease-in-out" }); if (sway) sway.currentTime = 1000;

  const gone = (a) => { air = air.filter((q) => q !== a); a.el.remove(); }, fade = (a) => { if (a.off) return; a.off = true; a.el.animate([{ opacity: getComputedStyle(a.el).opacity }, { opacity: 0 }], { duration: 380, fill: "forwards" }).onfinish = () => gone(a); };
  /** One shape leaves the balloon, out from behind its envelope, and rises ahead of it: quick first, then slower and slower, like warm air. `small`: one that follows. */
  function send(kind, { small = false, delay = 0 } = {}) {
    if (calm || !rail.length || flat() || asleep() || nav.hasAttribute("data-away")) return; const alive = air.filter((a) => !a.off); if (alive.length >= 3) { if (small) return; fade(alive[0]); }
    const big = innerWidth >= 1440, size = small ? (big ? any(13.4, 15.4) : any(10, 11.5)) : big ? 19 : 14, y0 = height() * nav.clientHeight + 4, top = nav.getBoundingClientRect().bottom - 8, y1 = Math.min(top, y0 + any(120, 160)), s = (side = -side), room = Math.min(20, nav.offsetLeft + 14 - 10 - size * 0.62), wide = room * any(0.86, 1), beat = any(0, 6), T = small ? any(3400, 4100) : any(2900, 3400), turn = any(8, 16), full = small ? 0.88 : 1;
    if (y1 - y0 < 40) return; const up = (t) => y0 + (y1 - y0) * (1 - (1 - t) ** 1.9), el = document.createElement("span"), frames = []; el.className = "tr-bit"; el.style.cssText = `width:${size}px;height:${size}px;margin:${-size / 2}px`; el.innerHTML = wall.paper(kind); sky.append(el);
    for (let i = 0; i <= 30; i++) { const t = i / 30, out = Math.sin(Math.min(1, t / 0.35) * 1.5708), X = s * wide * out * (1 - 0.2 * ease(part(t, 0.45, 1))) + 1.7 * Math.sin(beat + t * 9) * out, k = 0.35 + 0.65 * ease(part(t, 0, 0.3)) - 0.12 * ease(part(t, 0.8, 1)); frames.push({ transform: `translate(${X.toFixed(2)}px,${(-up(t)).toFixed(2)}px) rotate(${(s * (turn * (t * 1.6 - 0.6)) + 5 * Math.sin(beat + t * 7)).toFixed(1)}deg) scale(${k.toFixed(3)})`, opacity: (full * Math.min(part(t, 0, 0.1), 1 - part(t, 0.8, 1))).toFixed(3) }); }
    const a = { el }; air.push(a); el.animate(frames, { duration: T, delay, fill: "both" }).onfinish = () => gone(a);
  }
  /** While steps play there is always something in the air: after the shape of the step smaller ones of its kind. */
  function trail(kind) { clearTimeout(trailing); if (kind) trailing = setTimeout(function more() { send(kind, { small: true }); trailing = setTimeout(more, any(1100, 1600)); }, 1000); }

  function name(n) { if (n === shown) return; shown = n; dots.forEach((b, i) => (i === n ? b.setAttribute("aria-current", "step") : b.removeAttribute("aria-current"))); ship.setAttribute("aria-valuenow", n); ship.setAttribute("aria-valuetext", NAME[n]); tag.textContent = NAME[n]; }
  /** When the page no longer goes on by itself: the next scene's name stands at its dot once this one is over, and its own dot plays it again. */
  function signs() {
    const n = Math.round(x), rest = Math.abs(x - n) < 0.004 && !held?.on && !auto; dots.forEach((b, i) => { b.toggleAttribute("data-ahead", rest && i === n + 1 && (rail[i + 1] - rail[i]) * nav.clientHeight > 60 && (!PLAN[n].steps || !!over[n])); const own = rest && i === n && !!PLAN[n].steps && !!over[n], t = own ? "Play again" : NAME[i]; b.toggleAttribute("data-again", own); if (b.getAttribute("aria-label") !== t) { b.setAttribute("aria-label", t); b.firstElementChild.textContent = t; b.tabIndex = own ? 0 : -1; } });
    button();
  }
  /** A scene stands. */
  function stand(n) { there = told2 = n; still = 0; if (auto) told.textContent = NAME[n]; mark(AT[n], PLAN[n].steps ? AT[n] + PLAN[n].pre : stay(n)); if (calm) return; if (!PLAN[n].steps) { flare(); send(TELLS[n], { delay: 160 }); if (auto) trail(TELLS[n]); } }
  /** From the picture (stage.js): how far the scroll is. While the visitor leads, the time goes with it: to the next scene's moment when it goes on, back to the one before when it goes back. */
  wall.track = (to) => {
    x = to; const n = clamp(Math.round(x), 0, LAST), rest = Math.abs(x - n) < 1e-6; name(n); const d = x - px;
    if (Math.abs(d) > 1e-6) { if (there !== -1 && Math.abs(x - there) > 0.01) { there = playing = -1; trail(); air.forEach(fade); }
      if (calm) now = along(x, AT.map((_, i) => i), AT); else if (!auto && !held?.on) { let q = px, w = now; const up = d > 0; while (Math.abs(x - q) > 1e-6) { const e = up ? Math.floor(q + 1e-6) + 1 : Math.ceil(q - 1e-6) - 1, b = up ? Math.min(x, e) : Math.max(x, e); w += ((b - q) / (e - q)) * (AT[e] - w); q = b; } if (Math.abs(d) > 0.3) jump(w); else now = w; ref = cap = w; }
      px = x; show(); }
    if (rest && there !== n && !held?.on) stand(n); else if (rest && auto && told2 !== n) { told2 = n; told.textContent = NAME[n]; } signs();
  };
  /** From what plays: step `i` of scene `n` begins, or (`i` as many as there are) they are over. */
  wall.phase = (n, i, quiet) => {
    const N = PLAN[n].steps.length, here = there === n || (Math.abs(x - n) < 0.01 && !held?.on); if (i < 0 || i >= N) { const was = playing === n; over[n] = i >= N && (!quiet || was) ? 1 : 0; /* (what has not played yet is not over) */ playing = -1; still = 0; trail(); if (here && was && over[n] && !quiet) { mark(stay(n), n < LAST ? stay(n) + 0.6 : ALL); if (n === LAST) { auto = false; jump(ALL); } } else if (here) ref = cap = now; signs(); return wake(); }
    over[n] = 0; playing = n; signs(); if (calm || !here) return; there = n; mark(offset(n, i), offset(n, i + 1)); flare(); const kind = TELLS[n][Math.min(i, TELLS[n].length - 1)]; send(kind, { delay: 160 }); trail(kind);
  };
  wall.lift = (strip, me, quiet) => { const n = STAGE[strip]; if (n !== undefined) wall.phase(n, me.i, quiet); };
  /** A scene from its start. Whether the story then goes on by itself stays as it was: a dot plays, it does not set going. */
  function again(n) { wall.halted = false; over[n] = 0; still = 0; if (n === 0) wall.replay(); else if (n === 4) wall.link.again(); else if (n === 5) wall.sim.again(); else if (n === LAST) wall.finale?.(); else jump(AT[n]); if (PLAN[n].steps) return; mark(AT[n], stay(n)); flare(); send(TELLS[n]); }
  /** The balloon is pressed: on with the story, or, at its end or within a scene that was broken off, this scene once more. */
  function press() { const n = clamp(Math.round(x), 0, LAST); if (calm) return; if (auto) return take(); goOn(); if (n === LAST || (PLAN[n].steps && !over[n] && playing !== n)) again(n); }
  // The story starts by itself and goes on for more than a moment, so there is a button that stops it: the page, the
  // show under way, and what moves by the balloon. Stopped, only this button and the balloon set it going again.
  toggle.addEventListener("click", () => { if (!auto) return press(); take(); wall.halted = true; wall.halt?.(); sway?.pause(); });
  hear.scene.push(() => { wall.halted = false; });
  wall.story = { get auto() { return auto; }, get now() { return now; }, ALL, AT, play: goOn, take, height };
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (sway) seen && !document.hidden && !wall.halted ? sway.play() : sway.pause(); }).observe(nav); document.addEventListener("visibilitychange", () => { then = 0; });
  let sized; addEventListener("resize", () => { lay(); if (auto && there >= 0 && going === undefined) scrollTo({ top: wall.stage.place(there), behavior: "instant" }); clearTimeout(sized); sized = setTimeout(lay, 200); });
  requestAnimationFrame(function first() { if (!nav.clientHeight || !stage.style.getPropertyValue("--wh")) return requestAnimationFrame(first); lay(); });
  // It begins by itself where the page is opened at its start, and nobody has notes, a link or a session here.
  if (!calm && !location.hash && scrollY < 4) auto = true;
  button();

  dots.forEach((b, i) => b.addEventListener("click", () => { if (Math.abs(x - i) < 0.01) return again(i); take(); wall.stage.go(i); }));
  ship.addEventListener("keydown", (e) => { const n = Math.round(x), to = { ArrowUp: n + 1, ArrowRight: n + 1, ArrowDown: n - 1, ArrowLeft: n - 1, Home: 0, End: LAST }[e.key]; if (held) return; if (e.key === "Enter" || e.key === " ") { e.preventDefault(); return press(); } if (to === undefined) return; e.preventDefault(); e.stopPropagation(); take(); wall.stage.go(clamp(to, 0, LAST)); });
  // By hand: the story's time goes with the balloon, and the page with the time.
  const lean = (d) => sail.style.setProperty("--lean", `${d.toFixed(1)}deg`), turns = AT.map((_, i) => i);
  ship.addEventListener("pointerdown", (e) => { if (e.button || held || wall.tool?.adding) return; e.preventDefault(); ship.focus({ preventScroll: true, focusVisible: false }); try { ship.setPointerCapture(e.pointerId); } catch {} held = { id: e.pointerId, x: e.clientX, y: e.clientY, from: height(), home: Math.round(x), at: e.timeStamp, last: 0 }; ["heart", "star", "heart"].forEach((k, i) => setTimeout(() => send(k), i * 240)); });
  ship.addEventListener("pointermove", (e) => {
    if (!held || e.pointerId !== held.id) return; const row = flat(), d = row ? e.clientX - held.x : held.y - e.clientY; if (!held.on && Math.abs(d) < 3) return;
    if (!held.on) { take(); held.on = true; held.cut = wall.hush(); there = playing = -1; trail(); signs(); ship.dataset.held = ""; wall.stage.hold(true); off = vel = 0; }
    now = along(clamp(held.from + d / (row ? nav.clientWidth : nav.clientHeight), 0, 1), rail, AT); held.v = Math.min(LAST, along(now, AT, turns)); show(); name(Math.round(held.v));
    if (!calm) { const fast = (d - held.last) / Math.max(1, e.timeStamp - held.at); lean(clamp(fast * (row ? 9 : -7), -9, 9)); clearTimeout(held.t); held.t = setTimeout(() => lean(0), 70); } held.last = d; held.at = e.timeStamp;
    wall.stage.seek(held.v);
  });
  /** Let go: the page goes to the nearest scene, and the balloon to its dot. `back`: to where both were. Only pressed: the story goes on. */
  function free(back) {
    if (!held) return; const h = held; held = undefined; if (!h.on) return void (back || press()); clearTimeout(h.t); lean(0); delete ship.dataset.held; const n = back ? h.home : clamp(Math.round(h.v), 0, LAST); px = x; wall.stage.hold(false); wall.stage.go(n); jump(AT[n]); if (Math.abs(x - n) < 1e-6) stand(n); signs(); if (n === 0 && h.home === 0 && h.cut) wall.replay();
    name(n); ship.focus({ preventScroll: true, focusVisible: false });
  }
  for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) ship.addEventListener(t, (e) => held?.id === e.pointerId && free(!held.on && t !== "pointerup"));
  addEventListener("keydown", (e) => { if (e.key === "Escape" && held?.on) { e.preventDefault(); e.stopPropagation(); free(true); } }, true);
  /** A dock that somebody has put at the left has the place. */
  const yieldTo = () => { const d = wall.dock.real()?.getBoundingClientRect(), r = nav.getBoundingClientRect(); nav.toggleAttribute("data-away", !!d && d.width > 0 && d.left < r.right + 6 && d.right > r.left - 6 && d.top < r.bottom && d.bottom > r.top); };
  hear.ready.push(() => setTimeout(yieldTo, 400)); addEventListener("pointerup", () => setTimeout(yieldTo, 60)); addEventListener("resize", () => setTimeout(yieldTo, 200));

  }

  /* ---------- 5 the end: the hand draws a star, it becomes a paper one (a link to the repository), and then half of the next balloon:
     that is the only open line, and the visitor's. One number `k` (0 … 1) is the whole play. Before it, `w`: the hand signs with the name. ---------- */
  // The name as the pen goes: its strokes in their order, in a box of 482 x 150; the second o is a small balloon.
  const HANDWRITING = ["M38.9 66.7C34.7 63.5 32.6 57.8 27.3 57.7C20.8 57.4 15.3 60.8 10.9 65.7C6.2 70.9 3.6 76.9 3.9 83.9C4.1 90.1 6.4 96.6 12.1 99.1C17.4 101.4 23.1 98.0 27.3 94.1C33.2 88.6 35.5 82.2 38.4 74.7C42.8 63.5 45.1 54.3 47.7 42.5C49.7 33.2 51.4 25.9 51.1 16.4C51.0 12.2 50.8 4.7 46.7 5.6C41.5 6.7 41.1 13.6 40.0 18.8C37.5 30.1 37.4 39.3 36.7 50.8C36.1 61.6 35.3 70.1 36.6 80.8C37.3 86.9 37.3 93.2 42.2 97.0C45.4 99.6 50.2 96.8 53.4 94.2C65.4 84.1 75.6 76.3 83.4 62.8C86.2 57.9 72.9 63.8 68.7 67.5C63.7 72.1 60.6 77.4 59.9 84.2C59.2 90.5 60.3 96.7 65.0 101.0C68.9 104.7 74.8 104.8 79.7 102.8C85.8 100.4 89.8 95.8 92.6 89.9C95.2 84.4 95.7 78.8 94.0 72.9C92.7 68.3 89.6 64.0 84.9 63.3C81.9 62.9 81.5 68.6 82.7 71.3C84.3 74.7 87.6 77.4 91.4 77.3C96.7 77.1 99.7 72.9 104.4 70.4", "M128.6 53.6C123.2 55.8 117.8 55.7 113.6 59.8C109.0 64.4 106.2 69.7 106.0 76.2C105.7 82.8 107.7 88.8 112.3 93.6C115.9 97.3 121.2 98.7 126.2 97.2C132.5 95.4 136.9 91.1 140.3 85.3C143.7 79.7 144.9 74.0 143.9 67.6C143.1 62.2 140.2 58.0 135.8 54.9C132.1 52.3 127.8 53.8 123.4 53.2", "M188.2 70.2C184.3 66.7 182.5 60.9 177.3 60.4C170.7 59.9 165.1 63.0 160.5 67.7C155.6 72.7 152.7 78.5 152.6 85.6C152.5 91.8 154.3 98.4 159.9 101.2C165.1 103.8 170.9 100.7 175.4 97.0C181.5 91.8 184.1 85.5 187.4 78.1C192.4 67.1 195.1 58.0 198.3 46.3C200.8 37.1 202.8 29.8 203.1 20.3C203.2 16.1 203.5 8.6 199.3 9.2C194.0 10.1 193.3 17.0 191.9 22.1C188.8 33.4 188.2 42.5 187.0 54.1C185.8 64.9 184.5 73.3 185.2 84.1C185.6 90.3 185.3 96.6 190.0 100.7C193.0 103.5 198.2 101.3 201.2 98.4C206.6 93.2 207.8 86.9 211.1 80.2C217.0 68.1 222.2 59.0 226.7 46.4C230.5 36.0 233.3 27.5 233.9 16.5C234.2 12.0 233.7 4.3 229.2 4.9C223.5 5.6 222.4 12.8 220.8 18.2C217.2 30.1 216.4 39.9 215.1 52.2C213.9 63.0 212.7 71.5 213.9 82.2C214.5 88.3 214.9 94.8 220.2 97.9C224.6 100.4 228.8 95.1 233.7 93.6", "M243.0 80.0C245.9 78.7 247.9 76.7 251.0 76.5C255.0 76.2 258.0 77.8 262.0 78.5", "M271.8 67.0C274.1 64.6 275.0 59.4 278.2 60.3C281.6 61.3 281.1 66.1 281.2 69.7C281.3 80.2 279.5 88.3 278.6 98.7C279.9 91.8 279.6 86.2 282.1 79.6C284.6 73.2 287.0 68.0 292.0 63.3C294.9 60.6 299.4 58.3 302.7 60.5C306.6 63.0 306.1 68.2 306.5 72.8C307.0 78.6 304.3 83.1 305.1 88.8C305.7 92.6 306.4 97.3 310.1 98.1C314.6 99.0 318.1 95.4 321.5 92.2C331.6 82.6 341.3 75.8 347.2 63.1C349.6 58.2 336.9 64.3 332.9 68.0C328.0 72.6 325.1 77.8 324.5 84.5C323.9 90.6 325.2 96.7 329.8 100.9C333.7 104.4 339.4 104.4 344.3 102.4C350.2 99.9 354.0 95.4 356.7 89.5C359.2 84.0 359.6 78.6 357.8 72.8C356.4 68.4 353.3 64.2 348.6 63.7C345.8 63.3 345.4 68.9 346.7 71.5C348.3 74.8 351.6 77.4 355.3 77.2C360.5 76.9 363.4 72.7 367.9 70.2", "M387.0 22.0C385.0 32.1 383.0 39.8 381.5 50.0C379.9 60.7 377.9 69.1 378.3 80.0C378.5 86.4 378.1 93.3 383.3 97.0C387.4 99.9 392.0 94.9 396.6 93.0C397.9 92.5 398.3 91.0 399.5 90.4C405.3 87.3 410.8 86.8 415.9 82.8C420.8 79.1 425.6 75.5 426.7 69.5C427.5 65.2 424.5 59.9 420.2 59.2C414.6 58.3 409.6 61.8 405.8 66.2C401.5 71.2 399.2 76.8 399.4 83.4C399.6 89.7 401.7 95.8 407.0 99.1C411.7 102.0 417.2 99.9 422.1 97.6C428.1 94.7 431.2 89.9 435.8 85.1C439.7 81.2 442.4 77.8 445.8 73.4C450.2 67.6 453.2 62.7 457.4 56.8C456.5 60.9 453.6 64.3 454.9 68.4C456.6 74.1 463.4 75.7 464.9 81.5C466.2 86.7 465.7 92.4 462.0 96.3C458.0 100.4 452.3 101.2 446.6 100.5C442.0 100.0 439.7 95.9 435.9 93.2", "M362.0 60.0C368.1 58.4 372.7 56.1 379.0 55.5C386.9 54.8 393.1 56.1 401.0 56.5", "M8.0 133.5C12.7 132.2 16.1 130.2 20.9 130.0C25.7 129.7 29.3 131.2 33.9 132.3C38.6 133.4 42.0 136.5 46.8 136.3C51.8 136.1 55.2 133.2 59.8 131.1C64.5 128.9 67.5 124.8 72.7 124.5C77.8 124.3 81.0 128.0 85.7 130.0C90.3 132.0 93.6 135.7 98.6 135.5C103.8 135.3 106.9 131.3 111.6 129.0C116.2 126.7 119.3 122.7 124.5 122.6C129.6 122.4 132.8 126.1 137.4 128.1C142.1 130.2 145.3 133.9 150.4 133.8C155.6 133.6 158.7 129.7 163.3 127.4C168.0 125.2 171.1 121.3 176.3 121.2C181.4 121.1 184.6 124.8 189.2 126.9C193.9 129.0 197.1 132.8 202.2 132.7C207.3 132.7 210.4 128.8 215.1 126.6C219.8 124.4 222.9 120.5 228.1 120.5C233.2 120.5 236.3 124.3 241.0 126.5C245.7 128.7 248.8 132.5 253.9 132.5C259.1 132.5 262.2 128.7 266.9 126.6C271.5 124.5 274.7 120.7 279.8 120.7C285.0 120.8 288.1 124.7 292.8 126.9C297.4 129.2 300.6 133.1 305.7 133.2C310.8 133.3 314.0 129.5 318.7 127.4C323.3 125.4 326.5 121.6 331.6 121.8C336.8 121.9 339.9 125.8 344.6 128.1C349.2 130.4 352.3 134.4 357.5 134.6C362.6 134.7 365.8 131.0 370.4 129.0C375.1 127.0 378.3 123.3 383.4 123.5C388.6 123.7 391.6 127.8 396.3 130.0C400.9 132.1 404.2 135.3 409.3 135.5C414.2 135.8 417.5 132.4 422.2 131.1C426.8 129.9 430.4 128.5 435.2 128.7C440.0 128.9 443.4 131.3 448.1 132.3C452.7 133.2 456.4 133.7 461.1 133.9C465.7 134.1 469.3 133.6 474.0 133.5"];
  const yours = $("yours"), wish = $("wish"), STAR = "M50 3.5C54.5 14 58 24.5 62.6 34.6 73.5 36 85 36.6 96.6 38.4 88 46.6 79.2 54 71 62 73.4 73 76.6 84.2 78.6 95.4 68.8 90 59.6 84 50 78.4 40.2 84.2 30.8 90 21 95.8 23 84.4 26.2 73.4 28.6 62.2 20.4 54.2 11.8 46.8 3.4 38.8 14.8 36.8 26.2 36.2 37.4 34.4 41.6 24 45.6 13.8 50 3.5";
  const HALF = "M80 6C15 5-39 93 60 168L65 189 65.5 205Q66 211 72 211L89 210.5Q95 210 95 204L96 189 101 168C160.4 120.9 162.9 69.9 140.8 38";
  const touch = !matchMedia("(hover:hover) and (pointer:fine)").matches, WHOLE = touch ? `${HALF}C126.5 17.5 105 7.2 80 6` : HALF; // (who can't draw here sees it finished)
  const written = `<g class="signed">${[["#070430", 6.2, 'stroke-opacity=".22" transform="translate(1.6 3.4)"'], 0, ["#ffc53d", 6.2, ""]].map((q) => q ? `<g fill="none" stroke="${q[0]}" stroke-width="${q[1]}" stroke-linecap="round" stroke-linejoin="round" ${q[2]}>${HANDWRITING.map((d) => `<path d="${d}"/>`).join("")}</g>` : `<g class="ball" transform="translate(124.4 77) rotate(4)"><clipPath id="oc"><ellipse rx="18" ry="21"/></clipPath><g clip-path="url(#oc)"><path d="M-19-22H19V22H-19Z" fill="#e2341f"/><path d="M-10-22C-14-6-12 8-5 22H5C12 8 14-6 10-22Z" fill="#fff0d2"/><path d="M-3.8-22C-5-6-4.5 8-2 22H2C4.5 8 5-6 3.8-22Z" fill="#ff5138"/></g><path d="M-7.5 23.5L-4.6 31M7.5 23.5L4.6 31" stroke="#f3c890" stroke-width="1.5" fill="none"/><path d="M-5.6 30.6h11.2v5.6a2.4 2.4 0 0 1-2.4 2.4h-6.4a2.4 2.4 0 0 1-2.4-2.4z" fill="#c97237"/></g>`).join("")}</g>`;
  yours.innerHTML = `<g><g class="done" style="opacity:0">${$("ship").querySelector("svg").innerHTML.replaceAll("bt", "by")}</g><path class="ring" d="${WHOLE}" fill="none" stroke="#ffc53d" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round"/></g><g><path d="M3 2.4v21.2l5.7-5.2 3.5 8.3 4.3-1.8-3.5-8.2h7.6z" fill="#0b0b0c" stroke="#fff" stroke-width="1.9" stroke-linejoin="round"/></g>` + written;
  wish.firstElementChild.innerHTML = `<defs><radialGradient id="wg"><stop offset=".3" stop-color="#ffd97a" stop-opacity=".5"/><stop offset="1" stop-color="#ffd97a" stop-opacity="0"/></radialGradient></defs><circle cx="50" cy="52" r="88" fill="url(#wg)"/><g><path d="${STAR}Z" transform="translate(3 9)" fill="#070430" fill-opacity=".14"/><path d="${STAR}Z" transform="translate(2 4)" fill="#070430" fill-opacity=".2"/><path class="paper" d="${STAR}Z"/></g><path class="line" d="${STAR}" pathLength="1"/>`;
  const all = yours.children[0], hand = yours.children[1], done = all.firstElementChild, ring = all.children[1], long = ring.getTotalLength(), [, glow, paper, line] = wish.firstElementChild.children, words = wish.lastElementChild, around = line.getTotalLength();
  const T = 1640; let raf = 0, k = 0, h = 0, was, been = false, broke = false, small = false, at = { x: 0, y: 0, k: 1 }, sky = { x: 0, y: 0, k: 1 }, love = { x: 0, y: 0, k: 1 };
  line.setAttribute("stroke-dasharray", "1 1");
  const onStar = (f) => { const p = line.getPointAtLength(f * around); return [sky.x + p.x * sky.k, sky.y + p.y * sky.k]; }, ends = ring.getPointAtLength(long), onRing = () => [at.x + ends.x * at.k, at.y + ends.y * at.k];
  const hold = (p) => hand.setAttribute("transform", `translate(${(p[0] - 3.4 * at.k).toFixed(2)} ${(p[1] - 2.6 * at.k).toFixed(2)}) scale(${(0.95 * at.k).toFixed(3)})`);
  /** The star: drawn, then paper. */
  function draw(v) {
    const a = ease(part(v, 0, 0.72)), full = ease(part(v, 0.7, 1));
    line.setAttribute("stroke-dashoffset", String(1 - a)); line.style.opacity = v > 0 ? 1 - full : 0; paper.style.opacity = full; paper.style.transform = `scale(${(1 + 0.09 * Math.sin(full * Math.PI)).toFixed(4)})`; glow.style.opacity = (full * (1 + 0.8 * Math.sin(Math.min(1, full) * Math.PI))) / 1.8; words.style.opacity = full; words.style.translate = `${((1 - full) * -6).toFixed(2)}px 0`;
    hold(onStar(a)); hand.style.opacity = 1;
  }
  /** The next balloon, begun and left to the visitor; whole where nobody can draw. */
  function wait(o) { ring.style.opacity = touch || small ? 0 : o; done.style.opacity = touch && !small ? o : 0; all.setAttribute("transform", `translate(${at.x} ${at.y - (touch ? 9 * at.k : 0)}) scale(${at.k})`); }

  // The heart: drawn in one line, it becomes paper, beats twice, takes a breath, and blows up over the whole window; then it opens from its middle, and the
  // page is there again, with the next balloon. `h`: milliseconds since the star.
  const HEART = [50, 20, 46, 11, 38, 6, 29, 6, 16, 6, 5, 16, 5, 31, 5, 50, 22, 68, 50, 91, 78, 68, 95, 50, 95, 31, 95, 16, 84, 6, 71, 6, 62, 6, 54, 11, 50, 20], MID = [50, 47];
  /** The heart's outline, `s` times as large, with its middle at x, y. */
  const outline = (x, y, s) => { let d = ""; for (let i = 0; i < HEART.length; i += 2) d += `${i === 0 ? "M" : i % 6 === 2 ? "C" : " "}${(x + (HEART[i] - MID[0]) * s).toFixed(1)} ${(y + (HEART[i + 1] - MID[1]) * s).toFixed(1)}`; return d + "Z"; }, SHAPE = outline(...MID, 1);
  const PEN = 380, FULL = 1400, BEAT = 1820, BREATH = 2720, BLOW = 3150, RED = 4050, OPEN = 4350, END = 5150, SOFT = 7; // (its shadow: so many thin layers)
  const heart = document.createElementNS(NS, "g"); heart.setAttribute("class", "love"); heart.innerHTML = `<defs><linearGradient id="hf" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="100" y2="100"><stop stop-color="#ff5a3c"/><stop offset=".5" stop-color="#ee3f4f"/><stop offset="1" stop-color="#f2608f"/></linearGradient><linearGradient id="hl" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="100" y2="100"><stop offset=".1" stop-color="#fff" stop-opacity=".4"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#2a0a3a" stop-opacity=".16"/></linearGradient></defs><g><path d="${SHAPE}" transform="translate(3 9)" fill="#070430" fill-opacity=".14"/><path d="${SHAPE}" transform="translate(2 4)" fill="#070430" fill-opacity=".2"/><path d="${SHAPE}" fill="url(#hf)"/><path d="${SHAPE}" fill="url(#hl)"/></g><path d="${SHAPE}" fill="none" stroke="#ffc53d" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/>`; yours.insertBefore(heart, hand);
  const [, body, trace] = heart.children, girth = trace.getTotalLength(), onHeart = (f) => { const p = trace.getPointAtLength(f * girth); return [love.x + p.x * love.k, love.y + p.y * love.k]; }; trace.setAttribute("stroke-dasharray", `${girth} ${girth + 9}`);
  const thump = (q) => Math.sin(Math.PI * q ** 0.62) * (1 - 0.3 * q), size = () => 1 + 0.13 * thump(part(h, BEAT, BEAT + 420)) + 0.1 * thump(part(h, BEAT + 460, BEAT + 880)) - 0.13 * ease(part(h, BREATH, BLOW));
  const next = make("div", "st-next"); next.setAttribute("aria-hidden", "true"); yours.after(next); // (what a visitor draws on the half balloon is a note on this, and goes along with it)
  let cover, blown = false, gone; // the sheet over the window, whether it did blow up, and when it was left instead
  /** Nothing of this while somebody does something here. */
  const free = () => !(wall.asking > 0) && !document.hidden && !wall.busy && !wall.tool?.adding && !wall.menu && !(getSelection()?.toString()) && !sheetWho.hasAttribute("data-open");
  function unfold() {
    const el = make("div", "bloom"), r = yours.getBoundingClientRect(), INKS = ["#ffd3da", "#ffe9c4", "#ff9fb4", "#ffc53d", "#ffe3e8", "#ffb3a0", "#ffd3da"]; el.setAttribute("aria-hidden", "true"); el.innerHTML = "<i></i>".repeat(SOFT) + "<i><b></b><u></u></i>" + INKS.map((c) => `<svg viewBox="0 0 100 100"><path d="${SHAPE}" transform="translate(4 9)" fill="#5a0a28" fill-opacity=".22"/><path d="${SHAPE}" fill="${c}"/></svg>`).join("");
    const x = r.x + love.x + MID[0] * love.k, y = r.y + love.y + MID[1] * love.k, X = innerWidth, Y = innerHeight, s0 = love.k * size(), far = Math.hypot(Math.max(x, X - x), Math.max(y, Y - y));
    // (each small one: its direction, how far it stays from the middle while all is red, its size, how it turns)
    const bits = [[-2.62, 0.62, 34, -14], [-1.95, 0.4, 24, 10], [-0.95, 0.52, 40, 16], [-0.28, 0.7, 26, -8], [0.42, 0.44, 30, 12], [1.35, 0.5, 22, -12], [2.45, 0.56, 38, 9]].map(([a, d, size, turn]) => { const c = Math.cos(a), s = Math.sin(a), room = Math.min(c > 0 ? (X - x) / c : -x / (c || 1), s > 0 ? (Y - y) / s : -y / (s || 1)); return { c, s, stay: room * (0.35 + d * 0.75), size: size * clamp(X / 1300, 0.62, 1.15), turn }; });
    document.body.append(el); cover = { el, x, y, X, Y, s0, s1: far / 25, sheets: [...el.querySelectorAll("i")], face: el.querySelector("b"), light: el.querySelector("u"), svgs: [...el.querySelectorAll("svg")], bits };
  }
  function bloom() {
    const { x, y, X, Y, s0, s1, sheets, face, light, svgs, bits } = cover, a = part(h, BLOW, RED), o = part(h, OPEN, END), s = s0 * (s1 / s0) ** (a ** 1.35), hole = o > 0 ? s1 * o ** 2.3 : 0, lift = Math.min(3.4, s0 * (s / s0) ** 0.5), all = `M0 0H${X}V${Y}H0Z`;
    for (let i = 0; i < SOFT; i++) { const q = (i + 1) / SOFT, dx = 3.6 * q * lift, dy = 9 * q * lift; sheets[i].style.clipPath = hole ? `path(evenodd, "${all}${outline(x + dx, y + dy, hole)}")` : `path("${outline(x + dx, y + dy, s)}")`; }
    sheets[SOFT].style.clipPath = hole ? `path(evenodd, "${all}${outline(x, y, hole)}")` : `path("${outline(x, y, s)}")`; face.style.transform = `translate(${(x - MID[0] * s).toFixed(1)}px,${(y - MID[1] * s).toFixed(1)}px) scale(${(s / 10).toFixed(4)})`; light.style.opacity = ease(part(a, 0.35, 1)).toFixed(3);
    bits.forEach((b, i) => { const drift = part(h, BLOW, END), out = s * 26, r = Math.max((out * b.stay) / (out + b.stay * 0.5) * 1.15 + 26 * drift, hole * 46 + b.size), q = ease(part(a, 0.12, 0.6)); svgs[i].style.opacity = q.toFixed(3); svgs[i].style.transform = `translate(${(x + b.c * r).toFixed(1)}px,${(y + b.s * r).toFixed(1)}px) rotate(${(b.turn * (0.4 + drift)).toFixed(1)}deg) scale(${((b.size / 100) * (0.4 + 0.6 * q)).toFixed(3)})`; });
  }
  /** The sheet goes: over, or left in the middle (then it fades). */
  function fold(soft) { if (!cover) return; const { el } = cover; cover = undefined; if (!soft) return el.remove(); el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, easing: "ease-out", fill: "forwards" }).onfinish = () => el.remove(); }
  function beat() {
    const a = ease(part(h, PEN, FULL)), full = ease(part(h, FULL - 40, FULL + 330)), over = ease(part(h, 0, PEN)), aside = ease(part(h, FULL + 60, FULL + 420)), leave = gone === undefined ? 0 : ease(part(h, gone, gone + 520)), red = h >= RED;
    if (h >= BLOW && !blown && gone === undefined) { been = true; if (free()) { blown = true; unfold(); } else gone = h; }
    trace.setAttribute("stroke-dashoffset", String(girth * (1 - a))); trace.style.opacity = h > PEN ? 1 - full : 0; body.style.opacity = full; heart.style.opacity = h < BLOW ? 1 : gone === undefined ? 0 : 1 - leave; const z = size() * (1 + 0.09 * Math.sin(full * Math.PI)); body.style.transform = `translate(${MID[0]}px,${MID[1]}px) scale(${z.toFixed(4)}) translate(${-MID[0]}px,${-MID[1]}px)`;
    const s = onStar(1), first = onHeart(0), wide = 74 * love.k; let p = h < PEN ? [s[0] + (first[0] - s[0]) * over, s[1] + (first[1] - s[1]) * over - Math.sin(over * Math.PI) * 16] : onHeart(a); p = [p[0] + wide * aside, p[1] + wide * 0.86 * aside];
    if (gone !== undefined) { const e = onRing(); p = [p[0] + (e[0] - p[0]) * leave, p[1] + (e[1] - p[1]) * leave]; hand.style.opacity = touch || small ? 1 - leave : 1; wait(leave); } else { wait(red ? 1 : 0); if (red) p = onRing(); hand.style.opacity = red && (touch || small) ? 0 : 1; } hold(p);
    if (cover) { if (h >= END) fold(); else bloom(); }
  }
  /** All of it as it stands in the end. */
  function whole() { w = k = 1; h = END; sign(1); draw(1); fold(); trace.style.opacity = 0; heart.style.opacity = calm ? 1 : 0; body.style.opacity = 1; body.style.transform = ""; wait(1); hold(onRing()); hand.style.opacity = touch || small ? 0 : 1; }
  /** Nothing of it yet. */
  function none() { w = k = h = 0; gone = undefined; blown = false; sign(0); draw(0); fold(); heart.style.opacity = trace.style.opacity = body.style.opacity = 0; wait(0); hand.style.opacity = 0; }
  // The signature: longer strokes go quicker, the pen is lifted between two of them, a moment longer around the hyphen.
  const signed = yours.lastElementChild, ball = signed.children[1], shades = [...signed.children[0].children], lines = [...signed.children[2].children], lens = lines.map((l) => l.getTotalLength()), SIGN = 2900; let w = 0, mark = { x: 0, y: 0, k: 1 }, fell = 0;
  const beats = (() => { const rest = [0, 0.05, 0.35, 0.75, 0.75, 0.35, 0.35, 0.8], sum = lens.map((l) => l ** 0.68), whole = sum.reduce((p, q) => p + q, 0), gap = rest.map((r) => r * 0.055), room = 1 - gap.reduce((p, q) => p + q, 0); let t = 0; return sum.map((s, i) => { const a = (t += gap[i]), b = (t += (s / whole) * room); return [a, b]; }); })();
  lines.forEach((l, i) => { for (const e of [l, shades[i]]) e.setAttribute("stroke-dasharray", `${lens[i]} ${lens[i] + 20}`); });
  const pace = (q) => q * 0.55 + ease(q) * 0.45, onName = (i, f) => { const p = lines[i].getPointAtLength(f * lens[i]); return [mark.x + p.x * mark.k, mark.y + p.y * mark.k]; };
  function sign(v) {
    let p; lines.forEach((l, i) => { const [a, b] = beats[i], q = pace(part(v, a, b)); for (const e of [l, shades[i]]) { e.setAttribute("stroke-dashoffset", String(lens[i] * (1 - q))); e.style.visibility = v > a || v >= 1 ? "visible" : "hidden"; } if (v >= a && v <= b) p = onName(i, q); else if (i && v > beats[i - 1][1] && v < a) { const c = ease(part(v, beats[i - 1][1], a)), s = onName(i - 1, 1), z = onName(i, 0); p = [s[0] + (z[0] - s[0]) * c, s[1] + (z[1] - s[1]) * c - Math.sin(c * Math.PI) * 5 * mark.k]; } });
    const full = ease(part(v, beats[1][1] - 0.01, beats[1][1] + 0.12)); ball.style.opacity = full; if (v > 0 && v < 1) hand.setAttribute("transform", `translate(${((p ??= onName(0, 0))[0] - 3).toFixed(2)} ${(p[1] - 2.4).toFixed(2)}) scale(${clamp(mark.k * 1.1, 0.6, 1.1).toFixed(3)})`); return p;
  }
  /** Now and then a spark falls from the pen. */
  function spill(p, t) { if (!p || t - fell < 230 || touch) return; fell = t; const g = document.createElementNS(NS, "g"), s = 0.2 + Math.random() * 0.14, dx = (Math.random() - 0.5) * 22; g.innerHTML = '<path d="M14 1.8C15.6 9.4 18.6 12.4 26.2 14 18.6 15.6 15.6 18.6 14 26.2 12.4 18.6 9.4 15.6 1.8 14 9.4 12.4 12.4 9.4 14 1.8Z" fill="#ffdf8f"/>'; yours.insertBefore(g, hand); g.animate([{ transform: `translate(${p[0]}px,${p[1] + 4}px) scale(${s * 0.4})`, opacity: 0 }, { transform: `translate(${p[0] + dx * 0.4}px,${p[1] + 9}px) scale(${s})`, opacity: 0.95, offset: 0.2 }, { transform: `translate(${p[0] + dx}px,${p[1] + 34}px) rotate(${dx * 5}deg) scale(${s * 0.5})`, opacity: 0 }], { duration: 950, easing: "ease-in", fill: "both" }).onfinish = () => g.remove(); }
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  wall.finale = () => { been = false; play(); };
  const yell = () => { if (wish.dataset.said) return; wish.dataset.said = "1"; wall.say?.("Your turn."); };
  /** Once for each time the scene is played: who only comes back finds it as it stands in the end. Broken off and not left, it goes on where it was. */
  function play() {
    stop(); if (wall.story?.auto) been = broke = false; if (calm || been) { whole(); been = true; broke = false; wall.phase(6, 3); return void wall.phase(6, 4); }
    if (!broke) none(); broke = false; was = undefined; let step = w < 1 ? 0 : k < 1 ? 1 : h < BLOW ? 2 : 3; wall.phase(6, step); const on = (n) => { if (n > step) wall.phase(6, (step = n)); };
    raf = requestAnimationFrame(function f(t) {
      const dt = wall.paused ? 0 : Math.min(50, t - (was ?? t)); was = t; raf = requestAnimationFrame(f);
      if (w < 1) { w = Math.min(1, w + dt / SIGN); hand.style.opacity = 1; spill(sign(w), t); if (w >= 1) on(1); return; }
      if (k < 1) { k = Math.min(1, k + dt / T); draw(k); if (k >= 1) { wish.dataset.done = "1"; on(2); } return; }
      h = Math.min(END, h + dt); if (h >= BLOW) on(3); if (h >= RED) yell(); beat(); if (h >= END) { stop(); wall.phase(6, 4); }
    });
  }
  /** Beside the balloon in the free sky; where that is too narrow, the star stands above its words, on a phone at the left. */
  function place(geo) { const narrow = box.clientWidth < 420;
    const top = Math.max(16, 14 * geo.sk), s = Math.min(1.36 * geo.sk, (geo.hill - top - 12) / 206, narrow ? (box.clientWidth * 0.19) / 80 : 9); at = { x: geo.x - 80 * s, y: geo.y + top - 6 * s, k: s }; all.setAttribute("transform", `translate(${at.x} ${at.y}) scale(${s})`); next.style.cssText = `left:${at.x.toFixed(1)}px;top:${at.y.toFixed(1)}px;width:${(160 * s).toFixed(1)}px;height:${(222 * s).toFixed(1)}px;scale:${next.style.scale}`;
    // The signature: in the free sky at the left, below the two small balloons; where the text below has another place (phones), large on the dark hill.
    { const W = box.clientWidth - 2 * geo.y, H = box.clientHeight - 2 * geo.y, low = $("limits").classList.contains("flat"), roof = low ? 0.725 * H : 0.31 * H, foot = low ? H - 0.03 * H : geo.hill - 18, m = Math.min((low ? 0.62 : 0.345) * W / 482, Math.max(20, foot - roof) / 150); mark = { x: geo.y + (low ? (W - 482 * m) / 2 : 0.052 * W), y: geo.y + roof + (foot - roof - 150 * m) * (low ? 0.5 : 0.62), k: m }; signed.setAttribute("transform", `translate(${mark.x.toFixed(1)} ${mark.y.toFixed(1)}) scale(${m.toFixed(4)})`); }
    const pad = geo.y; const right = [geo.x + 80 * s + 12, Math.min(box.clientWidth - pad - 14, geo.x + 430 * geo.sk)], left = [pad + 12, geo.x - 84 * s - 8], [l, r] = geo.hill < 150 ? [pad + 8, box.clientWidth - pad - 8] : right[1] - right[0] > 132 ? right : left, room = r - l, size = geo.hill < 150 ? clamp(geo.hill - 14, 24, 44) : clamp(98 * geo.sk, 44, 118); small = geo.hill < 150; wish.toggleAttribute("data-tall", !small); wish.toggleAttribute("data-left", l === left[0]); box.style.setProperty("--pale", small || l === left[0] ? 0 : 1);
    wish.style.setProperty("--star", `${size.toFixed(1)}px`); wish.style.maxWidth = `${room}px`; const w = wish.offsetWidth, h = wish.offsetHeight; wish.style.left = `${(l + Math.max(0, (room - w) * 0.42)).toFixed(1)}px`; wish.style.top = `${(geo.y + (small ? Math.max(2, (geo.hill - h) / 2 - 2) : Math.max(12, geo.hill * 0.27 - h / 2 + 6 * geo.sk))).toFixed(1)}px`; const p = wish.firstElementChild; sky = { x: wish.offsetLeft + p.clientLeft + p.parentElement.clientLeft + (wish.hasAttribute("data-tall") ? (w - size) / 2 : 8), y: wish.offsetTop + (wish.hasAttribute("data-tall") ? 6 : (h - size) / 2), k: size / 100 };
    // The heart: above the moon, where the balloon will be; without motion a small one at the right of the name.
    { const m = calm ? clamp(0.5 * sky.k, 0.2, 0.6) : clamp(1.15 * sky.k, 0.4, 1.36); love = calm ? { x: mark.x + 482 * mark.k + 6, y: mark.y + 70 * mark.k - 50 * m, k: m } : { x: geo.x - 50 * m, y: geo.y + Math.max(8, geo.hill * 0.44 - 50 * m), k: m }; heart.setAttribute("transform", `translate(${love.x.toFixed(1)} ${love.y.toFixed(1)}) scale(${m.toFixed(4)})`); }
    wall.join?.go();
  }
  wall.end = (seen, geo, start) => {
    if (geo && (seen > 0 || !at.x)) { place(geo); if (!raf && !broke) been || calm ? whole() : none(); } if (start) return play(); if (seen < 1 && raf) { stop(); fold(true); broke = !been; } if (seen === 0 && broke) { broke = false; none(); }
    for (const e of [yours, wish]) { e.style.opacity = seen; e.style.visibility = seen ? "visible" : "hidden"; } wish.inert = seen < 1; next.style.scale = seen < 1 || touch ? "0" : "none";
  };

  /* ---------- 6 the picture goes along to the questions: with the scroll the window gets smaller and glides into the left column, under the word
     "Questions"; the sky with the name, the balloon and the star stays, the ground with its small print goes. One number, `p` (0 … 1), and nothing else.
     On a phone it does not go along (`--alone`, real.css): `p` stays 0 and the stage scrolls away. ---------- */
  {
    const stage = $("stage"), ask = $("questions"), list = ask.querySelector(".asked"), word = ask.querySelector("h2"), band = stage.querySelector(".band"), nav = $("tracker"); let G, p = -1, past = 0, key; // (`key`: how the window and what is in it stood when the way was planned: a phone has another window for the last scene)
    const stars = () => [...(($("cut").shadowRoot ?? $("cut")).querySelectorAll(".stars > *"))];
    /** Where it goes: in px of the unscaled window. */
    function plan() {
      const w = box.clientWidth, h = box.clientHeight, rim = parseFloat(getComputedStyle($("win")).paddingLeft), S = stage.clientHeight, one = list.offsetLeft < 0.4 * innerWidth, alone = getComputedStyle(ask).getPropertyValue("--alone").trim() === "1", top = box.offsetTop, left = box.offsetLeft, u = innerWidth / 1440;
      const name = [mark.x, calm ? love.x + 96 * love.k : mark.x + 482 * mark.k], ship = [at.x, at.x + 160 * at.k], low = mark.y > at.y + 190 * at.k, wide = wish.offsetWidth, tag = wish.lastElementChild.offsetWidth, mid = wish.offsetLeft + wide / 2;
      const col = one ? w : list.offsetLeft - left - Math.max(28, 40 * u), from = one ? parseFloat(getComputedStyle(stage).gridTemplateRows) + 6 : parseFloat(getComputedStyle(word).top) + word.offsetHeight + 20, tail = document.querySelector(".foot-line").offsetHeight, room = one ? S / 3 : S - from - 24 - tail; document.documentElement.style.setProperty("--foot", `${tail}px`); /* (in one column "Questions" stands below other words) */ ask.style.scrollMarginTop = one && !alone ? `${(from + room + 30 - word.offsetTop).toFixed(0)}px` : "";
      let k = 0.7, near = 0, star = 0, cl = 0, cr = 0, cb = 0;
      for (let i = 0; i < 4; i++) { // (the words at the star stay readable, and what they need depends on the size)
        const label = Math.min(1.7, Math.max(1, 13.2 / (15 * k))); if (!low) { near = Math.max(0, ship[0] - name[1] - 0.03 * w); star = Math.min(0, ship[1] + 0.012 * w + (tag * label) / 2 - mid, w - rim - 14 - (tag * label) / 2 - mid); } else star = Math.max(0, rim + 9 + (tag * label) / 2 - mid);
        const l = low ? 0 : name[0] + near - 0.035 * w, r = low ? w : Math.min(w, mid + star + (tag * label) / 2 + 0.03 * w + rim), foot = low ? h : Math.min(h, at.y + 215 * at.k + 0.13 * h);
        cl = Math.max(0, l - rim); cr = Math.max(0, w - r); cb = Math.max(0, h - foot); k = Math.min(1, col / (w - cl - cr), room / (h - cb)); G = { cl, cr, cb, k, near, star, label, top, left, S, one, alone, from, x: one ? (col - (w - cl - cr) * k) / 2 : 0, veil: one ? from + (h - cb) * k + 22 : top - box.offsetTop + parseFloat(getComputedStyle(stage).gridTemplateRows) + 14, end: ask.offsetTop };
      }
      // (small stars that the words, larger now, would touch, go)
      const o = box.getBoundingClientRect(), z = o.width / w, e = wish.lastElementChild, half = (tag * G.label) / 2 + 12 / k, y0 = wish.offsetTop + e.offsetTop - 12 / k, y1 = wish.offsetTop + e.offsetTop + e.offsetHeight * G.label + 12 / k, x0 = mid + G.star;
      G.dim = stars().map((s) => { const r = s.getBoundingClientRect(), a = (r.x - o.x) / z, b = (r.right - o.x) / z, c = (r.y - o.y) / z, d = (r.bottom - o.y) / z; return b > x0 - half && a < x0 + half && d > y0 && c < y1; });
    }
    function go() {
      const now = [box.clientWidth, box.clientHeight, box.offsetTop, stage.clientHeight, at.x, at.k, mark.x, mark.k, wish.offsetLeft, wish.offsetWidth].map(Math.round).join(); if (now !== key) { key = now; p = -1; plan(); } past = scrollY - ask.offsetTop; const s = past / G.S, q = G.alone ? 0 : calm ? (s > 0.3 ? 1 : 0) : clamp(s / 0.6, 0, 1);
      if (G.alone) wall.asking = past + G.S > 8 ? 1 : 0; // (the stage is leaving: nothing plays over the questions)
      if (q === p) return; p = q; const e = ease(p), on = p > 0, st = box.style, k = 1 + (G.k - 1) * e;
      stage.toggleAttribute("data-ask", on); box.toggleAttribute("data-ask", on); if (!G.alone) wall.asking = p; wall.aside = 1 - part(p, 0, 0.4); const lim = $("limits"); if (wall.stage.x >= 6 && !lim.classList.contains("flat")) { lim.style.opacity = wall.aside; lim.style.visibility = wall.aside > 0 ? "visible" : "hidden"; }
      for (const [n, v] of [["--cl", G.cl], ["--cr", G.cr], ["--cb", G.cb]]) st.setProperty(n, `${(v * e).toFixed(2)}px`); st.transform = on ? `translate(${(G.x * e - G.cl * e * k).toFixed(2)}px,${((G.from - G.top) * e).toFixed(2)}px) scale(${k.toFixed(5)})` : "";
      stars().forEach((s, i) => { s.style.opacity = G.dim[i] ? 1 - e : ""; }); for (const g of calm ? [signed, heart] : [signed]) g.style.translate = `${(G.near * e).toFixed(2)}px 0`; wish.style.translate = `${(G.star * e).toFixed(2)}px 0`; wish.style.setProperty("--label", (1 + (G.label - 1) * e).toFixed(4));
      stage.style.setProperty("--ask", e.toFixed(3)); stage.style.setProperty("--lit", (1 - e).toFixed(3)); stage.style.setProperty("--veil", `${G.veil.toFixed(1)}px`); ask.style.setProperty("--here", part(p, 0.6, 1).toFixed(3)); ask.style.setProperty("--there", p > 0.6 ? "visible" : "hidden");
      band.style.opacity = 1 - part(p, 0, 0.42); band.style.visibility = p > 0.42 ? "hidden" : ""; band.inert = p > 0.2; nav.style.opacity = on ? 1 - part(p, 0.8, 1) : ""; nav.style.visibility = p >= 1 ? "hidden" : "";
    }
    addEventListener("scroll", go, { passive: true }); addEventListener("resize", () => { if (past > 0) scrollTo({ top: ask.offsetTop + past, behavior: "instant" }); /* (who reads the questions stays with them) */ setTimeout(() => { key = undefined; go(); }, 260); }); wall.join = { go, get plan() { return G; } };
    setTimeout(go, 600);
    // Opened at an address with a place in it: once everything has its size, the page stands there (unless the visitor has moved it by then).
    let theirs = false; for (const t of ["wheel", "touchstart", "pointerdown", "keydown"]) addEventListener(t, () => (theirs = true), { capture: true, passive: true, once: true });
    const arrive = () => { const e = !theirs && location.hash.length > 1 && document.getElementById(location.hash.slice(1)); if (e) { go(); e.scrollIntoView({ behavior: "instant" }); } }; if (document.readyState === "complete") setTimeout(arrive); else addEventListener("load", () => setTimeout(arrive)); setTimeout(arrive, 620);
  }

  /* ---------- 7 the questions: an answer opens and closes softly; only what is below it moves ---------- */
  for (const d of document.querySelectorAll(".asked details")) {
    const body = d.querySelector(".answer"); let run;
    d.firstElementChild.addEventListener("click", (e) => {
      if (calm) return; e.preventDefault(); const open = !d.hasAttribute("data-open"), from = d.open ? body.offsetHeight : 0; run?.cancel(); d.toggleAttribute("data-open", open); if (open) d.open = true; const full = body.scrollHeight;
      run = body.animate([{ height: `${from}px`, opacity: from ? 1 : 0 }, { height: open ? `${full}px` : "0px", opacity: +open }], { duration: 360, easing: "cubic-bezier(.22,1,.36,1)" }); run.onfinish = () => { run = undefined; if (!open) d.open = false; };
    });
    d.addEventListener("toggle", () => run || d.toggleAttribute("data-open", d.open)); // (found by the browser's search, say)
  }
})();
