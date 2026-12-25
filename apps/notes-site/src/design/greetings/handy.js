// What is in hand on the card (a sticker, a text, a line, or several of them), and the small bar beside it: smaller,
// larger, one more, to the front, away. doodl's own handles do the same with a drag; the bar is for a tap.
import { generateShapeId } from "@n-uf/doodl";
import { SIDE, measure, schema } from "./shapes.js";
import { $ } from "./show.js";

/** Pixels: from the box to the bar, the knob that turns a box and stands above it, and from the bar to the picture's edge. */
const GAP = 14, KNOB = 30, EDGE = 8;
/** What the longer side of a thing may measure, in units of the picture. */
const LEAST = 36, MOST = 1500, STEP = 1.18;
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** @param doc the document @param {{ page: () => string, onText: (id: string) => void }} at the page that is open, and what changes a text */
export function handy(doc, { page, onText }) {
  const bar = $("handy"), picture = $("picture"), change = $("change");
  const held = () => doc.getSelection().ids.map((id) => doc.getShape(id)).filter(Boolean);
  function around(shapes) {
    const all = shapes.map((shape) => schema.bounds(shape, measure)), x = Math.min(...all.map((box) => box.x)), y = Math.min(...all.map((box) => box.y));
    return { x, y, width: Math.max(...all.map((box) => box.x + box.width)) - x, height: Math.max(...all.map((box) => box.y + box.height)) - y };
  }

  /**
   * Under what is in hand, else over it, else at the picture's foot. It moves when something else is taken in hand or
   * after a drag, and never because of its own buttons: the next press has to find them where they were.
   */
  let isOwn = false;
  function place() {
    const shapes = held(); if (!shapes.length) { bar.inert = true; return; }
    if (isOwn) return;
    change.hidden = shapes.length > 1 || shapes[0].type !== "text";
    const box = around(shapes), to = picture.clientWidth / SIDE, room = picture.clientWidth, { offsetWidth: w, offsetHeight: h } = bar;
    const left = Math.min(Math.max((box.x + box.width / 2) * to - w / 2, EDGE), room - w - EDGE), under = Math.max((box.y + box.height) * to + GAP, EDGE), over = box.y * to - KNOB - GAP - h;
    bar.style.translate = `${Math.round(left)}px ${Math.round(under + h + EDGE <= room ? under : over >= EDGE ? over : room - h - EDGE)}px`;
    if (bar.inert) { void bar.offsetWidth; bar.inert = false; } // (it comes up where it belongs, and does not travel there)
  }
  doc.on("selectionChange", place);
  // (Out of the way of a drag. A press on the picture is over a moment before the document knows.)
  $("canvas").addEventListener("pointerdown", (event) => { if (event.button === 0 && event.isPrimary) bar.dataset.off = ""; });
  // (A menu, or another window, takes the end of a press away.)
  for (const end of ["pointerup", "pointercancel", "contextmenu", "blur"]) addEventListener(end, () => setTimeout(() => { if (!("off" in bar.dataset)) return; place(); void bar.offsetWidth; delete bar.dataset.off; }));

  const own = (act) => { isOwn = true; try { act(); } finally { isOwn = false; } };
  const ids = (shapes) => shapes.map(({ id }) => id);
  function grow(by) {
    const shapes = held(); if (!shapes.length) return;
    const { x, y, width, height } = around(shapes), side = Math.max(width, height) * by; if (by > 1 ? side > MOST : side < LEAST) return;
    const op = { kind: "scale", origin: { x: x + width / 2, y: y + height / 2 }, sx: by, sy: by };
    own(() => doc.transact("Size", (tx) => { for (const { id } of shapes) tx.update(id, (shape) => schema.transform(shape, op, measure)); }, { origin: "user", coalesceKey: `size:${ids(shapes)}` }));
  }
  function more() {
    const shapes = held(); if (!shapes.length) return false;
    // (Down and to the right, so that a row of them can be seen; from the edge it starts again on the other side.)
    const { x, y, width, height } = around(shapes), next = (at, size) => (at + size / 2 + 46 > SIDE - 40 ? 60 - at : 46), op = { kind: "translate", dx: next(x, width), dy: next(y, height) };
    const made = shapes.map((shape) => ({ ...schema.transform(shape, op, measure), id: generateShapeId() }));
    own(() => doc.transact("One more", (tx) => { for (const shape of made) tx.add(page(), shape); tx.select(ids(made)); }, { origin: "user" }));
    return true;
  }

  $("smaller").addEventListener("click", () => grow(1 / STEP)); $("larger").addEventListener("click", () => grow(STEP)); $("copy").addEventListener("click", more);
  $("front").addEventListener("click", () => own(() => doc.bringToFront(ids(held()))));
  /** Away with it. The bar goes too, and if the focus was in it, that goes on to what brings it back. */
  function drop() { const had = bar.contains(document.activeElement), isGone = doc.deleteSelection(); if (isGone && had) setTimeout(() => $("undo").focus({ preventScroll: true })); return isGone; }
  $("drop").addEventListener("click", drop);
  change.addEventListener("click", () => { const [shape] = held(); if (shape) onText(shape.id); });

  return {
    held, place,
    /** A key for what is in hand: whether it was one. */
    key(event) {
      const isCommand = event.metaKey || event.ctrlKey, by = ARROWS[event.key];
      if (isCommand && !event.altKey && event.key.toLowerCase() === "d") return more();
      if ((event.key === "Delete" || event.key === "Backspace") && !isCommand) return drop();
      if (!by || isCommand || event.altKey) return false;
      const step = event.shiftKey ? 40 : 8; if (!doc.nudgeSelection(by[0] * step, by[1] * step)) return false; place(); return true;
    },
  };
}
