/**
 * The text position for a finger, also where it is over no letter.
 *
 * A browser answers `caretPositionFromPoint` as it likes there: Chromium names a PDF.js text
 * layer itself, offset 0 (the start of its text), on any PDF.js text layer (145 and 159 alike);
 * `.endOfContent` and `null` happen too.
 */

type TextPosition = [node: Node, offset: number];

/** A line of a text node, the box around it, and the pieces of the whole line (a PDF can cut it) */
interface Line {
  node: Text;
  box: DOMRect;
  row: Line[];
  /** Its text runs right to left: its end is on the left */
  rtl: boolean;
}

/** What the browser says is under a point (client coordinates); in a shadow root when `root` is one */
function caretAt({ x, y }: { x: number; y: number }, root: Node): TextPosition | undefined {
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

/**
 * One press on the container's text. For each point of it (client coordinates): where the
 * press began and where the point is, as `setBaseAndExtent` takes them.
 *
 * A point is where the browser says, if that is in a text: undefined when the text is not the
 * container's (another page's). Else it is the nearest place: below a column of text its end,
 * above it its start, beside a line that end of the line, between two lines the nearer one.
 * The lines are read when first needed, and again only when the container has moved or changed
 * size since: the page can scroll or zoom during a press.
 */
export function textPress(
  container: Element
): (x: number, y: number) => [...TextPosition, ...TextPosition] | undefined {
  const root = container.getRootNode();
  let start: TextPosition | undefined;
  let lines: Line[];
  /** The text across the page (a watermark) */
  let across: Node[];
  /** Where the container was when the lines were read */
  let place: string;
  /** From the window's directions to the text's own: a page can be turned */
  let upright: DOMMatrix;

  return (x, y) => {
    let p = { x, y };

    const closest = (all: Line[], weight: number): Line => {
      const far = ({ box }: Line): number =>
        Math.max(box.left - p.x, 0, p.x - box.right) +
        Math.max(box.top - p.y, 0, p.y - box.bottom) * weight;
      return all.reduce((a, b) => (far(b) < far(a) ? b : a));
    };

    const read = (): Line[] => {
      const found: Line[] = [];
      across = [];
      const range = document.createRange();
      const texts = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      for (let node; (node = texts.nextNode() as Text | null); ) {
        const { visibility, userSelect, transform, direction } = getComputedStyle(node.parentElement!);
        const { a, b } = new DOMMatrix(transform);
        // (slanted text, a watermark, is no line: the box around it takes in half the page. A
        // scan a little askew is)
        const slanted = Math.abs(a * b) > 0.2;
        if (slanted) across.push(node);
        if (!node.data.trim() || visibility !== "visible" || userSelect === "none" || slanted) continue;
        range.selectNodeContents(node);
        for (const box of range.getClientRects()) if (box.width >= 1) found.push({ node, box, row: [], rtl: direction === "rtl" });
      }
      if (!found.length) return found;

      // The directions of the text the press began in, or of the nearest line: the layer of a
      // page turned by 90 degrees can hold text turned back by 90. Only the turns: PDF.js also
      // stretches each text to its width, and distances must not depend on the text pressed
      upright = new DOMMatrix();
      for (let el: Node | null = start ? start[0] : closest(found, 1).node; (el = el.parentElement); ) {
        const { a, b } = new DOMMatrix(getComputedStyle(el as Element).transform);
        upright.rotateFromVectorSelf(a, -b);
      }
      let last: Line | undefined;
      for (const line of found) {
        const a = upright.transformPoint(line.box);
        const b = upright.transformPoint({ x: line.box.right, y: line.box.bottom });
        line.box = new DOMQuad(a, b, a, b).getBounds();
        // Level with the one before it: the same line. (Not any level one: the lines of the
        // column beside are level too, but the text runs through a column first. Level is by the
        // middles, or a drop cap would take the heading beside its foot)
        if (
          last &&
          Math.abs(last.box.top + last.box.bottom - a.y - b.y) < Math.min(line.box.height, last.box.height)
        )
          line.row = last.row;
        line.row.push(line);
        last = line;
      }
      return found;
    };

    let at = caretAt(p, root);
    if (!isText(at)) {
      const now = JSON.stringify(container.getBoundingClientRect());
      if (now !== place) lines = read();
      place = now;
      if (!lines.length) return;
      p = upright.transformPoint(p);

      // The nearest line and those over and under it: level with the end of a short line, or
      // under a column, the text beside them is no answer
      const near = closest(lines, 1).row;
      const column = lines.filter(({ box }) => near.some((l) => box.left <= l.box.right && box.right >= l.box.left));
      const { row } = closest(column, 1e5);
      const line = closest(row, 0);
      const { box, node } = line;
      const last = row.at(-1)!.node;
      // Beside the line, that end of its text when the text has no other line: not asked of the
      // browser 1 px inside the line, which is in the first half of a letter narrower than 2 px
      // (a full stop or an l on a phone) and leaves that letter out. (Right to left, the end is
      // on the left: 1 for the end, 0 for the start)
      const end = p.x < box.left ? +line.rtl : p.x > box.right ? +!line.rtl : -1;
      if (column.every((l) => l.box.bottom <= p.y)) at = [last, last.length];
      else if (column.every((l) => l.box.top >= p.y)) at = [row[0]!.node, 0];
      else if (end >= 0 && !lines.some((l) => l.node === node && l !== line)) at = [node, end * node.length];
      else {
        // The browser knows the letters: asked again on the line itself. (One that does not say,
        // as an older Safari in a shadow root, is no help: nothing, rather than a whole line.)
        at = caretAt(
          upright.inverse().transformPoint({
            x: Math.max(Math.min(p.x, box.right - 1), box.left + 1),
            y: (box.top + box.bottom) / 2,
          }),
          root
        );
        // (a watermark over the line, last in the page so on top: the nearer end of the line)
        if (at && across.includes(at[0])) at = [node, p.x * 2 > box.left + box.right !== line.rtl ? node.length : 0];
      }
    }
    if (isText(at) && container.contains(at[0])) return [...(start ??= at), ...at];
  };
}
