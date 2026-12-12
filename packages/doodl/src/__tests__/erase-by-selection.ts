/**
 * Erase (or mark) text the way a person does, through the public API: the text tool, a press on the text layer, a DOM
 * selection of the characters, the release, and the frame the selection is read in.
 *
 * For tests whose text layer is laid out by a stubbed `Range.getBoundingClientRect` (one box a character, jsdom has no
 * layout). `Range.getClientRects`, which the selection driver reads, is answered from the same stub.
 */

import type { Doodl } from "../doodl";
import type { Bounds } from "../types/geometry";

/** The text position where the character box that starts (or ends) at `x`, on the line at `y`, starts (or ends). */
function textPositionAt(layer: HTMLElement, x: number, y: number, edge: "start" | "end"): [Text, number] {
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    for (let i = 0; i < node.length; i++) {
      const range = document.createRange();
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const box = range.getBoundingClientRect();
      if (box.top === y && (edge === "start" ? box.left : box.right) === x) {
        return [node, edge === "start" ? i : i + 1];
      }
    }
  }
  throw new Error(`no character ${edge}s at ${x}, ${y}`);
}

/**
 * Select the text from the first rect's start to the last rect's end (rects of characters, in reading order, with
 * nothing between them) with `tool`, at scale 1 and the text layer at the origin.
 */
export function selectTextWith(doodl: Doodl, tool: "text-highlight" | "text-unhighlight", rects: Bounds[]): void {
  const layer = doodl.getTextLayer();
  if (!layer) throw new Error("no text layer: nothing to select");
  const first = rects[0]!;
  const last = rects[rects.length - 1]!;
  const from = textPositionAt(layer, first.x, first.y, "start");
  const to = textPositionAt(layer, last.x + last.width, last.y, "end");

  const rangeProto = Range.prototype as { getClientRects?: unknown };
  const savedRects = rangeProto.getClientRects;
  const savedFrame = globalThis.requestAnimationFrame;
  const frames: FrameRequestCallback[] = [];
  rangeProto.getClientRects = function (this: Range) {
    return [this.getBoundingClientRect()];
  };
  globalThis.requestAnimationFrame = (callback) => frames.push(callback);
  try {
    const y = first.y + first.height / 2;
    doodl.setTool(tool);
    from[0].parentElement!.dispatchEvent(new MouseEvent("mousedown", { clientX: first.x, clientY: y, bubbles: true }));
    window.getSelection()!.setBaseAndExtent(...from, ...to);
    document.dispatchEvent(
      new MouseEvent("mouseup", { clientX: last.x + last.width, clientY: last.y + last.height / 2, bubbles: true })
    );
    // the frame that reads the selection, and the one that clears it
    for (let round = 0; round < 2; round++) for (const frame of frames.splice(0)) frame(0);
  } finally {
    globalThis.requestAnimationFrame = savedFrame;
    if (savedRects) rangeProto.getClientRects = savedRects;
    else delete rangeProto.getClientRects;
  }
}
