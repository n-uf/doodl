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

  const pieces: string[] = [];
  const segments: FlowSegment[] = [];
  const blockCache = new Map<Element, Element | null>();
  let length = 0;
  let endsWithSpace = true; // no leading space at the very start
  let lastBlock: Element | null | undefined;

  // SHOW_ELEMENT (1) | SHOW_TEXT (4); the filter rejects whole skipped subtrees.
  const walker = doc.createTreeWalker(root, 1 | 4, {
    acceptNode(node: Node) {
      if (node.nodeType === 3) return 1; // FILTER_ACCEPT
      return isSkippedElement(node as Element, ignored) ? 2 : 3; // REJECT : SKIP
    },
  });

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (limit !== undefined && length >= limit) break;
    const textNode = node as Text;
    const data = textNode.data;
    if (!data) continue;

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
    if (!collapsed) continue;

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
  }
  return { text: pieces.join(""), segments };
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
