// A finished card, being made again before one's eyes: the drawing stroke by stroke, then the wish, then the signature.
// For who opens a link, and for the preview of who sends it.
import { PAPERS } from "./link.js";
import { SIDE, SIGN, paint, toShapes, toSign } from "./shapes.js";

export const $ = (id) => document.getElementById(id);
export const root = document.documentElement;
export const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const picture = $("picture");

/** The picture under the drawing. `own`: the colour of its paper, where it has one that can be chosen. */
export function put(input, paper = 0) {
  for (const what of ["card", "hint"]) $(what === "card" ? "scene" : "hint").firstElementChild.setAttribute("href", `#${what}-${input.value}`);
  $("scene").setAttribute("aria-label", input.dataset.picture); for (const svg of [$("scene"), $("hint")]) tint(svg, paper);
}
export function tint(svg, paper) {
  const { color, seam, isLight } = PAPERS[paper] ?? {};
  for (const [name, value] of [["--paper", color], ["--seam", seam], ["--hint", isLight ? "#23264d" : undefined]]) if (value) svg.style.setProperty(name, value); else svg.style.removeProperty(name);
}

/** The line under the picture: a longer wish is written smaller, and one of many wide letters smaller still. */
export function fit(line, text) {
  // (Where a field cannot follow its text by itself, Safari before 26.2 for one, its height is set here.)
  const grow = () => { if (line.localName === "textarea" && !CSS.supports("field-sizing", "content")) { line.style.height = "0"; line.style.height = `${line.scrollHeight}px`; } };
  line.dataset.size = text.length > 44 ? "long" : ""; grow();
  if (line.scrollHeight > line.clientHeight + 1) { line.dataset.size = "longer"; grow(); }
}

/** A canvas as sharp as the screen; `shapes` on it, `width` units wide. */
export function ink(canvas, shapes, width) {
  const dpr = Math.min(devicePixelRatio || 1, 3), px = Math.round(canvas.clientWidth * dpr), py = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== px || canvas.height !== py) { canvas.width = px; canvas.height = py; }
  if (px) paint(canvas, shapes, width);
}
/** Who made it: drawn or typed. A card that nobody signed has a signature too. */
export const NOBODY = "a secret artist";
/** A name that is wider than its place is made to fit in it. */
function fitName() { const by = $("by"), room = $("sig").clientWidth; by.style.scale = room && by.offsetWidth > room ? String(room / by.offsetWidth) : ""; }
export function sign({ name, sign: strokes }) {
  const by = $("by"), drawn = strokes.length > 0; by.textContent = drawn ? "" : name || NOBODY; const { length } = by.textContent; by.dataset.size = length > 17 ? "longer" : length > 13 ? "long" : length > 8 ? "" : "short";
  $("sig").toggleAttribute("data-drawn", drawn); fitName();
}

/** How long a hand needs, in milliseconds. */
const length = ({ points }) => points.reduce((sum, { x, y }, i) => sum + (i ? Math.hypot(x - points[i - 1].x, y - points[i - 1].y) : 0), 0);
const timeOf = (shape) => (shape.type === "sticker" ? 420 : shape.type === "text" ? 250 + 60 * shape.text.length : 110 + 26 * Math.sqrt(length(shape)));
/** A shape that is only partly made: `part` from 0 to 1. */
function partOf(shape, part) {
  if (shape.type === "sticker") { const grow = 1 + 2.2 * (part - 1) ** 3 + 1.2 * (part - 1) ** 2, size = Math.max(0.01, grow); return { ...shape, width: shape.width * size, height: shape.height * size }; } // (a little too large, then right)
  if (shape.type === "text") { const letters = [...shape.text]; return { ...shape, text: letters.slice(0, Math.ceil(part * letters.length)).join("") }; } // (a whole emoji, not a half of one)
  const at = Math.max(1, Math.ceil(part * part * (3 - 2 * part) * shape.points.length)); // (a hand starts and ends a line more slowly than it draws it)
  return { ...shape, points: shape.points.slice(0, at), ...(shape.pressures && { pressures: shape.pressures.slice(0, at) }) };
}
/** What is made of `shapes` after so many milliseconds, and how much time is left over (`undefined`: it is not done yet). */
function madeOf(shapes, times, spent) {
  if (spent < 0) return { made: [] };
  let done = 0; while (done < shapes.length && spent >= times[done]) spent -= times[done++];
  return done === shapes.length ? { made: shapes, left: spent } : { made: spent > 0 ? [...shapes.slice(0, done), partOf(shapes[done], spent / times[done])] : shapes.slice(0, done) };
}
const sum = (times) => times.reduce((a, b) => a + b, 0);

/** The whole drawing takes nine seconds at most, the signature one and a half; the wish and a typed name are written by the style sheet. */
const DRAWING = 9000, SIGNING = 1500, WISH = 1000, NAME = 800;

/**
 * Show a card. It stands complete until `play`, which makes it again and calls `onEnd`.
 * @param {ReturnType<import("./link.js").readLink>} card @param {HTMLInputElement} input its card on the shelf
 */
