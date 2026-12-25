/**
 * Text layers with a layout, for jsdom, which has none: each character has a box, and a stubbed
 * `Range.getClientRects` answers with them as a browser does, one box for each line of a text node.
 */
import type { Bounds } from "../../../contracts";

export const CHAR = 10;
export const LINE = 20;
/** Where a layer is in the window, so a test sees when an offset is forgotten. */
export const ORIGIN = { x: 7, y: 11 };

/** The boxes of a text node's characters (UTF-16 units), in CSS pixels of the layer. `null`: not shown. */
const boxes = new WeakMap<Text, readonly (Bounds | null)[]>();
/** Each stretch of a text node that was measured. */
export const measured: { node: Text; from: number; to: number }[] = [];

const asRect = ({ x, y, width, height }: Bounds): DOMRect => new DOMRect(ORIGIN.x + x, ORIGIN.y + y, width, height);

export function installLayout(): void {
  Range.prototype.getClientRects = function (this: Range) {
    const node = this.startContainer as Text;
    measured.push({ node, from: this.startOffset, to: this.endOffset });
    const lines: Bounds[] = [];
    for (const box of (node.isConnected ? boxes.get(node) : undefined)?.slice(this.startOffset, this.endOffset) ?? []) {
      if (!box) continue;
      const last = lines[lines.length - 1];
      if (last && last.y === box.y && last.height === box.height && box.x >= last.x) {
        lines[lines.length - 1] = { ...last, width: Math.max(last.width, box.x + box.width - last.x) };
      } else lines.push(box);
    }
    return lines.map(asRect) as unknown as DOMRectList;
  };
}

export function place(node: Text, of: readonly (Bounds | null)[]): Text {
  boxes.set(node, of);
  return node;
}

/** `text` in a row from `x`, `y`; `\n` goes to the next line and is not shown. */
export function row(text: string, x = 0, y = 0, scale = 1): Text {
  let at = x;
  let line = y;
  return place(
    document.createTextNode(text),
    text.split("").map((char) => {
      if (char === "\n") {
        at = x;
        line += LINE;
        return null;
      }
      const box = { x: at * scale, y: line * scale, width: CHAR * scale, height: LINE * scale };
      at += CHAR;
      return box;
    })
  );
}

export function mountLayer(...children: Node[]): HTMLElement {
  const layer = document.createElement("div");
  layer.className = "textLayer";
  layer.append(...children);
  layer.getBoundingClientRect = () => (layer.isConnected ? new DOMRect(ORIGIN.x, ORIGIN.y, 2000, 2000) : new DOMRect());
  document.body.append(layer);
  return layer;
}

export function element(tag: string, ...children: (Node | string)[]): HTMLElement {
  const made = document.createElement(tag);
  made.append(...children);
  return made;
}

/** A PDF page as PDF.js lays it out: one absolutely placed span for each line, and a `<br>` after it. */
export function pdfLines(lines: readonly string[], scale = 1): HTMLElement {
  return mountLayer(...lines.flatMap((line, i) => [element("span", row(line, 0, i * LINE, scale)), element("br")]));
}

export interface CapturedLine {
  readonly phrase: string;
  readonly scale: number;
  readonly chars: readonly { readonly c: string; readonly r: readonly number[]; readonly n: number }[];
}

/** The text layer of a line that was captured from a real PDF, one span for each of its text nodes. */
export function mountCaptured({ chars }: CapturedLine): HTMLElement {
  const spans = [...new Set(chars.map(({ n }) => n))].map((n) => {
    const own = chars.filter((char) => char.n === n);
    const node = document.createTextNode(own.map(({ c }) => c).join(""));
    return element(
      "span",
      place(
        node,
        own.map(({ r: [left, top, right, bottom] }) => ({ x: left!, y: top!, width: right! - left!, height: bottom! - top! }))
      )
    );
  });
  return mountLayer(...spans);
}
