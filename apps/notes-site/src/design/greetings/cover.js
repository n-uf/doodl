// What lies on a card that came, until somebody wipes it off: snow, in the south sand, and for the New Year gold to
// scratch. With a finger or the mouse, or with one key; and whoever only waits gets it wiped off as well.
import { $, root } from "./show.js";

const KINDS = {
  snow: { says: "Wipe off the snow", ink: "#4a5fb0", crumbs: ["#ffffff", "#dfe8ff", "#c9d7fb"] },
  sand: { says: "Brush off the sand", ink: "#8a5320", crumbs: ["#f3dcae", "#e2bd7d", "#d5a963"] },
  gold: { says: "Scratch it open", ink: "#7a4a08", crumbs: ["#ffe693", "#f2bd3a", "#fff6d2"] },
};
/** So many places across the picture are watched; when this much of them is clear, the rest goes by itself. */
const PLACES = 18, ENOUGH = 0.42;
/** Milliseconds until it is wiped off for whoever waits. */
const PATIENCE = 7000;

/** The same numbers each time, so that it always looks the same. */
const random = (seed) => () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

/** Paint it on a canvas of `s` x `s` pixels. */
function lay(ctx, s, kind) {
  const next = random(11), blob = (x, y, r, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x * s, y * s, r * s, 0, 2 * Math.PI); ctx.fill(); };
  if (kind === "gold") {
    const shine = ctx.createLinearGradient(0, 0, s, s); for (const [at, color] of [[0, "#e9b23c"], [0.22, "#ffe58f"], [0.36, "#f1bf49"], [0.55, "#fff3c4"], [0.7, "#e6ad38"], [0.86, "#ffdf80"], [1, "#d99b26"]]) shine.addColorStop(at, color);
    ctx.fillStyle = shine; ctx.fillRect(0, 0, s, s); ctx.strokeStyle = "rgb(255 255 255 / .22)"; ctx.lineWidth = s * 0.004; for (let i = -20; i < 40; i++) { ctx.beginPath(); ctx.moveTo((i / 20) * s, 0); ctx.lineTo((i / 20 - 0.6) * s, s); ctx.stroke(); }
    ctx.fillStyle = "rgb(255 255 255 / .75)"; for (let i = 0; i < 46; i++) { const x = next() * s, y = next() * s, r = (0.006 + 0.012 * next()) * s; ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.25, y - r * 0.25); ctx.lineTo(x + r, y); ctx.lineTo(x + r * 0.25, y + r * 0.25); ctx.lineTo(x, y + r); ctx.lineTo(x - r * 0.25, y + r * 0.25); ctx.lineTo(x - r, y); ctx.lineTo(x - r * 0.25, y - r * 0.25); ctx.fill(); }
  } else {
    // Drifts of cut paper, one over the other, as the pictures are made; and what glitters on them.
    const isSand = kind === "sand", tones = isSand ? ["#e9cc94", "#efd5a1", "#f3dcae", "#efd3a0", "#f5e0b6", "#f1d8a8", "#f7e5c0"] : ["#dfe8fd", "#e9effe", "#f3f7ff", "#e6edfe", "#f7faff", "#edf2ff", "#ffffff"];
    ctx.fillStyle = tones[0]; ctx.fillRect(0, 0, s, s);
    tones.forEach((tone, i) => {
      const y = -0.02 + i * 0.155, sway = 0.03 + 0.025 * next(), lean = (next() - 0.5) * 0.09, from = next() * 6; ctx.save(); ctx.shadowColor = isSand ? "rgb(140 86 26 / .2)" : "rgb(58 82 170 / .2)"; ctx.shadowBlur = s * 0.022; ctx.shadowOffsetY = -s * 0.004; ctx.fillStyle = tone; ctx.beginPath(); ctx.moveTo(-0.1 * s, 1.1 * s);
      for (let x = -0.1; x <= 1.11; x += 0.02) ctx.lineTo(x * s, (y + lean * x + sway * Math.sin(x * 5.2 + from) + 0.35 * sway * Math.sin(x * 11 + from * 2)) * s); ctx.lineTo(1.1 * s, 1.1 * s); ctx.fill(); ctx.restore();
    });
    if (isSand) { for (let i = 0; i < 1100; i++) blob(next(), next(), 0.0011 + 0.002 * next(), next() < 0.5 ? "rgb(150 98 40 / .34)" : "rgb(255 251 236 / .8)"); return; }
    ctx.lineCap = "round"; for (let i = 0; i < 26; i++) { const x = next() * s, y = next() * s, r = (0.012 + 0.018 * next()) * s; ctx.strokeStyle = "rgb(140 165 235 / .55)"; ctx.lineWidth = r * 0.16; for (let k = 0; k < 3; k++) { const a = (k * Math.PI) / 3 + i; ctx.beginPath(); ctx.moveTo(x - r * Math.cos(a), y - r * Math.sin(a)); ctx.lineTo(x + r * Math.cos(a), y + r * Math.sin(a)); ctx.stroke(); } }
    for (let i = 0; i < 120; i++) blob(next(), next(), 0.0014 + 0.003 * next(), "rgb(140 165 235 / .4)");
  }
}

