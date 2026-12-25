/**
 * The text of a page as one normalised string, with a map back to the text
 * nodes. Quotes are found in this string and turned back into Ranges.
 *
 * Rules, the same wherever a flow is built (so a fingerprint made from the
 * anchor's flow and a quote searched in the page's flow agree):
 * - white space collapses to one space;
 * - a space is put between text in different block-level parents (decided by
 *   tag name, no layout needed), so "Pro plan" and a button after it do not
 *   run together;
 * - form controls (`input`, `textarea`, `select`, `option`) and editable
 *   regions are skipped: their content is what a person typed or chose, and
 *   must never end up in a note;
 * - scripts, styles and templates are skipped.
 *
 * Reads only the text nodes and tag names, so it forces no layout.
 */

/** Elements whose text is never part of the flow. */
const SKIPPED_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "TEMPLATE",
  "TEXTAREA",
  "SELECT",
  "OPTION",
  "OPTGROUP",
  "DATALIST",
  "INPUT",
  "HEAD",
  "TITLE",
]);

/** Inline tags: text on either side of one of these stays in one run. */
const INLINE_TAGS = new Set([
  "A",
  "ABBR",
  "B",
  "BDI",
  "BDO",
  "BIG",
  "CITE",
  "CODE",
  "DATA",
  "DEL",
  "DFN",
  "EM",
  "FONT",
  "I",
  "INS",
  "KBD",
  "LABEL",
  "MARK",
  "Q",
  "S",
  "SAMP",
  "SMALL",
  "SPAN",
  "STRONG",
  "SUB",
  "SUP",
  "TIME",
  "TT",
  "U",
  "VAR",
  "WBR",
]);

export type IgnorePredicate = (element: Element) => boolean;

/** One text node's place in the flow. */
export interface FlowSegment {
  node: Text;
  /** First index of this node's text in the flow. */
  start: number;
  /** One past the last index. */
  end: number;
  /** For each flow character of this node, its offset in the node's data. */
  offsets: number[];
}

export interface TextFlow {
  text: string;
  segments: FlowSegment[];
}

const isSpace = (ch: string) =>
  ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f" || ch === "\v" || ch === " ";

/** Is this element's text kept out of the flow? */
export function isSkippedElement(element: Element, ignored?: IgnorePredicate): boolean {
  if (SKIPPED_TAGS.has(element.tagName.toUpperCase())) return true;
  const editable = element.getAttribute("contenteditable");
  if (editable !== null && editable.toLowerCase() !== "false") return true;
  return ignored ? ignored(element) : false;
}

function blockOf(element: Element | null, cache: Map<Element, Element | null>): Element | null {
  const trail: Element[] = [];
  let current = element;
  let found: Element | null = null;
  while (current) {
    const cached = cache.get(current);
    if (cached !== undefined) {
      found = cached;
      break;
    }
    trail.push(current);
    if (!INLINE_TAGS.has(current.tagName.toUpperCase())) {
      found = current;
      break;
    }
    current = current.parentElement;
  }
  for (const el of trail) cache.set(el, found);
  return found;
}

/** Form controls whose own content is what a person typed or chose. */
const CONTROL_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT", "OPTION", "OPTGROUP", "DATALIST"]);

/** Is this element a form control (or part of one)? */
export function isFormControl(element: Element): boolean {
  return CONTROL_TAGS.has(element.tagName.toUpperCase());
}

/**
 * Is this element inside an editable region (`contenteditable`, on itself or
 * an ancestor, or a document in `designMode`)? What a person typed there must
 * not be read.
 */
export function isEditableRegion(element: Element): boolean {
  if (element.ownerDocument.designMode === "on") return true;
  if ((element as HTMLElement).isContentEditable === true) return true;
  for (let node: Element | null = element; node; node = node.parentElement) {
    const editable = node.getAttribute("contenteditable");
    if (editable !== null && editable.toLowerCase() !== "false") return true;
  }
  return false;
}

/**
 * Is `root` itself in a region the flow must not read: a skipped element, or
 * anything inside one (a paragraph inside a `contenteditable` div, a node under
 * an ignored host), or a document in `designMode`?
 */
function rootIsSkipped(root: Node, ignored?: IgnorePredicate): boolean {
  const doc = root.nodeType === 9 ? (root as Document) : root.ownerDocument;
  if (doc && doc.designMode === "on") return true;
  const start = root.nodeType === 1 ? (root as Element) : root.parentElement;
  for (let node: Element | null = start; node; node = node.parentElement) {
    if (isSkippedElement(node, ignored)) return true;
  }
  return root.nodeType === 1 && (root as HTMLElement).isContentEditable === true;
}

/**
 * Build the flow for the text under `root`. Empty when `root` is in a skipped
 * region. With `limit`, it stops once the flow holds that many characters, so a
 * fingerprint or a name does not walk a whole subtree.
 */
