/**
 * The words under a note's marks, read with the core's `extractTextInShape`.
 *
 * A note must never carry what a person typed, so there are two guards: a layer
 * that holds user input is refused, and the core is told to pass over the text of
 * fields and editable regions (`skipEditable`) in the ones that are read.
 */

import { createTextLayerIndex, extractTextInShape } from "@n-uf/doodl/text-layer";
import { schema } from "./marks";
import type { Mark } from "./marks";
import { isEditableRegion, isFormControl } from "./text-flow";

/** What a person types into: form controls and editable regions. */
const USER_INPUT = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** True when the element is, is inside, or contains something a person types into. */
export function holdsUserInput(element: Element): boolean {
  return isFormControl(element) || isEditableRegion(element) || element.querySelector(USER_INPUT) !== null;
}

/**
 * The words under the marks. The text layer is the anchor element (or its
 * nearest non-inline ancestor), never the whole page, and never a layer that
 * holds user input: then nothing is read and the result is `undefined`.
 *
 * The offset is where the canvas's top-left (the origin of the marks) is in the
 * text layer: `canvasRect - layerRect`, read now. (The other sign, which version 1
 * of the core wanted, returns nothing, silently.)
 */
export function wordsUnder(
  doc: Document,
  anchor: Element,
  shapes: readonly Mark[],
  canvas: HTMLCanvasElement,
): string | undefined {
  const win = doc.defaultView as Window & typeof globalThis;
  let found: Element | null = anchor;
  while (found && found !== doc.documentElement) {
    const display = win.getComputedStyle(found).display;
    if (display !== "inline" && display !== "contents") break;
    found = found.parentElement;
  }
  if (!(found instanceof win.HTMLElement) || found === doc.body) return undefined;
  const layer: HTMLElement = found;
  if (holdsUserInput(layer)) return undefined;
  const layerRect = layer.getBoundingClientRect();
  const canvasRect = canvas.getBoundingClientRect();
  const offset = { x: canvasRect.left - layerRect.left, y: canvasRect.top - layerRect.top };
  const index = createTextLayerIndex(layer, { offset, skipEditable: true });
  const parts: string[] = [];
  for (const shape of shapes) {
    const words = extractTextInShape(index, shape, schema).trim();
    if (words && !parts.includes(words)) parts.push(words);
  }
  return parts.length > 0 ? parts.join(" ") : undefined;
}
