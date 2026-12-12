/**
 * The text position for a finger, also where it is over no letter.
 *
 * A browser answers `caretPositionFromPoint` as it likes there: Chromium up to 150 names a
 * PDF.js text layer itself, offset 0 (the start of its text), below a line that newer ones
 * give the end of; `.endOfContent` and `null` happen too.
 */

type TextPosition = [Node, number];

/** A line of a text node: its box, and how far the point is from it (0 when level with it) */
interface Line {
  node: Text;
  box: DOMRect;
  dx: number;
  dy: number;
}

/** What the browser says is under a point (client coordinates); in a shadow root when `root` is one */
function caretAt(x: number, y: number, root: Node): TextPosition | undefined {
  const pos = document.caretPositionFromPoint?.(
    x,
    y,
    root instanceof ShadowRoot ? { shadowRoots: [root] } : undefined
  );
  if (pos) return [pos.offsetNode, pos.offset];
  const range = document.caretRangeFromPoint?.(x, y);
  return range ? [range.startContainer, range.startOffset] : undefined;
}

const isText = (at: TextPosition | undefined): at is TextPosition =>
  at?.[0].nodeType === Node.TEXT_NODE;

const closest = (lines: Line[], far: (line: Line) => number): Line =>
  lines.reduce((a, b) => (far(b) < far(a) ? b : a));

/**
 * The position in the container's text for a point (client coordinates). The browser's own
 * where that is in a text: undefined when the text is not the container's (another page's).
 * Else the nearest: below the text its end, above it its start, beside a line that end of
 * the line, between two lines the nearer one.
 */
export function textPositionAt(container: Node, x: number, y: number): TextPosition | undefined {
  const root = container.getRootNode();
  const at = caretAt(x, y, root);
  if (isText(at)) return container.contains(at[0]) ? at : undefined;

  const lines: Line[] = [];
  const range = document.createRange();
  const texts = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  for (let node; (node = texts.nextNode() as Text | null); ) {
    if (!node.data.trim()) continue;
    range.selectNodeContents(node);
    for (const box of range.getClientRects()) {
      if (box.width < 1 || box.height < 1) continue;
      const dx = Math.max(box.left - x, 0, x - box.right);
      lines.push({ node, box, dx, dy: Math.max(box.top - y, 0, y - box.bottom) });
    }
  }
  if (!lines.length) return;

  // The lines of the nearest one's column: level with the end of a short line, or under the
  // last line of a column, the text of the column beside it is no answer. (A line can be many
  // spans: the nearest one's reaches over the gaps narrower than it is high.)
  const { box: near } = closest(lines, (l) => Math.hypot(l.dx, l.dy));
  let { left, right } = near;
  const row = lines.filter((l) => l.box.top < near.bottom && l.box.bottom > near.top);
  for (let grown = true; grown; ) {
    grown = false;
    for (const { box } of row) {
      if (box.left - right > near.height || left - box.right > near.height) continue;
      if (box.left >= left && box.right <= right) continue;
      left = Math.min(left, box.left);
      right = Math.max(right, box.right);
      grown = true;
    }
  }
  const column = lines.filter((l) => l.box.left < right && l.box.right > left);

  for (const all of [lines, column]) {
    const last = all[all.length - 1]!.node;
    if (all.every((l) => l.box.bottom <= y)) return [last, last.length];
    if (all.every((l) => l.box.top >= y)) return [all[0]!.node, 0];
  }

  // The browser knows the letters: asked again on the line itself. (One that does not say, as
  // an older Safari in a shadow root, is no help: nothing, rather than a whole line.)
  const { box } = closest(column, (l) => l.dy * 1e5 + l.dx);
  const on = caretAt(
    Math.max(Math.min(x, box.right - 1), box.left + 1),
    (box.top + box.bottom) / 2,
    root
  );
  return isText(on) && container.contains(on[0]) ? on : undefined;
}