/**
 * Cover the picture. `onOpen` is called when enough of it is off.
 * @param {() => void} onOpen @param {{ isShort?: boolean }} how `isShort`: it goes by itself at once, to see what they will see
 * @returns {() => void} takes it away, and calls nothing
 */
export function cover(onOpen, { isShort = false } = {}) {
  const kind = root.classList.contains("warm") ? "sand" : root.querySelector(".christmas") ? "snow" : "gold", { says, ink, crumbs } = KINDS[kind];
  const picture = $("picture"), layer = document.createElement("div"), canvas = document.createElement("canvas"); layer.className = `cover ${kind}`; layer.innerHTML = `<span class="says-it" aria-hidden="true" style="color:${ink}">${says}<svg class="wiper" viewBox="0 0 40 100"><use href="#wiper"/></svg></span>`; layer.prepend(canvas);
  canvas.tabIndex = 0; canvas.setAttribute("role", "button"); canvas.setAttribute("aria-label", `${says}, or press Enter`); picture.append(layer);
  const s = Math.round(picture.clientWidth * Math.min(devicePixelRatio || 1, 2)); canvas.width = canvas.height = s; const ctx = canvas.getContext("2d"); lay(ctx, s, kind);

  // (A finger is as wide on a small card as on a large one: there it takes more off.)
  const clear = new Uint8Array(PLACES * PLACES), WIDTH = matchMedia("(hover: hover) and (pointer: fine)").matches ? 0.15 : 0.2; let count = 0, last, waiting, frame = 0, isOver = false;
  /** Wipe from the last place to this one, both from 0 to 1, with a soft edge. */
  function wipe(x, y) {
    if (isOver) return; const from = last ?? [x - 0.0001, y]; last = [x, y]; ctx.globalCompositeOperation = "destination-out"; ctx.lineCap = ctx.lineJoin = "round";
    ctx.strokeStyle = ctx.shadowColor = "#000"; ctx.shadowBlur = kind === "gold" ? 0 : 0.02 * s; ctx.lineWidth = WIDTH * s; ctx.beginPath(); ctx.moveTo(from[0] * s, from[1] * s); ctx.lineTo(x * s, y * s); ctx.stroke();
    const steps = Math.max(1, Math.ceil(Math.hypot(x - from[0], y - from[1]) * PLACES)), reach = WIDTH / 2;
    for (let k = 0; k <= steps; k++) { const [a, b] = [from[0] + ((x - from[0]) * k) / steps, from[1] + ((y - from[1]) * k) / steps]; for (let j = Math.max(0, Math.floor((b - reach) * PLACES)); j < Math.min(PLACES, (b + reach) * PLACES); j++) for (let i = Math.max(0, Math.floor((a - reach) * PLACES)); i < Math.min(PLACES, (a + reach) * PLACES); i++) if (!clear[j * PLACES + i] && Math.hypot((i + 0.5) / PLACES - a, (j + 0.5) / PLACES - b) < reach) { clear[j * PLACES + i] = 1; count++; } }
    crumble(x, y); if (count >= ENOUGH * PLACES * PLACES) finish();
  }
  let thrown = 0;
  function crumble(x, y) {
    if (++thrown % 3) return; const crumb = document.createElement("i"), size = 4 + ((thrown * 7) % 9), side = Math.sin(thrown * 2.3); crumb.className = "crumb"; crumb.style.cssText = `left:${x * 100}%;top:${y * 100}%;width:${size}px;height:${size * (kind === "gold" ? 0.6 : 1)}px;background:${crumbs[thrown % crumbs.length]};border-radius:${kind === "gold" ? "1px" : "50%"}`; layer.append(crumb);
    crumb.animate([{ transform: "translate(0,0)", opacity: 1 }, { transform: `translate(${side * 26}px, 24px) rotate(${side * 90}deg)`, opacity: 1, offset: 0.4 }, { transform: `translate(${side * 44}px, 130px) rotate(${side * 260}deg)`, opacity: 0 }], { duration: 700 + ((thrown * 37) % 300), easing: "cubic-bezier(.3,0,.8,.6)" }).finished.finally(() => crumb.remove());
  }
  function finish() {
    if (isOver) return; isOver = true; stop(); layer.dataset.over = "";
    canvas.animate([{ opacity: 1 }, { opacity: 0, translate: kind === "gold" ? "0 0" : "0 26px" }], { duration: 480, easing: "ease-in", fill: "forwards" }).finished.finally(() => layer.remove()); onOpen();
  }
  /** Wiped off by nobody: there and back, from the top to the foot. */
  function itself() {
    if (isOver || frame) return; layer.dataset.begun = ""; last = undefined; let from; const LONG = 1300;
    const next = (now) => { from ??= now; const t = Math.min((now - from) / LONG, 1); wipe(0.5 + 0.44 * Math.sin(t * 5 * Math.PI - Math.PI / 2), 0.12 + 0.76 * t); if (isOver) return; if (t < 1) frame = requestAnimationFrame(next); else finish(); }; frame = requestAnimationFrame(next);
  }
  const wait = (time) => { clearTimeout(waiting); waiting = setTimeout(itself, time); };
  function stop() { clearTimeout(waiting); cancelAnimationFrame(frame); }

  const at = (e) => { const box = canvas.getBoundingClientRect(); return [(e.clientX - box.x) / box.width, (e.clientY - box.y) / box.height]; };
  let had = 0;
  canvas.addEventListener("pointerdown", (e) => { if (e.button !== 0 || !e.isPrimary) return; stop(); frame = 0; had = count; layer.dataset.begun = ""; try { canvas.setPointerCapture(e.pointerId); } catch { /* it has gone already */ } last = undefined; wipe(...at(e)); });
  // (A browser may say that there were no moves in between, and mean this one.)
  canvas.addEventListener("pointermove", (e) => { if (!last || !(e.buttons & 1)) return; const all = e.getCoalescedEvents?.() ?? []; for (const one of all.length ? all : [e]) wipe(...at(one)); });
  // Whoever presses where it is clear already wants it open.
  for (const end of ["pointerup", "pointercancel"]) canvas.addEventListener(end, () => { if (!last) return; last = undefined; if (isOver) return; if (end === "pointerup" && count === had) itself(); else wait(PATIENCE / 2); });
  canvas.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); itself(); } });
  // (A screen reader presses it without a pointer and without a key.)
  canvas.addEventListener("click", (e) => { if (e.detail === 0) itself(); });
  wait(isShort ? 700 : PATIENCE);
  return () => { isOver = true; stop(); layer.remove(); };
}
