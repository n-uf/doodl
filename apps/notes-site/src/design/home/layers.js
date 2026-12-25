// The finished page, laid on a table: it is tipped back, the marks float straight above it on a thin sheet, and the words stand above
// the marks as small signs that face the eye. One projection for all, and what rises keeps its plumb line: so each mark is above what it
// means and each word above its mark, at every angle. Closed it is the page again, to the pixel. stage.js says how far it is open.
window.wall.layers = (() => {
  const $ = (id) => document.getElementById(id), { clamp, colorOf } = window.wall, RAD = Math.PI / 180, SVG = "http://www.w3.org/2000/svg";
  const part = (v, a, b) => clamp((v - a) / (b - a), 0, 1), ease = (k) => k * k * (3 - 2 * k), mix = (a, b, k) => a + (b - a) * k;
  const space = $("space"), lines = $("l-lines"), tags = $("l-tags"), pull = $("pull"), planes = { page: $("l-page"), marks: $("l-marks"), words: $("l-words") };
  const inkOn = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000" : "#fff"; };
  let W = 1, H = 1, P = 1, items = [], roots, hosts, shades = [];

  /** `seen`: every note as it lies on the page, in the page's px (stage.js measures them). `clone(cls)`: the page once more. */
  function fill(seen, clone, w, h, shadow) {
    W = w; H = h; P = w * 2.1; roots ??= ["sky", "land", "air"].map((k) => { const d = document.createElement("div"); d.className = "st-host"; (k === "air" ? planes.page : planes.page.firstElementChild).append(d); return d; }).map((d) => ((hosts ??= []).push(d), shadow(d)));
    roots[0].replaceChildren(clone("only-sky")); roots[1].replaceChildren(clone("only-land lit")); roots[2].replaceChildren(clone("only-air"));
    const shape = (m, more = "") => (m.rect ? `<rect x="${m.x}" y="${m.y}" width="${m.rect.width}" height="${m.rect.height}" ${more || `fill="${m.color}" fill-opacity=".4"`}/>` : `<g transform="translate(${m.ax} ${m.ay}) scale(${m.k})">${m.ds.map((d) => `<path d="${d}" ${more || `stroke="${m.color}" style="stroke-width:calc(${m.width}px * (1 + 0.75 * var(--o, 0)))"`}/>`).join("")}</g>`);
    // What the marks throw on the paper straight below them: a few wide, faint strokes, no blur. It says what each one means.
    const shade = document.createElementNS(SVG, "svg"); shade.setAttribute("style", "position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;fill:none;stroke:#7d2434;stroke-linecap:round;stroke-linejoin:round");
    shade.innerHTML = seen.map((m) => m.rect ? [7, 5, 3, 1, -1].map((n) => `<rect x="${m.x - n}" y="${m.y - n}" width="${m.rect.width + 2 * n}" height="${m.rect.height + 2 * n}" rx="${n + 2}" fill="#7d2434" fill-opacity=".1" stroke="none"/>`).join("") : [12, 8, 5, 2].map((n) => shape(m, `stroke-width="${m.width + n}" stroke-opacity=".12"`)).join("")).join(""); roots[1].append(shade); shades = [shade];
    planes.marks.firstElementChild.innerHTML = seen.map((m) => `<g class="haze">${m.rect ? shape(m, 'fill="#fff" fill-opacity=".92"') : shape(m, `stroke="#fff" stroke-width="${m.width * 1.75 + 5}"`)}</g>` + shape(m)).join("");
    items = seen.map((m) => { const pin = document.createElement("div"), word = document.createElement("div"), b = document.createElement("b"), t = document.createElement("span"); for (const e of [pin, word]) e.style.cssText = `--c:${m.color};--i:${inkOn(m.color)}`; pin.className = "tag"; word.className = "tag word"; b.textContent = m.i + 1; pin.append(b.cloneNode(true)); t.textContent = m.say || "(no comment)"; word.append(b, t); return { ...m, pin, word, hx: m.rect ? m.cx : m.tx ?? m.cx, hy: m.rect ? m.cy : m.ty ?? m.cy }; });
    tags.replaceChildren(...items.flatMap((m) => [m.pin, m.word])); for (const m of items) m.wide = m.word.offsetWidth + 10;
    lines.innerHTML = items.map((m) => `<g stroke="${m.color}" fill="${m.color}"><path fill="none"/><circle r="3.4" stroke="#fff" stroke-width="1.4"/></g>`).join("");
  }

  /** `x`: 0 the flat page, 1 open. `a`: how it is turned on the table, in degrees. First the page is tipped back until it lies, then the
      marks rise straight above it, then the words above the marks. What rises goes along the plumb line, so on the screen it stays above its place. */
  const LIE = 54, OVER = -0.035; // (a little air between the page's far edge and the upper sheet's near one)
  let now = {};
  function paint(x, a, into = 0, spots) {
    const o = ease(part(x, 0, 0.42)), up = ease(part(x, 0.34, 0.76)), top = ease(part(x, 0.62, 1)), T = LIE * o, turn = a * o, c = Math.cos(T * RAD), n = Math.sin(T * RAD), cz = Math.cos(turn * RAD), sz = Math.sin(turn * RAD);
    // One projection for everything. A sheet that is higher is made smaller by what the nearness adds: so nothing leaves its plumb line.
    const size = (d, s) => (s * (P - d * c)) / P, see = (px, py, d, s) => { const k = size(d, s), u = k * (px * cz - py * sz), v = k * (px * sz + py * cz), f = P / (P - v * n - d * c); return [u * f, (v * c - d * n) * f]; };
    // How large: two sheets, the air between them, the words above, the handle below. Reckoned for the open state, so the way there is even.
    const C = Math.cos(LIE * RAD), wa = Math.abs(a) * RAD, LIFT = Math.max(14, H * 0.05), side = W > 900, head = 24 + LIFT + 16 * Math.max(0, 1 - Math.abs(a) / 4), /* (12 px stay free above the words, at every angle) */ foot = side ? H * 0.05 : Math.max(24, H * 0.06), deep = (H * Math.cos(wa) + W * Math.sin(wa)) * C, one = (H * C) / Math.cos(wa);
    const S = Math.min((H - head - foot) / (deep + one * (1 - OVER)), (W * 0.93) / (W * Math.cos(wa) + H * Math.sin(wa)) / 1.05), s = mix(1, S, o), N = Math.sin(LIE * RAD), rise = ((one * S * (1 - OVER)) / N) * up, tall = (LIFT / N) * top, pop = H * 0.02 * o;
    const depth = { page: 0, land: 0, air: pop, marks: rise, words: rise + tall };
    const low = see(0, 0, 0, s)[1], oy = o * (H / 2 - foot - (deep * S) / 2) - low, ox = 0, at = (px, py, d) => { const [X, Y] = see(px - W / 2, py - H / 2, d, s); return [X + ox + W / 2, Y + oy + H / 2]; };
    const flat = !o, pose = (d) => (flat ? "none" : `translate(${ox.toFixed(3)}px,${oy.toFixed(3)}px) perspective(${P}px) rotateX(${T.toFixed(4)}deg) rotateZ(${turn.toFixed(4)}deg) translateZ(${d.toFixed(3)}px) scale(${size(d, s).toFixed(6)})`);
    planes.page.style.transform = pose(0); planes.marks.style.transform = pose(rise); planes.words.style.visibility = "hidden";
    // The balloon stands a little off the paper, as in a pop-up book: its layer is drawn in the page's plane, where the eye would see it there.
    const way = (d) => { const k = size(d, s); return [k * cz, -k * sz, 0, k * c * sz, k * c * cz, -d * n, (-k * n * sz) / P, (-k * n * cz) / P, 1 - (d * c) / P]; }, times = (a, b) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((q) => a[r * 3] * b[q] + a[r * 3 + 1] * b[q + 3] + a[r * 3 + 2] * b[q + 6]));
    const back = (([a, b, c, d, e, f, g, h, i]) => [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d])(way(0));
    { const m = times(back, way(pop)).map((v, _, all) => v / all[8]); hosts[2].style.transform = flat ? "none" : `matrix3d(${[m[0], m[3], 0, m[6], m[1], m[4], 0, m[7], 0, 0, 1, 0, m[2], m[5], 0, 1].map((v) => +v.toFixed(8)).join()})`; }
    space.style.setProperty("--o", o.toFixed(4)); space.style.setProperty("--up", up.toFixed(4)); for (const e of shades) e.style.opacity = up;
    // Each word stands on the line of its mark; where two would touch, they move apart as far as their lines allow.
    const row = items.map((m, i) => ({ i, w: m.wide, x: clamp(at(m.hx, m.hy, rise + tall)[0], m.wide / 2 + 10, W - m.wide / 2 - 10) })).sort((p, q) => p.x - q.x);
    for (let r = 0; r < 12; r++) for (let j = 1; j < row.length; j++) { const p = row[j - 1], q = row[j], over = (p.w + q.w) / 2 + 6 - (q.x - p.x); if (over > 0.01) { p.x = Math.max(p.w / 2 + 6, p.x - over / 2); q.x = Math.min(W - q.w / 2 - 6, q.x + over / 2); } }
    items.forEach((m, i) => {
      const t = at(m.hx, m.hy, m.air ? pop : 0), k = at(m.hx, m.hy, rise), w = [k[0], at(m.hx, m.y, rise + tall)[1]], g = lines.children[i], half = m.wide / 2; w[1] -= 15; const free = row.find((r) => r.i === i).x, z = spots?.[i];
      let X = free - half + 10, Y = w[1]; if (into > 0 && z) { X = mix(X, z[0], into); Y = mix(Y, z[1], into) - Math.sin(into * Math.PI) * 14; }
      m.pin.style.visibility = "hidden"; m.word.style.transform = `translate(${X.toFixed(2)}px,${Y.toFixed(2)}px)`; m.word.style.opacity = into > 0 ? (z ? 1 - part(into, 0.93, 1) : 1 - part(into, 0, 0.4)) : part(top, 0.05, 0.6); g.style.opacity = into > 0 ? 1 - part(into, 0, 0.25) : part(top, 0.05, 0.6);
      g.children[0].setAttribute("d", `M${k[0].toFixed(2)} ${k[1].toFixed(2)}L${clamp(k[0], free - half + 14, free + half - 14).toFixed(2)} ${(w[1] + 13).toFixed(2)}`); g.children[1].setAttribute("transform", `translate(${k[0].toFixed(1)} ${k[1].toFixed(1)})`); m.at = { t, k, w };
    });
    const [hx, hy] = side ? ((p) => [Math.min(p[0] + 76, W - 70), Math.min(p[1] - 6, H - 28)])(at(W, H, 0)) : at(W / 2, H, 0); now = { turn, s, at, depth, rects: () => { const o = space.getBoundingClientRect(), r = (e) => { const b = e.getBoundingClientRect(); return [b.x - o.x, b.y - o.y, b.right - o.x, b.bottom - o.y]; }; return { page: r(planes.page), marks: r(planes.marks), balloon: r(roots[2].querySelector(".balloon")), words: items.map((m) => r(m.word)), numbers: items.map((m) => r(m.word.querySelector("b"))) }; }, corners: ["page", "marks"].map((k) => [[0, 0], [W, 0], [W, H], [0, H]].map(([u, v]) => at(u, v, depth[k]))) }; return [hx, side ? hy : hy + 6];
  }
  /** One layer alone, the others faint; the same press again: all. */
  let lone = ""; const picks = [...document.querySelectorAll("[data-layer]")];
  function only(name) { lone = lone === name ? "" : name; for (const b of picks) b.setAttribute("aria-pressed", String(b.dataset.layer === lone)); if (name !== "-") wall.steps.apart.set(lone ? picks.findIndex((b) => b.dataset.layer === lone) : 3); const see = (k, few) => (!lone || lone === k ? 1 : few); planes.page.style.opacity = see("page", 0.3); planes.marks.style.opacity = see("marks", 0.16); planes.words.style.opacity = see("words", 0.3); lines.style.opacity = see("", 0.35); for (const m of items) { m.pin.firstElementChild.style.opacity = see("marks", 0.16); for (const e of m.word.children) e.style.opacity = see("words", 0.16); } }
  for (const b of picks) b.addEventListener("click", () => only(b.dataset.layer));
  return { inkOn, fill, paint, only: (n) => { lone = n ? "" : lone || "-"; only(n || lone); }, get lone() { return lone; }, get now() { return { ...now, notes: items.map((m) => m.at) }; } };
})();
