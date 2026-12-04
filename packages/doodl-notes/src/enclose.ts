/**
 * Closed shapes anchor to what they enclose.
 *
 * An oval or a box drawn loosely around a button is larger than the button, so "the smallest element that holds
 * 80 % of the marks' box" picks the card the button sits in. When the note is one closed mark (an oval, a box, a
 * polygon, or a pen stroke that comes back to where it started) the anchor is what lies inside it:
 * 1. the element under the mark's centre (the overlay's own host is skipped), then its ancestors, as long as the
 *    ancestor is still enclosed: at least 70 % of its box lies inside the mark (a 5 x 5 grid of points, tested
 *    with the core's `isPointInShape`). The climb passes a button's inner `span` and stops below the card, which
 *    lies mostly outside the mark;
 * 2. it is taken only if it holds at most one control, no other control lies inside the mark, and it fills at
 *    least a tenth of the mark's inside and at least twice as much as **the sum of all other content** (a 9 x 9
 *    grid over the mark: what is under each point inside it; the text of an element around it, such as the
 *    sentence a link is in, counts as other content, and an inline element such as a link that sits among the
 *    text of its parent is refused). That is stricter than the council's rule, which asks only that the element
 *    fill 10 % of the mark's inside. A circle around empty space, or around two buttons (with or without a row
 *    around them), is left to the 80 % rule.
 * Open marks (underlines, strike-throughs, brackets) and notes of several marks never come here.
 */

import { getShapeBounds, isPointInShape } from "@n-uf/doodl";
import type { DrawShape, FreehandShape } from "@n-uf/doodl";

const CONTROLS = "a,button,input,select,textarea,summary,[role=button],[role=link]";

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Call `visit` with the centre of each cell of an n x n grid over `r`. */
function grid(n: number, r: Rect, visit: (x: number, y: number) => void): void {
  for (let i = 0; i < n * n; i++) visit(r.x + (r.width * ((i % n) + 0.5)) / n, r.y + (r.height * (Math.floor(i / n) + 0.5)) / n);
}

/**
 * The element one closed mark encloses, or undefined (the note is not one closed mark, nothing is enclosed, or what
 * is enclosed is too small a part of the mark). `shapes` are in viewport px; `skip` says which elements are the
 * overlay's own.
 */
export function enclosedElement(
  shapes: readonly DrawShape[],
  doc: Document,
  skip: (element: Element) => boolean,
): Element | undefined {
  const mark = shapes[0] as FreehandShape | undefined;
  if (!mark || shapes.length > 1) return undefined;
  const b = getShapeBounds(mark);
  const [first, last] = [mark.points?.[0], mark.points?.at(-1)];
  // A pen stroke is a loop when its ends are close (a third of its size); the other closed types have an interior as they are.
  const closed =
    mark.type === "freehand"
      ? mark.closed || (first && last && Math.hypot(first.x - last.x, first.y - last.y) <= Math.max(b.width, b.height) / 3)
      : /^(rect|ellipse|polygon)$/.test(mark.type);
  if (!closed) return undefined;
  // The core tests the inside of a shape that has a fill.
  const solid = { ...mark, closed: true, style: { ...mark.style, fill: "#000" } };
  const inside = (x: number, y: number): boolean => isPointInShape({ x, y }, solid, 0);
  const root = doc.body ?? doc.documentElement;
  const topAt = (x: number, y: number): Element | undefined =>
    doc.elementsFromPoint(x, y).find((element) => root.contains(element) && !skip(element));

  let best: Element | undefined;
  for (let el = topAt(b.x + b.width / 2, b.y + b.height / 2); el && el !== root; el = el.parentElement as Element) {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    let held = 0;
    grid(5, rect, (x, y) => void (inside(x, y) && held++));
    if (held < 17.5) break;
    best = el;
  }
  // A container of several controls (two buttons side by side) is "several elements": the 80 % rule decides.
  if (!best || best.querySelectorAll(CONTROLS).length > 1) return undefined;

  const target = best;
  const range = doc.createRange();
  // The element's own text that lies under the point (not text of its children, nor blank space beside it).
  const textAt = (element: Element, x: number, y: number): Text | undefined => {
    for (const node of element.childNodes) {
      if (node.nodeType !== 3 || !node.textContent?.trim()) continue;
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return node as Text;
    }
  };
  const inline = doc.defaultView?.getComputedStyle(target).display === "inline";
  let total = 0;
  let mine = 0;
  let others = 0;
  let control = false;
  let crowded = false;
  grid(9, b, (x, y) => {
    if (!inside(x, y)) return;
    total++;
    const top = topAt(x, y);
    if (!top) return;
    if (target.contains(top)) {
      mine++;
      return;
    }
    // Text of an element around the target (the sentence a link is in) is other content, though that element
    // contains the target; so is any element that does not.
    const text = textAt(top, x, y);
    if (!text && top.contains(target)) return;
    others++;
    if (!top.contains(target)) control ||= top.closest(CONTROLS) !== null;
    // An inline element (a link) with text of its own parent inside the mark is a word in a sentence.
    crowded ||= inline && text?.parentNode === target.parentNode;
  });
  return !control && !crowded && mine >= total / 10 && others * 2 < mine ? target : undefined;
}
