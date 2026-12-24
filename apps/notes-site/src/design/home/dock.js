// The page's own dock goes into Mira's window for Live sharing, folded into its +, unfolds there lying down, and comes home the same way. What travels
// is a picture of it, made of its own parts; the real one keeps its place, unseen for that time, and nothing of the visitor's changes.
// So there is one dock where there was one. stage.js says how far it is on its way (0 at home, 1 in the window).
window.wall.dock = (() => {
  const wall = window.wall, { clamp } = wall, part = (v, a, b) => clamp((v - a) / (b - a), 0, 1), ease = (k) => k * k * (3 - 2 * k), mix = (a, b, k) => a + (b - a) * k;
  const HUB = 1, PARTS = [".grip", ".launcher", ".idle .undo", ".idle .redo", ".notes-list", ".show-text", ".share", ".handoff", ".addon", ".copy"], root = () => wall.tool?.host.shadowRoot, real = () => root()?.querySelector(".dock");
  let host, bar, from, to, hidden = false, held = false;
  /** One dock, as parts: where each stands round its +, and its picture. */
  function read(dock, at, k, cls) {
    const r = dock.getBoundingClientRect(), copy = dock.cloneNode(true);
    copy.removeAttribute("role"); copy.style.cssText = `position:fixed;left:${r.x}px;top:${r.y}px;right:auto;bottom:auto;width:${r.width}px;height:${r.height}px;max-width:none;margin:0;box-sizing:border-box;flex-wrap:nowrap;background:none;border-color:transparent;box-shadow:none;visibility:visible;opacity:1;transform:none`;
    // (A picture keeps the sizes it has where it is: rules for narrow windows would read this window's width.)
    const view = dock.ownerDocument.defaultView, had = [...dock.querySelectorAll("*")]; [...copy.querySelectorAll("*")].forEach((e, i) => { const o = had[i], c = view.getComputedStyle(o); if (c.display === "none") e.style.display = "none"; else if (o.offsetWidth !== undefined && o.localName !== "span") Object.assign(e.style, { display: c.display, width: c.width, height: c.height, minWidth: "0", padding: c.padding, gap: c.gap, flex: "none", flexDirection: c.flexDirection }); });
    const frame = document.createElement("div"); frame.className = cls; frame.style.cssText = `position:fixed;left:0;top:0;width:0;height:0;transform-origin:0 0;transform:translate(${at.x}px,${at.y}px) scale(${k})`; frame.append(copy);
    const list = PARTS.map((q) => { const e = dock.querySelector(q), b = e?.getBoundingClientRect(); return b?.width ? { e: copy.querySelector(q), dim: +view.getComputedStyle(e).opacity, x: b.x + b.width / 2, y: b.y + b.height / 2 } : undefined; }), at0 = list[HUB], hub = { x: at.x + at0.x * k, y: at.y + at0.y * k };
    return { k, at, list, frame, at0, hub, box: [(r.x - at0.x) * k, (r.y - at0.y) * k, (r.right - at0.x) * k, (r.bottom - at0.y) * k], rect: { x: at.x + r.x * k, y: at.y + r.y * k, width: r.width * k, height: r.height * k } };
  }
  /** `pane`: the window of Mira's page, with its real dock, and `view` the box it is seen in. */
  function make(pane, view, s) {
    const own = real(), theirs = pane?.document.querySelector("doodl-notes")?.shadowRoot?.querySelector(".dock") ?? pane?.doodlNotes?.host.shadowRoot.querySelector(".dock"); if (!own || !theirs) return false;
    drop(); from = read(own, { x: 0, y: 0 }, 1, "from"); to = read(theirs, { x: view.x, y: view.y }, s, "to");
    host = document.createElement("div"); for (const a of wall.tool.host.attributes) if (a.name !== "style") host.setAttribute(a.name, a.value); host.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;z-index:2147483000;pointer-events:none"; host.setAttribute("aria-hidden", "true"); host.dataset.travel = "";
    const sh = host.attachShadow({ mode: "open" }); sh.adoptedStyleSheets = [...root().adoptedStyleSheets]; for (const e of root().querySelectorAll("style")) sh.append(e.cloneNode(true));
    const { backgroundColor, borderColor, boxShadow } = getComputedStyle(own); bar = document.createElement("div"); bar.style.cssText = `position:fixed;left:0;top:0;box-sizing:border-box;background:${backgroundColor};border:1px solid ${borderColor};box-shadow:${boxShadow};transform-origin:50% 50%`;
    sh.append(bar, from.frame, to.frame); document.body.append(host); return true;
  }
  function drop() { host?.remove(); host = from = to = undefined; }
  function hide(on) { const d = real(); if (!d || on === hidden) return; hidden = on; d.style.visibility = on ? "hidden" : ""; for (const e of root().querySelectorAll(".stack")) e.style.visibility = on ? "hidden" : ""; }
  /** 0 at home … 1 in the window. */
  function paint(t) {
    if (t <= 0) { hide(false); drop(); return; }
    if (!host) return; hide(true);
    // It folds into its blue +, the + glides over, and it unfolds from there: one thing, always upright.
    const f = ease(part(t, 0, 0.36)), g = ease(part(t, 0.24, 0.78)), u = ease(part(t, 0.64, 1)), A = from.hub, Z = to.hub, k = mix(1, to.k, g), cx = mix(A.x, Z.x, g), cy = mix(A.y, Z.y, g) + Math.sin(g * Math.PI) * Math.min(40, Math.abs(A.x - Z.x) * 0.05), q = 22 * k;
    const side = (n) => (u > 0 ? mix(-q, to.box[n], u) : mix(from.box[n], -q, f)), far = (n) => (u > 0 ? mix(q, to.box[n], u) : mix(from.box[n], q, f)), l = side(0), y0 = side(1), r = far(2), b = far(3);
    bar.style.width = `${r - l}px`; bar.style.height = `${b - y0}px`; bar.style.borderRadius = `${12 * k}px`; bar.style.transform = `translate(${cx + l}px,${cy + y0}px)`;
    // (Its parts stay where they are; the bar's edge passes over them, as with a blind.)
    const place = (set, s, on) => set.list.forEach((p, i) => { if (!p) return; const hub = i === HUB, dx = hub ? 0 : (p.x - set.at0.x) * set.k, dy = hub ? 0 : (p.y - set.at0.y) * set.k, inside = Math.min(dx - l, r - dx, dy - y0, b - dy), n = Math.min(21 * set.k, dx - set.box[0], set.box[2] - dx, dy - set.box[1], set.box[3] - dy); p.e.style.transition = "none"; p.e.style.transform = `translate(${(cx + dx - set.at.x) / set.k - p.x}px,${(cy + dy - set.at.y) / set.k - p.y}px) scale(${s / set.k})`; p.e.style.opacity = hub ? +on : on ? p.dim * part(inside, n * 0.45, n * 0.98) : 0; });
    place(from, k, g < 0.5); place(to, k, g >= 0.5);
  }
  /** With reduced motion nothing travels: it fades here and is there. */
  function fade(there) { if (there === hidden) return; const d = real(); hide(there); if (!there) d?.animate([{ opacity: 0 }, { opacity: 1 }], 220); }
  /** The picture gives way to the dock in Mira's window, or takes its place again: both look the same. */
  const cover = (on) => { if (!host) return; if (!on) host.remove(); else if (!host.isConnected) document.body.append(host); };
  addEventListener("pointerdown", (e) => { held = e.composedPath().includes(real()); }, true); for (const t of ["pointerup", "pointercancel"]) addEventListener(t, () => (held = false), true);
  /** The visitor presses the dock while it is in the window: the same button of the real one. */
  function press(x, y) { if (!to) return; const p = { x: (x - to.at.x) / to.k, y: (y - to.at.y) / to.k }, i = to.list.reduce((best, z, n) => (z && Math.hypot(z.x - p.x, z.y - p.y) < Math.hypot((to.list[best]?.x ?? 1e9) - p.x, (to.list[best]?.y ?? 1e9) - p.y) ? n : best), 0); return i > 0 ? real()?.querySelector(PARTS[i]) : undefined; }
  return { make, paint, fade, drop, cover, press, get rect() { return to?.rect; }, get home() { return !hidden; }, get held() { return held; }, get up() { return !!host; }, real };
})();