export function show(card, input, onEnd) {
  const read = $("read"), canvas = $("ink"), sigCanvas = $("sigInk"), by = $("by"), shapes = toShapes(card.things), strokes = card.sign.map(toSign);
  put(input, card.paper); read.textContent = card.words; sign(card);
  let drawn = shapes, signed = strokes, frame = 0, isOver = false;
  const draw = () => { ink(canvas, drawn, SIDE); ink(sigCanvas, signed, SIGN.width); };
  const refit = () => { if (isOver) return; draw(); fit(read, card.words); fitName(); };
  const sizes = new ResizeObserver(refit); sizes.observe(picture); addEventListener("resize", draw); document.fonts.ready.then(refit); // (a zoom, or another screen, changes the pixels and not the size)
  const wait = (is) => { for (const line of [read, by]) line.toggleAttribute("data-wait", is); };
  const end = () => { root.classList.add("done"); onEnd?.(); };

  function play(delay = 0) {
    cancelAnimationFrame(frame); root.classList.remove("done"); if (calm) return end();
    const times = shapes.map(timeOf), pace = Math.max(1, sum(times) / DRAWING), signTimes = strokes.map(timeOf), signPace = Math.max(1, sum(signTimes) / SIGNING), wish = card.words ? WISH : 0;
    drawn = []; signed = []; wait(true); draw(); let from;
    const next = (now) => {
      from ??= now + delay; frame = requestAnimationFrame(next);
      const picture = madeOf(shapes, times, (now - from) * pace); drawn = picture.made; draw();
      if (picture.left === undefined) return;
      read.removeAttribute("data-wait"); const spent = picture.left / pace - wish; if (spent < 0) return;
      by.removeAttribute("data-wait"); const mark = madeOf(strokes, signTimes, spent * signPace); signed = mark.made; draw();
      if (mark.left === undefined || (!strokes.length && spent < NAME)) return;
      cancelAnimationFrame(frame); end();
    };
    frame = requestAnimationFrame(next);
  }
  return { play, stop() { isOver = true; cancelAnimationFrame(frame); sizes.disconnect(); removeEventListener("resize", draw); wait(false); root.classList.remove("done"); } };
}

/** Bits of paper fly up from a button when the card is ready to go. */
const bits = (count, make) => { for (let i = 0; i < count; i++) { const bit = document.createElement("i"); bit.className = "bit"; const [style, frames, options] = make(i); bit.style.cssText = style; document.body.append(bit); bit.animate(frames, options).finished.finally(() => bit.remove()); } };
const COLORS = ["#ffffff", "#ffd23f", "#ff8a3d", "#ee3b46", "#36c275", "#5b8cff"];
export function cheer(button) {
  const box = button.getBoundingClientRect();
  bits(26, (i) => {
    const across = (i / 25 - 0.5) * 2, x = across * 120 + 40 * Math.sin(i * 5.3), up = 110 + 70 * Math.abs(Math.sin(i * 2.7)), turn = 400 * Math.sin(i * 3.1);
    return [`left:${box.x + box.width * (0.5 + across * 0.42)}px;top:${box.y + 8}px;background:${COLORS[i % 6]};border-radius:${i % 3 ? 2 : 6}px`, [{ transform: "scale(.3)", opacity: 1 }, { transform: `translate(${x * 0.7}px, ${-up}px) rotate(${turn * 0.5}deg)`, opacity: 1, offset: 0.42, easing: "ease-in" }, { transform: `translate(${x}px, ${120 - up * 0.2}px) rotate(${turn}deg)`, opacity: 0 }], { duration: 1100 + (i % 5) * 130, easing: "cubic-bezier(.2,.8,.4,1)" }];
  });
}
/** When the card is signed it snows on the desk for a moment; in the New Year it is confetti. */
export function fall() {
  if (calm) return; const isSnow = document.querySelector(".christmas") !== null;
  bits(48, (i) => {
    const x = ((i * 61.8) % 100), size = isSnow ? 5 + ((i * 7) % 5) * 2 : 9 + (i % 3) * 2, sway = 40 * Math.sin(i * 1.7), turn = isSnow ? 0 : 500 * Math.sin(i * 2.3);
    return [`left:${x}vw;top:-24px;width:${size}px;height:${isSnow ? size : size * 0.7}px;background:${isSnow ? "#fff" : COLORS[1 + (i % 5)]};border-radius:${isSnow || i % 4 === 0 ? "50%" : "2px"};opacity:0`, [{ transform: "translate(0, 0)", opacity: 0.95 }, { transform: `translate(${sway}px, 52vh) rotate(${turn / 2}deg)`, opacity: 0.95, offset: 0.5 }, { transform: `translate(${-sway / 2}px, 104vh) rotate(${turn}deg)`, opacity: 0.2 }], { duration: 3600 + ((i * 7) % 9) * 260, delay: (i * 53) % 1600, fill: "backwards" }];
  });
}
