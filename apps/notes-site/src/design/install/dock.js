// How the real dock gets from one choice to the next. Each choice puts the tool on the page anew, so what is seen on the way is a picture of the
// dock, made of its own parts: from the old place it folds into its blue +, the + glides over, and it unfolds from there, always upright (as on
// the home). Where it stays in its place (another theme, a button more), its parts move to where they belong. The real one is there again at the end.
window.travel = (() => {
  const clamp = (v) => Math.min(1, Math.max(0, v)), part = (v, a, b) => clamp((v - a) / (b - a)), ease = (k) => k * k * (3 - 2 * k), mix = (a, b, k) => a + (b - a) * k;
  const NAMES = [".launcher", ".grip", ".idle .undo", ".idle .redo", ".notes-list", ".show-text", ".share", ".handoff", ".copy"];
  /** The parts by name; the add-ons' by what they are called. */
  const partsOf = (dock) => new Map([...NAMES.map((q) => [q, dock.querySelector(q)]), ...[...dock.querySelectorAll(".addon")].map((e) => [e.getAttribute("aria-label") ?? "", e])].filter(([, e]) => e?.getBoundingClientRect().width));
  function read(tool) {
    const root = tool.host.shadowRoot, dock = root.querySelector(".dock"), r = dock.getBoundingClientRect(), copy = dock.cloneNode(true), view = getComputedStyle(dock);
    copy.removeAttribute("role"); copy.removeAttribute("aria-label");
    copy.style.cssText = `position:fixed;left:${r.x}px;top:${r.y}px;right:auto;bottom:auto;width:${r.width}px;height:${r.height}px;max-width:none;margin:0;box-sizing:border-box;flex-wrap:nowrap;background:none;border-color:transparent;box-shadow:none;visibility:visible;opacity:1;transform:none`;
    const had = [...dock.querySelectorAll("*")]; [...copy.querySelectorAll("*")].forEach((e, i) => { const o = had[i], c = getComputedStyle(o); e.removeAttribute("id"); if (c.display === "none") e.style.display = "none"; });
    const theirs = partsOf(dock), mine = partsOf2(copy, dock, theirs), list = new Map(); for (const [n, e] of theirs) { const b = e.getBoundingClientRect(); list.set(n, { e: mine.get(n), dim: +getComputedStyle(e).opacity, x: b.x + b.width / 2, y: b.y + b.height / 2 }); }
    const host = document.createElement("div"); for (const a of tool.host.attributes) if (a.name !== "style") host.setAttribute(a.name, a.value); host.setAttribute("aria-hidden", "true"); host.dataset.travel = ""; host.inert = true;
    const sh = host.attachShadow({ mode: "open" }); sh.adoptedStyleSheets = [...root.adoptedStyleSheets]; for (const e of root.querySelectorAll("style")) sh.append(e.cloneNode(true)); sh.append(copy);
    const hub = list.get(".launcher") ?? { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    return { host, copy, list, hub, box: [r.x, r.y, r.right, r.bottom], up: r.height > r.width, look: { background: view.backgroundColor, borderColor: view.borderTopColor, boxShadow: view.boxShadow } };
  }
  const partsOf2 = (copy, dock, theirs) => { const all = [...dock.querySelectorAll("*")], its = [...copy.querySelectorAll("*")]; return new Map([...theirs].map(([n, e]) => [n, its[all.indexOf(e)]])); };
  const put = (p, x, y, o) => { p.e.style.transition = "none"; p.e.style.transform = `translate(${x - p.x}px,${y - p.y}px)`; p.e.style.opacity = o; };

  /** The old dock's picture stands in at once; `to(tool)` is told of the new one and resolves when it has arrived. `quick()` says when to hurry. */
  function start(tool, quick) {
    const A = read(tool); let Z; const bar = document.createElement("div"); bar.style.cssText = "position:fixed;left:0;top:0;box-sizing:border-box;border:1px solid;border-radius:12px;transition:background-color .3s ease,border-color .3s ease"; Object.assign(bar.style, A.look); A.host.shadowRoot.prepend(bar); document.body.append(A.host);
    const shape = (l, t, r, b) => { bar.style.width = `${r - l}px`; bar.style.height = `${b - t}px`; bar.style.transform = `translate(${l}px,${t}px)`; };
    shape(...A.box);
    function fly(v) { // to another place: fold, glide, unfold
      const f = ease(part(v, 0, 0.36)), g = ease(part(v, 0.24, 0.78)), u = ease(part(v, 0.64, 1)), q = 22, a = A.hub, z = Z.hub, cx = mix(a.x, z.x, g), cy = mix(a.y, z.y, g);
      const edge = (n) => { const s = n < 2 ? -q : q, c = n % 2 ? "y" : "x"; return u > 0 ? mix(s, Z.box[n] - z[c], u) : mix(A.box[n] - a[c], s, f); }, [l, t, r, b] = [0, 1, 2, 3].map(edge); shape(cx + l, cy + t, cx + r, cy + b);
      for (const [set, on] of [[A, g < 0.5], [Z, g >= 0.5]]) for (const [n, p] of set.list) { const hub = n === ".launcher", dx = p.x - set.hub.x, dy = p.y - set.hub.y, inside = Math.min(dx - l, r - dx, dy - t, b - dy), room = Math.min(20, p.x - set.box[0], set.box[2] - p.x, p.y - set.box[1], set.box[3] - p.y); put(p, cx + dx, cy + dy, !on ? 0 : hub ? 1 : p.dim * part(inside, room * 0.45, room * 0.98)); }
    }
    function morph(v) { // in its place: every part goes where it belongs
      const k = ease(v); shape(...A.box.map((n, i) => mix(n, Z.box[i], k)));
      for (const [n, p] of A.list) { const o = Z.list.get(n); put(p, o ? mix(p.x, o.x, k) : p.x, o ? mix(p.y, o.y, k) : p.y, o ? (v >= 1 ? 0 : mix(p.dim, 0, part(v, 0.5, 1))) : p.dim * (1 - part(v, 0, 0.4))); }
      for (const [n, p] of Z.list) { const o = A.list.get(n); put(p, o ? mix(o.x, p.x, k) : p.x, o ? mix(o.y, p.y, k) : p.y, o ? p.dim * part(v, 0, 0.5) : p.dim * part(v, 0.45, 1)); }
    }
    return {
      async to(next) {
        const real = next.host.shadowRoot.querySelector(".dock"), stack = next.host.shadowRoot.querySelectorAll(".stack"), see = (on) => { for (const e of [real, ...stack]) e.style.visibility = on ? "" : "hidden"; };
        see(false); for (let i = 0; i < 30 && (!i || getComputedStyle(real).position !== "fixed"); i++) await new Promise(requestAnimationFrame); // (WebKit gives a new bar its styles some frames later)
        Z = read(next); document.body.append(Z.host); Object.assign(bar.style, Z.look);
        const far = Math.hypot(A.hub.x - Z.hub.x, A.hub.y - Z.hub.y), step = A.up !== Z.up || far > 140 ? fly : morph, ms = step === fly ? Math.min(1080, 660 + far * 0.26) : 340; step(0);
        return new Promise((done) => { let v = 0, was; const tick = (now) => { v = Math.min(1, v + (Math.min(40, now - (was ?? now)) * (quick() ? 2.4 : 1)) / ms); was = now; step(v); if (v < 1) return requestAnimationFrame(tick); see(true); A.host.remove(); Z.host.remove(); done(); }; requestAnimationFrame(tick); });
      },
      drop() { A.host.remove(); Z?.host.remove(); },
    };
  }
  return { start };
})();