export function buildFlow(root: Node, ignored?: IgnorePredicate, limit?: number): TextFlow {
  const doc = root.nodeType === 9 ? (root as Document) : root.ownerDocument;
  if (!doc) return { text: "", segments: [] };
  if (rootIsSkipped(root, ignored)) return { text: "", segments: [] };

  const builder = flowBuilder();
  const walker = textWalker(doc, root, ignored);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (limit !== undefined && builder.length() >= limit) break;
    builder.add(node as Text);
  }
  return builder.result();
}

/** A walker over the elements and text of `root` that rejects whole skipped subtrees. */
function textWalker(doc: Document, root: Node, ignored?: IgnorePredicate): TreeWalker {
  // SHOW_ELEMENT (1) | SHOW_TEXT (4).
  return doc.createTreeWalker(root, 1 | 4, {
    acceptNode(node: Node) {
      if (node.nodeType === 3) return 1; // FILTER_ACCEPT
      return isSkippedElement(node as Element, ignored) ? 2 : 3; // REJECT : SKIP
    },
  });
}

/** Adds text nodes, in document order, and keeps the flow's normalisation rules in one place. */
function flowBuilder(): { length: () => number; add: (textNode: Text) => void; result: () => TextFlow } {
  let length = 0;
  const pieces: string[] = [];
  const segments: FlowSegment[] = [];
  const blockCache = new Map<Element, Element | null>();
  let endsWithSpace = true; // no leading space at the very start
  let lastBlock: Element | null | undefined;

  return {
    length: () => length,
    add(textNode) {
      const data = textNode.data;
      if (!data) return;

      let collapsed = "";
      const offsets: number[] = [];
      let prevSpace = false;
      for (let i = 0; i < data.length; i++) {
        const space = isSpace(data.charAt(i));
        if (space) {
          if (prevSpace) continue;
          collapsed += " ";
          prevSpace = true;
        } else {
          collapsed += data.charAt(i);
          prevSpace = false;
        }
        offsets.push(i);
      }
      // No two spaces in a row across node boundaries either.
      if (endsWithSpace && collapsed.startsWith(" ")) {
        collapsed = collapsed.slice(1);
        offsets.shift();
      }
      if (!collapsed) return;

      const block = blockOf(textNode.parentElement, blockCache);
      if (lastBlock !== undefined && block !== lastBlock && !endsWithSpace && !collapsed.startsWith(" ")) {
        pieces.push(" ");
        length += 1;
        endsWithSpace = true;
      }
      lastBlock = block;

      segments.push({ node: textNode, start: length, end: length + collapsed.length, offsets });
      pieces.push(collapsed);
      length += collapsed.length;
      endsWithSpace = collapsed.endsWith(" ");
    },
    result: () => ({ text: pieces.join(""), segments }),
  };
}

/** Characters that count as text (not white space) in a node's data. */
function contentLength(data: string): number {
  let n = 0;
  for (let i = 0; i < data.length; i++) if (!isSpace(data.charAt(i))) n++;
  return n;
}

/**
 * The flow of one element and a little text on each side of it, without
 * reading the rest of the page: the element's own text (up to `innerLimit`
 * characters), and the text nodes before and after it until each side holds
 * `around` characters. `first` and `last` are the segment indexes of the
 * element's own text, or null when it has none (or is in a skipped region).
 *
 * The text next to the element is what a quote's prefix and suffix are made
 * of, so this is enough to check them. The walk before and after uses the same
 * filter as `buildFlow`, so skipped regions stay out.
 */
export function localFlow(
  element: Element,
  ignored: IgnorePredicate | undefined,
  around: number,
  innerLimit = 4000,
): { flow: TextFlow; first: number; last: number } | null {
  const doc = element.ownerDocument;
  if (rootIsSkipped(element, ignored)) return null;

  const inner: Text[] = [];
  let innerLength = 0;
  const inside = textWalker(doc, element, ignored);
  for (let node = inside.nextNode(); node && innerLength < innerLimit; node = inside.nextNode()) {
    inner.push(node as Text);
    innerLength += contentLength((node as Text).data);
  }
  if (inner.length === 0) return null;

  const outside = textWalker(doc, doc.body ?? doc.documentElement, ignored);
  const before: Text[] = [];
  outside.currentNode = inner[0] as Text;
  for (let got = 0, node = outside.previousNode(); node && got < around; node = outside.previousNode()) {
    before.push(node as Text);
    got += contentLength((node as Text).data);
  }
  const after: Text[] = [];
  outside.currentNode = inner[inner.length - 1] as Text;
  // When the element's text was cut at `innerLimit`, what follows is still inside it: no suffix then.
  if (innerLength < innerLimit) {
    for (let got = 0, node = outside.nextNode(); node && got < around; node = outside.nextNode()) {
      after.push(node as Text);
      got += contentLength((node as Text).data);
    }
  }

  const builder = flowBuilder();
  for (let i = before.length - 1; i >= 0; i--) builder.add(before[i] as Text);
  for (const node of inner) builder.add(node);
  for (const node of after) builder.add(node);
  const flow = builder.result();

  const indexOf = new Map<Node, number>();
  flow.segments.forEach((segment, i) => indexOf.set(segment.node, i));
  let first = -1;
  let last = -1;
  for (const node of inner) {
    const index = indexOf.get(node);
    if (index === undefined) continue;
    if (first === -1) first = index;
    last = index;
  }
  return first === -1 ? null : { flow, first, last };
}

