/**
 * The words under a note's marks, read from the page's text flow (`text-flow.ts`): the same text a quote is made of and
 * searched in, so the words of a note are found again as they were read.
 *
 * A note must never carry what a person typed, so there are two guards: a layer that holds user input is refused, and
 * the flow passes over the text of fields and editable regions in the ones that are read.
 */

import { normalizeTrim } from "./generated";
import { schema } from "./marks";
import type { Mark } from "./marks";
import { buildFlow, isEditableRegion, isFormControl, readFlowCharsInArea } from "./text-flow";
import type { TextFlow } from "./text-flow";

/** What a person types into: form controls and editable regions. */
const USER_INPUT = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** True when the element is, is inside, or contains something a person types into. */
export function holdsUserInput(element: Element): boolean {
  return isFormControl(element) || isEditableRegion(element) || element.querySelector(USER_INPUT) !== null;
}

/**
 * Whether a reader sees a space, or the end of a line, between the last character of one text node and the first of the
 * next, whichever of them is to the left (a `<br>`, links side by side in a row, an icon between two words). Two nodes
 * that touch hold one word.
 */
function isApart(a: DOMRect, b: DOMRect): boolean {
  const height = Math.min(a.height, b.height);
  const between = Math.max(a.left, b.left) - Math.min(a.right, b.right);
  return Math.abs(a.top + a.height / 2 - b.top - b.height / 2) > height / 2 || between > height * 0.1 || between < height * -0.2;
}

/**
 * The text of the flow whose characters have their centre in the mark. A mark without a fill holds the text it is drawn
 * round, and so does a pen stroke that is left open: that is inside when it is closed from its last point to its first.
 */
function textIn(flow: TextFlow, mark: Mark, origin: DOMRect): string {
  // (The core tests the inside of a shape that has a fill.)
  const fill = "#000";
  const solids: Mark[] = [{ ...mark, style: { ...mark.style, fill } }];
  if (mark.type === "freehand") solids.push({ ...mark, closed: true, pathMode: "linear", style: { fill, stroke: "none" } });
  const { x, y, width, height } = schema.bounds(mark);
  let text = "";
  /** Where the flow goes on after the last character taken: the next one there follows it without a space. */
  let next = -1;
  let last: DOMRect | undefined;
  readFlowCharsInArea(flow, { first: 0, last: flow.segments.length - 1 }, { x: x + origin.left, y: y + origin.top, width, height }, (at, end, rect, isFirst) => {
    // (The browser shows nothing for it: a soft hyphen in a word.)
    if (!rect.width || !rect.height) {
      if (next === at) next = end;
      return;
    }
    if (isFirst && last && isApart(last, rect)) next = -1;
    last = rect;
    const point = { x: rect.left + rect.width / 2 - origin.left, y: rect.top + rect.height / 2 - origin.top };
    if (!solids.some((solid) => schema.hitTest(solid, point).hit)) return;
    text += (text && next !== at ? " " : "") + flow.text.slice(at, end);
    next = end;
  });
  return normalizeTrim(text);
}

/**
 * The words under the marks. They are looked for in the anchor element (or its nearest non-inline ancestor), never in the
 * whole page, and never in a layer that holds user input: then nothing is read and the result is `undefined`.
 *
 * The marks are in the canvas's px: its top-left corner is their origin.
 */
export function wordsUnder(anchor: Element, shapes: readonly Mark[], canvas: HTMLCanvasElement): string | undefined {
  const { body, documentElement, defaultView } = anchor.ownerDocument;
  const view = defaultView as Window & typeof globalThis;
  let layer: Element | null = anchor;
  while (layer && layer !== documentElement) {
    const { display } = view.getComputedStyle(layer);
    if (display !== "inline" && display !== "contents") break;
    layer = layer.parentElement;
  }
  if (!(layer instanceof view.HTMLElement) || layer === body || holdsUserInput(layer)) return undefined;
  const flow = buildFlow(layer);
  const origin = canvas.getBoundingClientRect();
  // (Each text once, though several marks are on it.)
  return [...new Set(shapes.map((mark) => textIn(flow, mark, origin)).filter(Boolean))].join(" ") || undefined;
}
