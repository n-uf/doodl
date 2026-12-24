import type { Bounds, TextLayerIndex, TextLayerIndexOptions } from "../contracts";

/** What a person types into. An island that cannot be edited inside a region that can is still left out. */
const EDITABLE = 'input,textarea,select,[contenteditable]:not([contenteditable="false" i])';
/** Text in two of these is not one word, whatever the markup has between them. */
const BLOCK = "address,article,aside,blockquote,button,dd,div,dt,figcaption,figure,footer,form,h1,h2,h3,h4,h5,h6,header,li,main,nav,option,p,pre,section,select,td,textarea,th";

/**
 * Reads the text of a DOM text layer once, for searching, extracting and marking.
 *
 * Reading it measures nothing, so it is cheap on a page of any size: only `getRects` asks the browser
 * for boxes. The text of two nodes is joined as it is ("SOFT" and "WARE" are one word), with one space
 * where the markup ends a line: a `<br>`, or the edge of a block. That space is in no node.
 */
export const createTextLayerIndex: (layer: HTMLElement, options?: TextLayerIndexOptions) => TextLayerIndex = (
  layer,
  { scale = 1, offset = { x: 0, y: 0 }, skipEditable = false, filterNode } = {}
) => {
  const page = layer.ownerDocument;
  const nodes: { node: Text; start: number }[] = [];
  let text = "";
  let block: Element | null | undefined;
  let lineEnded = false;

  // 5: elements and text (`NodeFilter` is not there on every page a layer comes from)
  const walker = page.createTreeWalker(layer, 5);
  for (let next = walker.nextNode(); next; next = walker.nextNode()) {
    if (next.nodeType !== 3) {
      lineEnded ||= /^(BR|HR|INPUT)$/.test(next.nodeName);
      continue;
    }
    const node = next as Text;
    if (!node.length) continue;
    const parent = node.parentElement;
    if (parent?.closest(skipEditable ? `script,style,${EDITABLE}` : "script,style") || (filterNode && !filterNode(node))) {
      // (what is on both sides of text that is passed over does not become one word)
      lineEnded = true;
      continue;
    }

    const own = parent?.closest(BLOCK);
    // (a soft hyphen at the end of a line: the word goes on)
    if (text && (lineEnded || own !== block) && !/[\s\u00AD]$/.test(text) && !/^\s/.test(node.data)) text += " ";
    nodes.push({ node, start: text.length });
    text += node.data;
    block = own;
    lineEnded = false;
  }

  return {
    layer,
    text,
    nodes,
    getRects(start, end) {
      const origin = layer.getBoundingClientRect();
      const range = page.createRange();
      const rects: Bounds[] = [];
      for (const { node, start: first } of nodes) {
        if (first >= end) break;
        const from = Math.max(start - first, 0);
        const to = Math.min(end - first, node.length);
        if (from >= to) continue;
        range.setStart(node, from);
        range.setEnd(node, to);
        for (const { left, top, width, height } of range.getClientRects()) {
          if (width > 0 && height > 0) {
            rects.push({
              x: (left - origin.left - offset.x) / scale,
              y: (top - origin.top - offset.y) / scale,
              width: width / scale,
              height: height / scale,
            });
          }
        }
      }
      return rects;
    },
  };
};