/** The segment that holds flow index `index`, or undefined for a gap or out of range. */
export function segmentAt(flow: TextFlow, index: number): FlowSegment | undefined {
  let lo = 0;
  let hi = flow.segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const segment = flow.segments[mid] as FlowSegment;
    if (index < segment.start) hi = mid - 1;
    else if (index >= segment.end) lo = mid + 1;
    else return segment;
  }
  return undefined;
}

/** A DOM Range over flow characters `[start, end)`, or null when the ends fall in a gap. */
export function rangeFromFlow(doc: Document, flow: TextFlow, start: number, end: number): Range | null {
  if (end <= start) return null;
  const from = segmentAt(flow, start);
  const to = segmentAt(flow, end - 1);
  if (!from || !to) return null;
  const range = doc.createRange();
  range.setStart(from.node, from.offsets[start - from.start] as number);
  range.setEnd(to.node, (to.offsets[end - 1 - to.start] as number) + 1);
  return range;
}

/**
 * Measure the characters of the segments `first` to `last` whose text node reaches into `area` (viewport px), and call
 * `visit` for each with its place in the flow (`at` to `end`: a character outside the basic plane is two long), its box,
 * and whether it is the first of its text node. The spaces of the flow are passed over. At most `limit` are measured.
 */
export function readFlowCharsInArea(
  flow: TextFlow,
  { first, last }: { first: number; last: number },
  area: { x: number; y: number; width: number; height: number },
  visit: (at: number, end: number, rect: DOMRect, isFirst: boolean) => void,
  limit = Infinity,
): void {
  for (const { node, start, end, offsets } of flow.segments.slice(first, last + 1)) {
    const range = node.ownerDocument.createRange();
    range.selectNodeContents(node);
    const { left, top, right, bottom } = range.getBoundingClientRect();
    if (Math.min(right, area.x + area.width) <= Math.max(left, area.x) || Math.min(bottom, area.y + area.height) <= Math.max(top, area.y)) continue;
    for (let at = start, next: number; at < end; at = next) {
      next = Math.min(end, at + (flow.text.codePointAt(at)! > 0xffff ? 2 : 1));
      if (flow.text[at] === " ") continue;
      if (limit-- <= 0) return;
      range.setStart(node, offsets[at - start]!);
      range.setEnd(node, offsets[next - 1 - start]! + 1);
      // (At the start of a line a character may have a second box, of no width, at the end of the line before.)
      visit(at, next, [...range.getClientRects()].find((rect) => rect.width && rect.height) ?? range.getBoundingClientRect(), at === start);
    }
  }
}

/** Every index where `needle` starts in `haystack` (overlaps allowed). */
export function findAll(haystack: string, needle: string): number[] {
  const found: number[] = [];
  if (!needle) return found;
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(needle, from);
    if (at === -1) return found;
    found.push(at);
    from = at + 1;
  }
}

/**
 * The text of one element, in flow form, trimmed. With `limit` it reads only
 * the start of the element (the result may run a little past `limit`).
 */
export function elementText(element: Element, ignored?: IgnorePredicate, limit?: number): string {
  return buildFlow(element, ignored, limit).text.trim();
}

/** Index of the segment that holds flow index `index`, or -1. */
export function segmentIndexAt(flow: TextFlow, index: number): number {
  let lo = 0;
  let hi = flow.segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const segment = flow.segments[mid] as FlowSegment;
    if (index < segment.start) hi = mid - 1;
    else if (index >= segment.end) lo = mid + 1;
    else return mid;
  }
  return -1;
}

/**
 * The segments of `flow` that lie inside `element`, as `[first, last]` indexes,
 * or null when it has none. Text nodes are in document order, so the ones under
 * an element are contiguous and two binary searches find them.
 */
export function segmentSpan(flow: TextFlow, element: Element): { first: number; last: number } | null {
  const segments = flow.segments;
  // Lower bound: the first segment that is not before the element.
  let lo = 0;
  let hi = segments.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const node = (segments[mid] as FlowSegment).node;
    const before = (element.compareDocumentPosition(node) & 2) !== 0 && !element.contains(node);
    if (before) lo = mid + 1;
    else hi = mid;
  }
  const first = lo;
  if (first >= segments.length || !element.contains((segments[first] as FlowSegment).node)) return null;
  // Upper bound: the first segment after `first` that is not inside it.
  lo = first;
  hi = segments.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (element.contains((segments[mid] as FlowSegment).node)) lo = mid + 1;
    else hi = mid;
  }
  return { first, last: lo - 1 };
}
