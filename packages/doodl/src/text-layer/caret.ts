import type { Bounds, Point, TextLayerIndex } from "../contracts";

/** A place in the text, as `Selection.setBaseAndExtent` takes it. */
export type Caret = readonly [node: Text, offset: number];

interface Line {
  readonly node: Text;
  readonly start: number;
  readonly box: Bounds;
}
interface Char {
  readonly from: number;
  readonly to: number;
  readonly center: Point;
}

const centerOf = ({ x, y, width, height }: Bounds): Point => ({ x: x + width / 2, y: y + height / 2 });
const isIn = ({ x, y }: Point, box: Bounds): boolean => x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;

/**
 * Finds the place in a layer's text that is nearest to a point in page units, also where the point is over no letter.
 *
 * It reads the boxes of the index and does not ask the browser what is at the point: over no letter each browser
 * answers something else, Chromium the start of a PDF.js layer.
 */
export function createCaretFinder({ layer, nodes, getRects }: TextLayerIndex): (point: Point) => Caret | null {
  const win = layer.ownerDocument.defaultView!;
  const lines = nodes.flatMap(({ node, start }): Line[] => {
    // (the box around slanted text, a watermark, takes in half the page)
    const [, a = "1", b = "0"] = /^matrix\(([^,]+),([^,]+)/.exec(win.getComputedStyle(node.parentElement!).transform) ?? [];
    if (!/\S/.test(node.data) || Math.abs(Number(a) * Number(b)) > 0.2) return [];
    return getRects(start, start + node.length).map((box) => ({ node, start, box }));
  });
  const chars = new Map<Line, readonly Char[]>();

  /** The characters that are on a line, one for each code point. */
  const charsOf = (line: Line): readonly Char[] => {
    const known = chars.get(line);
    if (known) return known;
    let to = 0;
    const found = Array.from(line.node.data).flatMap((char): Char[] => {
      const from = to;
      to += char.length;
      const [box] = getRects(line.start + from, line.start + to);
      const center = box && centerOf(box);
      return center && isIn(center, line.box) ? [{ from, to, center }] : [];
    });
    chars.set(line, found);
    return found;
  };

  return ({ x, y }) => {
    const closest = (all: readonly Line[], weight: number): Line => {
      const far = ({ box }: Line): number => Math.max(box.x - x, 0, x - box.x - box.width) + Math.max(box.y - y, 0, y - box.y - box.height) * weight;
      return all.reduce((best, line) => (far(line) < far(best) ? line : best));
    };
    if (!lines.length) return null;
    // The nearest line, and those over and under it: beside the end of a short line the next column is no answer.
    const near = closest(lines, 1).box;
    const line = closest(
      lines.filter(({ box }) => box.x <= near.x + near.width && box.x + box.width >= near.x),
      1e5
    );
    const on = charsOf(line);
    if (!on.length) return null;
    const distance = ({ center }: Char): number => Math.hypot(center.x - x, center.y - y);
    const char = on.reduce((best, one) => (distance(one) < distance(best) ? one : best));
    // Past its middle, in the direction the line runs (it can run to the left, or down a page that is turned).
    const first = on[0]!.center;
    const last = on[on.length - 1]!.center;
    const along = on.length > 1 ? { x: last.x - first.x, y: last.y - first.y } : { x: 1, y: 0 };
    const isPast = (x - char.center.x) * along.x + (y - char.center.y) * along.y > 0;
    return [line.node, isPast ? char.to : char.from];
  };
}
