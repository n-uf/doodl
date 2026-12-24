/**
 * Anchoring: tie a note to a page element and its text, and find them again.
 *
 * `createTarget` runs when a note is committed: it finds the anchor element
 * under the note's box and writes the selectors, the fingerprint and the facts
 * that go into the format. `resolveTargets` runs on load and on every reflow;
 * `resolveTarget` is its one-note wrapper.
 *
 * This needs a real DOM (layout, `getBoundingClientRect`, ranges); the tests
 * run in Chromium. Only the pure helpers in `generated.ts` run in Node.
 *
 * Scope of v0: one document. Anchoring reads the light DOM of the document it
 * is given. It does not enter shadow roots (open or closed) and never enters
 * iframes; a note on something inside a web component anchors to the host, and
 * a note on framed content cannot be made. (Tests pass an iframe's own
 * document as `document`; that is a document of its own, not a frame crossing.)
 *
 * Privacy: nothing here reads an input's `value`, a textarea's text, a
 * select's options or editable content. The text flow skips them (and
 * everything inside an editable region, ancestors included), and they are
 * never used for a name, a quote, a fingerprint or nearby text. Selectors on a
 * form control or inside an editable region use only an id, a test attribute
 * or `aria-label` (an editable region: id and test attributes), and a `data-*`
 * hook whose name says it holds a value or text is never used.
 *
 * `moved` (the selector matches but the content there has changed): see
 * `resolveMoved`.
 */

import {
  fingerprintOf,
  isStableClass,
  looksGenerated,
  normalizeText,
  normalizeTrim,
  quoteAttributeValue,
} from "./generated";
import { enclosedElement } from "./enclose";
import type { Mark } from "./marks";
import { knownSelectors, statusFromSelectors } from "./notes";
import type { KnownSelector, NoteBox, NoteElementFacts, NoteTarget, TextQuoteSelector, WriterNote } from "./notes";
import { MAX_SCALE, MIN_SCALE, anchorScale } from "./project";
import {
  buildFlow,
  elementText,
  findAll,
  isEditableRegion,
  isFormControl,
  localFlow,
  rangeFromFlow,
  segmentIndexAt,
  segmentSpan,
  type FlowSegment,
  type IgnorePredicate,
  type TextFlow,
} from "./text-flow";

/** An identifier made safe for a selector: the browser's own `CSS.escape` (anchoring needs a DOM anyway). */
const cssEscape = (value: string): string => CSS.escape(value);

/** The overlay's own host: an element (and what is inside it) or a predicate. */
export type IgnoreOption = Element | ((element: Element) => boolean);

export interface AnchorOptions {
  /** The page's document. Defaults to the global `document`; pass an iframe's to anchor inside it. */
  document?: Document;
  /** The overlay host, which is never an anchor and whose text is never read. */
  ignore?: IgnoreOption;
  /**
   * The words under the marks, as `wordsUnder` returns them.
   * When absent, `createTarget` reads the text that lies under the note's box.
   */
  words?: string;
  /** The anchor, when it is chosen already (one of `spanEnds`): it is not looked for. */
  element?: Element;
  /**
   * The marks as drawn, in viewport px. When they are all closed shapes (an oval, a box, a loop) and enclose one
   * element, that element is the anchor, before the 80 % rule (see `enclose.ts`).
   */
  shapes?: readonly Mark[];
  /**
   * A highlight: the range of the selected text. The anchor is the range's nearest element, and the quote is the
   * range's own text as the page's flow holds it (text of a field or an editable region is not in the flow, so it
   * is never in the quote), not the words under marks.
   */
  range?: Range;
}

export interface ResolveOptions extends Pick<AnchorOptions, "document" | "ignore"> {
  /** For each target (same order), whether the result must carry the range of the quote (a highlight draws it). */
  ranges?: readonly boolean[];
  /**
   * For each target (same order), the extent of its note's marks in anchor px (`marksExtent`), or undefined. It
   * says how far the marks reach past the anchor, which a quote stored beside the anchor needs: without it the
   * note's placed box is the anchor's box alone.
   */
  reach?: readonly (NoteBox | undefined)[];
}

/** What `resolveTarget` found. */
export type ResolvedTarget =
  | { status: "exact"; element: Element; range?: Range }
  | { status: "text"; element: Element; range: Range }
  | { status: "moved"; element: Element; range?: Range }
  | { status: "lost" };

// ── Limits from the design ──────────────────────────────────────────────

/** An element must hold this share of the note's box to be its anchor. */
export const ANCHOR_COVERAGE = 0.8;
export const MAX_SELECTOR_STEPS = 5;
export const QUOTE_CONTEXT_CHARS = 32;
const MAX_QUOTE_CHARS = 300;
const MAX_TEST_ATTRIBUTES = 5;
const MAX_ATTRIBUTE_VALUE = 100;
const MAX_CLASSES = 8;
const MAX_NEARBY_TEXT = 80;
const MAX_NAME = 100;
const MAX_TEXT_PROBE_CHARS = 4000;
/** How much of an element's text the fingerprint reads (see `FINGERPRINT_CHARS`). */
const FINGERPRINT_READ = 64;
/** A little more than the longest name or nearby text, so those read a bounded start too. */
const FACT_READ = 200;
/** A quote shorter than this many non-space characters is not worth making: it would match all over the page. */
const MIN_QUOTE_CHARS = 3;
/** Among equally good occurrences of a quote, read the boxes of at most this many. */
const MAX_TIED_OCCURRENCES = 50;
/** A positional selector's quote context must match this many characters on each side. */
const CONTEXT_MATCH_CHARS = 6;

/** Test attributes, in the order a selector prefers them. */
export const TEST_ATTRIBUTES = ["data-testid", "data-test", "data-qa", "data-cy", "data-component"] as const;

/** `data-*` attributes that are state or framework plumbing, never a stable hook. */
const UNSTABLE_DATA =
  /^data-(state|open|opened|active|selected|checked|expanded|collapsed|disabled|focus|focused|hover|hovered|loading|loaded|highlighted|orientation|side|align|motion|status|v-|react|radix|headlessui|emotion|styled|nextjs|n-|sentry|rr-|astro|svelte|hk|ssr|hydrat|index|key|row-index|position)/i;

/** `data-*` names that say they carry a value or some text: what a person typed may be in there. */
const VALUE_LIKE_DATA = /value|(^data-|-)(text|content|initial|default|original)(-|$)/i;

// ── Ignore handling ─────────────────────────────────────────────────────

interface Ignorer {
  /** For the text flow: reject this element's subtree. */
  self?: IgnorePredicate;
  /** Is this element, or one of its ancestors, ignored? */
  within(element: Element): boolean;
}

function makeIgnorer(ignore: IgnoreOption | undefined): Ignorer {
  if (!ignore) return { within: () => false };
  if (typeof ignore === "function") {
    return {
      self: ignore,
      within(element) {
        for (let node: Element | null = element; node; node = node.parentElement) if (ignore(node)) return true;
        return false;
      },
    };
  }
  return { self: (element) => element === ignore, within: (element) => ignore.contains(element) };
}

function pageDocument(options: { document?: Document }): Document {
  const doc = options.document ?? (typeof document !== "undefined" ? document : undefined);
  if (!doc) throw new Error("doodl-notes anchoring needs a DOM: pass `document` or run in a browser.");
  return doc;
}

const pageRoot = (doc: Document): Element => doc.body ?? doc.documentElement;

function scrollOf(doc: Document): { x: number; y: number } {
  const win = doc.defaultView;
  return { x: win?.scrollX ?? 0, y: win?.scrollY ?? 0 };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** An element's rectangle in document px. */
function documentBox(element: Element): NoteBox {
  const rect = element.getBoundingClientRect();
  const scroll = scrollOf(element.ownerDocument);
  return {
    x: round2(rect.left + scroll.x),
    y: round2(rect.top + scroll.y),
    width: round2(rect.width),
    height: round2(rect.height),
  };
}

// ── The anchor element ──────────────────────────────────────────────────

const NON_VISUAL = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "LINK", "META", "BASE", "HEAD", "TITLE"]);

function overlap(a0: number, a1: number, b0: number, b1: number): number {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
}

interface Candidate {
  element: Element;
  area: number;
  order: number;
}

/** Does `element` hold at least 80 % of the note's box? Returns its area when it does. */
function coverageArea(element: Element, noteBox: NoteBox, scroll: { x: number; y: number }): number | undefined {
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return undefined;
  const left = rect.left + scroll.x;
  const top = rect.top + scroll.y;
  const noteArea = noteBox.width * noteBox.height;
  let covered: boolean;
  if (noteArea > 0) {
    const shared =
      overlap(left, left + rect.width, noteBox.x, noteBox.x + noteBox.width) *
      overlap(top, top + rect.height, noteBox.y, noteBox.y + noteBox.height);
    covered = shared / noteArea >= ANCHOR_COVERAGE;
  } else {
    // A point or a line: the element must contain it.
    covered =
      noteBox.x >= left && noteBox.x <= left + rect.width && noteBox.y >= top && noteBox.y <= top + rect.height;
  }
  return covered ? rect.width * rect.height : undefined;
}

/**
 * The elements under a few points of the note's box, with their ancestors
 * (`elementsFromPoint` lists the whole stack). An element that holds 80 % of
 * a box holds its centre, so these are where the anchor is, unless the box is
 * off screen. Undefined when the centre is outside the viewport.
 */
function elementsUnderBox(doc: Document, noteBox: NoteBox, scroll: { x: number; y: number }): Element[] | undefined {
  const view = doc.defaultView;
  if (!view || typeof doc.elementsFromPoint !== "function") return undefined;
  const cx = noteBox.x + noteBox.width / 2 - scroll.x;
  const cy = noteBox.y + noteBox.height / 2 - scroll.y;
  if (cx < 0 || cy < 0 || cx >= view.innerWidth || cy >= view.innerHeight) return undefined;

  const points: [number, number][] = [[cx, cy]];
  for (const fx of [0.25, 0.75]) {
    for (const fy of [0.25, 0.75]) {
      const x = noteBox.x + noteBox.width * fx - scroll.x;
      const y = noteBox.y + noteBox.height * fy - scroll.y;
      if (x >= 0 && y >= 0 && x < view.innerWidth && y < view.innerHeight) points.push([x, y]);
    }
  }
  const seen = new Set<Element>();
  for (const [x, y] of points) for (const element of doc.elementsFromPoint(x, y)) seen.add(element);
  return Array.from(seen);
}

/**
 * The anchor element for a note: the smallest element whose box holds at least
 * 80 % of the note's box (document px). The overlay host is skipped; `body`
 * and `html` are a last resort. Elements with no box and hidden ones are not
 * candidates. When two boxes tie, the deeper element wins.
 *
 * It first looks at the elements under the note's box (a few `elementsFromPoint`
 * calls); only when that finds nothing, or the box is off screen, does it read
 * the box of every element on the page. The shortcut can miss an element that
 * is not hit-testable (`pointer-events: none`), in which case the next larger
 * element is chosen.
 */
export function findAnchorElement(noteBox: NoteBox, options: AnchorOptions = {}): Element {
  const doc = pageDocument(options);
  const root = pageRoot(doc);
  const ignorer = makeIgnorer(options.ignore);
  const scroll = scrollOf(doc);
  const view = doc.defaultView;

  const enclosed = options.shapes && enclosedElement(options.shapes, doc, ignorer.within);
  if (enclosed) return enclosed;

  const pick = (elements: ArrayLike<Element>): Element | undefined => {
    const candidates: Candidate[] = [];
    for (let i = 0; i < elements.length; i++) {
      const element = elements[i] as Element;
      if (element === root || element === doc.documentElement) continue;
      if (NON_VISUAL.has(element.tagName.toUpperCase())) continue;
      const area = coverageArea(element, noteBox, scroll);
      if (area !== undefined) candidates.push({ element, area, order: i });
    }
    // Smallest first; on a tie the later one in document order (the descendant).
    candidates.sort((a, b) => a.area - b.area || b.order - a.order);
    for (const { element } of candidates) {
      if (ignorer.within(element)) continue;
      if (view && view.getComputedStyle(element).visibility === "hidden") continue;
      return element;
    }
    return undefined;
  };

  const near = elementsUnderBox(doc, noteBox, scroll);
  if (near) {
    // `elementsFromPoint` is top-most first; document order is what breaks ties.
    const ordered = near
      .filter((el) => root.contains(el))
      .sort((a, b) => (a === b ? 0 : a.compareDocumentPosition(b) & 4 ? -1 : 1));
    const found = pick(ordered);
    if (found) return found;
  }
  return pick(root.getElementsByTagName("*")) ?? root;
}

/** The children of an element that are blocks of the page with a size: not words in a line, not what is hidden, nor what is positioned over the rest. */
function blocksIn(parent: Element, ignorer: Ignorer): { element: Element; rect: DOMRect }[] {
  const view = parent.ownerDocument.defaultView as Window;
  return [...parent.children].flatMap((element) => {
    if (NON_VISUAL.has(element.tagName.toUpperCase()) || ignorer.within(element)) return [];
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return [];
    const { display, visibility, position } = view.getComputedStyle(element);
    return /^(inline|contents)/.test(display) || visibility === "hidden" || position === "absolute" || position === "fixed" ? [] : [{ element, rect }];
  });
}

/**
 * A drawing over several blocks: the block under its top left corner and the one under its bottom right corner, or undefined
 * when it is not over two different ones. `container` is its anchor by the 80 % rule: none of the blocks in it holds the
 * drawing by itself. From there each corner goes as deep as there is a block under it, so that a section that opens higher
 * up in the same block moves it too.
 */
export function spanEnds(noteBox: NoteBox, container: Element, options: AnchorOptions = {}): [Element, Element] | undefined {
  const ignorer = makeIgnorer(options.ignore);
  const scroll = scrollOf(pageDocument(options));
  const [left, top] = [noteBox.x - scroll.x, noteBox.y - scroll.y];
  const [right, bottom] = [left + noteBox.width, top + noteBox.height];
  const under = blocksIn(container, ignorer).filter(({ rect }) => overlap(rect.left, rect.right, left, right) > 0 && overlap(rect.top, rect.bottom, top, bottom) > 0);
  if (under.length < 2) return undefined;
  /** How far a point is from a rectangle. */
  const away = (rect: DOMRect, x: number, y: number): number =>
    Math.hypot(Math.max(rect.left - x, 0, x - rect.right), Math.max(rect.top - y, 0, y - rect.bottom));
  const at = (x: number, y: number): Element => {
    let { element } = under.reduce((best, each) => (away(each.rect, x, y) < away(best.rect, x, y) ? each : best));
    for (let next: Element | undefined = element; next; ) {
      element = next;
      next = blocksIn(element, ignorer).find(({ rect }) => away(rect, x, y) === 0)?.element;
    }
    return element;
  };
  const [start, end] = [at(left, top), at(right, bottom)];
  return start.contains(end) || end.contains(start) ? undefined : [start, end];
}

// ── CSS selector ────────────────────────────────────────────────────────

type Mode = "plain" | "nth" | "both";

interface SelectorContext {
  doc: Document;
  ignorer: Ignorer;
  counts: Map<string, number>;
  strong: Map<Element, string[]>;
}

function matchesOf(ctx: SelectorContext, selector: string): Element[] {
  const found: Element[] = [];
  try {
    const list = ctx.doc.querySelectorAll(selector);
    for (let i = 0; i < list.length; i++) {
      const element = list[i] as Element;
      if (!ctx.ignorer.within(element)) found.push(element);
    }
  } catch {
    // An invalid selector matches nothing.
  }
  return found;
}

function countOf(ctx: SelectorContext, selector: string): number {
  let count = ctx.counts.get(selector);
  if (count === undefined) {
    count = matchesOf(ctx, selector).length;
    ctx.counts.set(selector, count);
  }
  return count;
}

function explicitRole(element: Element): string | undefined {
  const role = element.getAttribute("role")?.trim().split(/\s+/)[0];
  return role ? role.toLowerCase() : undefined;
}

/**
 * Tokens that name one element by something authored and stable, in the
 * design's order: a non-generated id, a test attribute, another `data-*`
 * hook, then an explicit role plus accessible name (as `aria-label`).
 *
 * Form controls and editable regions are held to less, because their
 * attributes may carry what a person typed (`data-value="jane@…"`): a control
 * uses only an id, a test attribute or `aria-label`; an editable region only
 * an id or a test attribute. A `data-*` name that says value or text is never
 * used, anywhere.
 */
function strongTokens(ctx: SelectorContext, element: Element): string[] {
  const cached = ctx.strong.get(element);
  if (cached) return cached;
  const tokens: string[] = [];
  const tag = element.localName;
  const editable = isEditableRegion(element);
  const control = isFormControl(element);

  const id = element.getAttribute("id");
  if (id && !looksGenerated(id)) tokens.push(`#${cssEscape(id)}`);

  for (const name of TEST_ATTRIBUTES) {
    const value = element.getAttribute(name);
    if (value && value.length <= MAX_ATTRIBUTE_VALUE && !looksGenerated(value.replace(/[^A-Za-z0-9:_-]/g, "-"))) {
      tokens.push(`[${name}=${quoteAttributeValue(value)}]`);
    }
  }

  if (!editable && !control) {
    for (let i = 0; i < element.attributes.length; i++) {
      const attr = element.attributes[i] as Attr;
      const name = attr.name.toLowerCase();
      if (!name.startsWith("data-")) continue;
      if ((TEST_ATTRIBUTES as readonly string[]).includes(name)) continue;
      if (UNSTABLE_DATA.test(name) || VALUE_LIKE_DATA.test(name)) continue;
      const value = attr.value;
      if (!value || value.length > 60 || /[\n\r]/.test(value) || looksGenerated(value)) continue;
      tokens.push(`[${name}=${quoteAttributeValue(value)}]`);
    }
  }

  if (!editable) {
    const label = element.getAttribute("aria-label")?.trim();
    if (label && label.length <= 60) {
      const role = explicitRole(element);
      tokens.push(`${tag}${role ? `[role=${quoteAttributeValue(role)}]` : ""}[aria-label=${quoteAttributeValue(label)}]`);
    }
  }

  ctx.strong.set(element, tokens);
  return tokens;
}

function stableClasses(element: Element): string[] {
  const out: string[] = [];
  const list = element.classList;
  for (let i = 0; i < list.length; i++) {
    const name = list[i] as string;
    if (isStableClass(name)) out.push(name);
  }
  return out;
}

function classSuffix(element: Element): string {
  return stableClasses(element)
    .slice(0, 2)
    .map((name) => `.${cssEscape(name)}`)
    .join("");
}

function sameTagSiblings(element: Element): { count: number; index: number } {
  const parent = element.parentElement;
  if (!parent) return { count: 1, index: 1 };
  let count = 0;
  let index = 0;
  for (let child = parent.firstElementChild; child; child = child.nextElementSibling) {
    if (child.localName === element.localName && child.namespaceURI === element.namespaceURI) {
      count++;
      if (child === element) index = count;
    }
  }
  return { count, index };
}

function stepToken(ctx: SelectorContext, element: Element, mode: Mode): string {
  const tag = element.localName;
  if (tag === "body" || tag === "html") return tag;
  const strong = strongTokens(ctx, element);
  const unique = strong.find((token) => countOf(ctx, token) === 1);
  if (unique) return unique;
  let token = strong[0] ?? `${tag}${mode === "nth" ? "" : classSuffix(element)}`;
  if (mode !== "plain") {
    const siblings = sameTagSiblings(element);
    if (siblings.count > 1) token += `:nth-of-type(${siblings.index})`;
  }
  return token;
}

function isSelectorFor(ctx: SelectorContext, selector: string, element: Element): boolean {
  const found = matchesOf(ctx, selector);
  return found.length === 1 && found[0] === element;
}

// Classes alone first, then classes with a position (`div.plan:nth-of-type(3)`
// reads better than `div:nth-of-type(3)`), then a bare position.
const MODES: Mode[] = ["plain", "both", "nth"];

/**
 * The CSS selector for an element, or undefined when none is unique within
 * five steps. Tried from the shortest up, so the result is the shortest
 * unique one, in the design's order of preference:
 * 1. a non-generated id, 2. a test attribute, 3. another `data-*` hook,
 * 4. role plus `aria-label`, 5. a short path of tags (with stable classes,
 * then `:nth-of-type`). A path may start at `body` (`body > div:nth-of-type(3)`),
 * or at the nearest ancestor that has a unique hook of its own and reach down
 * from it with a descendant combinator. Generated ids and class names are
 * never used.
 */
export function cssSelectorFor(element: Element, options: ResolveOptions = {}): string | undefined {
  const ctx: SelectorContext = {
    doc: element.ownerDocument,
    ignorer: makeIgnorer(options.ignore),
    counts: new Map(),
    strong: new Map(),
  };
  const tag = element.localName;
  if (tag === "html" || tag === "body") return tag;

  // One step: any single hook, then tag with classes.
  for (const token of strongTokens(ctx, element)) if (isSelectorFor(ctx, token, element)) return token;

  // Ancestors up to and including `body`, so a path can start at the root.
  const ancestors: Element[] = [];
  for (let up = element.parentElement; up; up = up.parentElement) {
    if (up.localName === "html") break;
    ancestors.push(up);
  }

  const chain = (length: number, mode: Mode): string => {
    const steps: string[] = [];
    for (let level = 0; level < length; level++) {
      const node = level === 0 ? element : (ancestors[level - 1] as Element);
      steps.unshift(stepToken(ctx, node, mode));
    }
    return steps.join(" > ");
  };

  for (let length = 1; length <= MAX_SELECTOR_STEPS; length++) {
    if (length - 1 > ancestors.length) break;
    for (const mode of MODES) {
      const selector = chain(length, mode);
      if (isSelectorFor(ctx, selector, element)) return selector;
    }
    // A hook further up, then a descendant combinator to a chain of length - 1.
    const below = length - 1;
    if (below >= 1 && below <= ancestors.length) {
      for (let level = below; level < ancestors.length; level++) {
        const hook = ancestors[level] as Element;
        const hookToken = strongTokens(ctx, hook).find((token) => countOf(ctx, token) === 1);
        if (!hookToken) continue;
        for (const mode of MODES) {
          const selector = `${hookToken} ${chain(below, mode)}`;
          if (isSelectorFor(ctx, selector, element)) return selector;
        }
        break; // only the nearest hook
      }
    }
  }
  return undefined;
}

// ── Facts for the brief ─────────────────────────────────────────────────

const IMPLICIT_INPUT_ROLE: Record<string, string | undefined> = {
  button: "button",
  submit: "button",
  reset: "button",
  image: "button",
  checkbox: "checkbox",
  radio: "radio",
  range: "slider",
  number: "spinbutton",
  search: "searchbox",
  hidden: undefined,
  file: undefined,
};

function roleOf(element: Element): string | undefined {
  const explicit = explicitRole(element);
  if (explicit) return explicit;
  const tag = element.localName;
  if (/^h[1-6]$/.test(tag)) return "heading";
  switch (tag) {
    case "a":
    case "area":
      return element.hasAttribute("href") ? "link" : undefined;
    case "button":
      return "button";
    case "img":
      return "img";
    case "nav":
      return "navigation";
    case "main":
      return "main";
    case "header":
      return "banner";
    case "footer":
      return "contentinfo";
    case "aside":
      return "complementary";
    case "form":
      return "form";
    case "ul":
    case "ol":
      return "list";
    case "li":
      return "listitem";
    case "table":
      return "table";
    case "article":
      return "article";
    case "section":
      return element.hasAttribute("aria-label") || element.hasAttribute("aria-labelledby") ? "region" : undefined;
    case "dialog":
      return "dialog";
    case "select":
      return "combobox";
    case "textarea":
      return "textbox";
    case "input": {
      const type = (element.getAttribute("type") ?? "text").toLowerCase();
      return type in IMPLICIT_INPUT_ROLE ? IMPLICIT_INPUT_ROLE[type] : "textbox";
    }
    default:
      return undefined;
  }
}

const NAME_FROM_CONTENT_TAGS = new Set(["a", "button", "summary", "label", "legend", "caption", "figcaption", "th"]);
const NAME_FROM_CONTENT_ROLES = new Set([
  "button",
  "link",
  "heading",
  "tab",
  "menuitem",
  "option",
  "treeitem",
  "switch",
  "checkbox",
  "radio",
  "cell",
  "gridcell",
  "columnheader",
  "rowheader",
  "tooltip",
]);

function oneName(text: string): string | undefined {
  const name = normalizeTrim(text).slice(0, MAX_NAME).trim();
  return name || undefined;
}

/**
 * The accessible name, by the short form of the usual rules: `aria-labelledby`,
 * `aria-label`, an image's `alt`, a form control's label (its text, never its
 * value), the element's own text where its role takes its name from content,
 * then `title` (not for a form control, where it can echo what was typed).
 * Nothing inside an editable region has a name here.
 */
function accessibleName(element: Element, ignorer: Ignorer): string | undefined {
  if (isEditableRegion(element)) return undefined;
  const doc = element.ownerDocument;
  const tag = element.localName;
  const control = isFormControl(element);

  const labelledby = element.getAttribute("aria-labelledby");
  if (labelledby) {
    const parts: string[] = [];
    for (const id of labelledby.split(/\s+/).filter(Boolean)) {
      const target = doc.getElementById(id);
      // An empty flow for a target in an editable region: its text is not read.
      if (target) parts.push(elementText(target, ignorer.self, FACT_READ));
    }
    const name = oneName(parts.join(" "));
    if (name) return name;
  }

  const label = element.getAttribute("aria-label");
  if (label) {
    const name = oneName(label);
    if (name) return name;
  }

  if (tag === "img" || tag === "area") {
    const alt = oneName(element.getAttribute("alt") ?? "");
    if (alt) return alt;
  }

  if (tag === "input" || tag === "textarea" || tag === "select") {
    const id = element.getAttribute("id");
    const labels: Element[] = [];
    if (id) {
      const list = doc.querySelectorAll(`label[for=${quoteAttributeValue(id)}]`);
      for (let i = 0; i < list.length; i++) labels.push(list[i] as Element);
    }
    const wrapping = element.closest("label");
    if (wrapping) labels.push(wrapping);
    const name = oneName(labels.map((l) => elementText(l, ignorer.self, FACT_READ)).join(" "));
    if (name) return name;
    const placeholder = oneName(element.getAttribute("placeholder") ?? "");
    if (placeholder) return placeholder;
  } else {
    const role = explicitRole(element) ?? roleOf(element);
    if (NAME_FROM_CONTENT_TAGS.has(tag) || (role && NAME_FROM_CONTENT_ROLES.has(role))) {
      const name = oneName(elementText(element, ignorer.self, FACT_READ));
      if (name) return name;
    }
  }

  return control ? undefined : oneName(element.getAttribute("title") ?? "");
}

function readablePath(element: Element): string {
  const steps: string[] = [];
  for (let node: Element | null = element; node && steps.length < MAX_SELECTOR_STEPS; node = node.parentElement) {
    const tag = node.localName;
    if (tag === "html" || (tag === "body" && node !== element)) break;
    const id = node.getAttribute("id");
    if (id && !looksGenerated(id)) {
      steps.unshift(`${tag}#${cssEscape(id)}`);
      break;
    }
    let step = tag + classSuffix(node);
    const siblings = sameTagSiblings(node);
    if (siblings.count > 1) step += `:nth-of-type(${siblings.index})`;
    steps.unshift(step);
  }
  return steps.join(" > ");
}

function nearbyTextOf(
  element: Element,
  name: string | undefined,
  flow: TextFlow,
  span: { first: number; last: number } | null,
  ignorer: Ignorer,
): string | undefined {
  const own = elementText(element, ignorer.self, FACT_READ);
  if (own && own !== name) return own.slice(0, MAX_NEARBY_TEXT).trim();
  if (!span) return undefined;
  const start = (flow.segments[span.first] as { start: number }).start;
  const end = (flow.segments[span.last] as { end: number }).end;
  const before = flow.text.slice(Math.max(0, start - MAX_NEARBY_TEXT), start).trim();
  if (before) return before;
  const after = flow.text.slice(end, end + MAX_NEARBY_TEXT).trim();
  return after || undefined;
}

function elementFacts(
  element: Element,
  flow: TextFlow,
  span: { first: number; last: number } | null,
  ignorer: Ignorer,
): NoteElementFacts {
  const facts: NoteElementFacts = { tag: element.localName };
  const role = roleOf(element);
  if (role) facts.role = role;
  const name = accessibleName(element, ignorer);
  if (name) facts.name = name;
  const path = readablePath(element);
  if (path) facts.path = path;

  const attributes: Record<string, string> = {};
  for (const attr of TEST_ATTRIBUTES) {
    if (Object.keys(attributes).length >= MAX_TEST_ATTRIBUTES) break;
    const value = element.getAttribute(attr);
    if (value) attributes[attr] = value.slice(0, MAX_ATTRIBUTE_VALUE);
  }
  if (Object.keys(attributes).length > 0) facts.attributes = attributes;

  const classes: string[] = [];
  const list = element.classList;
  for (let i = 0; i < list.length && classes.length < MAX_CLASSES; i++) {
    const cls = list[i] as string;
    if (!looksGenerated(cls)) classes.push(cls);
  }
  if (classes.length > 0) facts.classes = classes;

  const nearby = nearbyTextOf(element, name, flow, span, ignorer);
  if (nearby) facts.nearbyText = nearby;
  return facts;
}

// ── Text quote ──────────────────────────────────────────────────────────

/**
 * The text that lies under the note's box, as a range of the page flow: from
 * the first character (inside the anchor) whose centre is in the box to the last.
 */
function textUnderBox(
  doc: Document,
  flow: TextFlow,
  span: { first: number; last: number },
  noteBox: NoteBox,
): { from: number; to: number } | undefined {
  const scroll = scrollOf(doc);
  const range = doc.createRange();
  const inside = (rect: DOMRect) =>
    rect.left + scroll.x + rect.width / 2 >= noteBox.x &&
    rect.left + scroll.x + rect.width / 2 <= noteBox.x + noteBox.width &&
    rect.top + scroll.y + rect.height / 2 >= noteBox.y &&
    rect.top + scroll.y + rect.height / 2 <= noteBox.y + noteBox.height;
  const near = (rect: DOMRect) =>
    overlap(rect.left + scroll.x, rect.right + scroll.x, noteBox.x, noteBox.x + noteBox.width) > 0 &&
    overlap(rect.top + scroll.y, rect.bottom + scroll.y, noteBox.y, noteBox.y + noteBox.height) > 0;

  let from = -1;
  let to = -1;
  let budget = MAX_TEXT_PROBE_CHARS;
  for (let s = span.first; s <= span.last; s++) {
    const segment = flow.segments[s];
    if (!segment) continue;
    range.selectNodeContents(segment.node);
    if (!near(range.getBoundingClientRect())) continue;
    for (let at = segment.start; at < segment.end && budget > 0; at++) {
      if (flow.text.charAt(at) === " ") continue;
      budget--;
      const offset = segment.offsets[at - segment.start] as number;
      range.setStart(segment.node, offset);
      range.setEnd(segment.node, offset + 1);
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (inside(rect)) {
        if (from === -1) from = at;
        to = at;
      }
    }
    if (budget <= 0) break;
  }
  return from === -1 ? undefined : { from, to };
}

function buildQuote(
  doc: Document,
  flow: TextFlow,
  span: { first: number; last: number } | null,
  noteBox: NoteBox,
  words: string | undefined,
): TextQuoteSelector | undefined {
  let exact: string;
  let at: number | undefined;

  if (words !== undefined) {
    exact = normalizeTrim(words).slice(0, MAX_QUOTE_CHARS).trim();
    if (!exact) return undefined;
    const all = findAll(flow.text, exact);
    const inAnchor = span
      ? all.find((i) => {
          const index = segmentIndexAt(flow, i);
          return index >= span.first && index <= span.last;
        })
      : undefined;
    at = inAnchor ?? (all.length === 1 ? all[0] : undefined);
  } else {
    if (!span) return undefined;
    const covered = textUnderBox(doc, flow, span, noteBox);
    if (!covered) return undefined;
    exact = flow.text.slice(covered.from, covered.to + 1).slice(0, MAX_QUOTE_CHARS).trim();
    at = covered.from;
  }
  return at === undefined ? undefined : quoteAt(flow, exact, at);
}

/** The quote of `exact`, which starts at flow index `at`, with its prefix and suffix. */
function quoteAt(flow: TextFlow, exact: string, at: number): TextQuoteSelector | undefined {
  // Too short to find one place on a page: leave the quote out (the selector and fingerprint remain).
  if (exact.replace(/\s/g, "").length < MIN_QUOTE_CHARS) return undefined;
  const quote: TextQuoteSelector = { type: "TextQuoteSelector", exact };
  const prefix = flow.text.slice(Math.max(0, at - QUOTE_CONTEXT_CHARS), at).trimStart();
  const suffix = flow.text.slice(at + exact.length, at + exact.length + QUOTE_CONTEXT_CHARS).trimEnd();
  if (prefix) quote.prefix = prefix;
  if (suffix) quote.suffix = suffix;
  return quote;
}

/**
 * The quote of the text a range holds, from its first to its last character that is not a space, read from the
 * page's flow, where text of a field or an editable region is not, so it can never be in a quote. `span` is the
 * flow's segments under the range's nearest element. A highlight's quote can be 2000 characters long (a pen mark's
 * words stop at `MAX_QUOTE_CHARS`).
 */
function rangeQuote(flow: TextFlow, range: Range, span: { first: number; last: number } | null): TextQuoteSelector | undefined {
  let from = -1;
  let to = 0;
  for (let i = span?.first ?? 0; i <= (span?.last ?? -1); i++) {
    const { node, start, offsets } = flow.segments[i] as FlowSegment;
    if (!range.intersectsNode(node)) continue;
    const a = node === range.startContainer ? range.startOffset : 0;
    const b = node === range.endContainer ? range.endOffset : node.length;
    offsets.forEach((offset, k) => {
      if (offset >= a && offset < b && flow.text[start + k] !== " ") {
        if (from < 0) from = start + k;
        to = start + k + 1;
      }
    });
  }
  return from < 0 ? undefined : quoteAt(flow, flow.text.slice(from, Math.min(to, from + 2000)), from);
}

// ── createTarget ────────────────────────────────────────────────────────

/**
 * Make the `target` of a note from the note's bounding box in document px (not read for a highlight, see
 * `AnchorOptions.range`: its anchor and its quote come from the range).
 * Needs a laid-out page. See the module comment for what it never reads.
 */
export function createTarget(noteBoxDocPx: NoteBox, options: AnchorOptions = {}): WriterNote["target"] {
  const doc = pageDocument(options);
  const ignorer = makeIgnorer(options.ignore);
  const anchor = options.element ?? (options.range ? nearestElement(options.range) : findAnchorElement(noteBoxDocPx, options));

  const selectors: KnownSelector[] = [];
  const css = cssSelectorFor(anchor, options);
  if (css) selectors.push({ type: "CssSelector", value: css });

  const pageFlow = buildFlow(pageRoot(doc), ignorer.self);
  const span = segmentSpan(pageFlow, anchor);
  const quote = options.range
    ? rangeQuote(pageFlow, options.range, span)
    : buildQuote(doc, pageFlow, span, noteBoxDocPx, options.words);
  if (quote) selectors.push(quote);

  return {
    selectors,
    fingerprint: fingerprintOf(elementText(anchor, ignorer.self, FINGERPRINT_READ)),
    box: documentBox(anchor),
    element: elementFacts(anchor, pageFlow, span, ignorer),
  };
}

// ── resolveTarget(s) ────────────────────────────────────────────────────

/** What one pass over a set of notes shares: the document, and the page's text, built once and on demand. */
interface ResolveContext {
  doc: Document;
  ignorer: Ignorer;
  flow(): TextFlow;
}

function makeResolveContext(options: ResolveOptions): ResolveContext {
  const doc = pageDocument(options);
  const ignorer = makeIgnorer(options.ignore);
  let flow: TextFlow | undefined;
  return {
    doc,
    ignorer,
    flow: () => (flow ??= buildFlow(pageRoot(doc), ignorer.self)),
  };
}

/** The element a range sits in: its common ancestor, or that node's parent. */
export function nearestElement(range: Range): Element {
  let node: Node | null = range.commonAncestorContainer;
  while (node && node.nodeType !== 1) node = node.parentNode;
  return (node as Element | null) ?? range.startContainer.ownerDocument!.documentElement;
}

function commonSuffixLength(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a.charAt(a.length - 1 - n) === b.charAt(b.length - 1 - n)) n++;
  return n;
}

function commonPrefixLength(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a.charAt(n) === b.charAt(n)) n++;
  return n;
}

/** How well the text around flow index `at` matches the quote's prefix and suffix, as the two sides' match lengths. */
function contextMatch(flow: TextFlow, at: number, exactLength: number, prefix: string, suffix: string) {
  return {
    before: commonSuffixLength(flow.text.slice(Math.max(0, at - prefix.length), at), prefix),
    after: commonPrefixLength(flow.text.slice(at + exactLength, at + exactLength + suffix.length), suffix),
  };
}

/** Distance between the centres of a range's box and the recorded anchor box, in document px. */
function distanceToBox(doc: Document, range: Range, box: NoteBox): number {
  const rect = range.getBoundingClientRect();
  const scroll = scrollOf(doc);
  const dx = rect.left + scroll.x + rect.width / 2 - (box.x + box.width / 2);
  const dy = rect.top + scroll.y + rect.height / 2 - (box.y + box.height / 2);
  return Math.hypot(dx, dy);
}

/**
 * Find a quote in the page. One occurrence is taken as it is (the text around
 * it may have changed). With several, the prefix and suffix score them; among
 * the best scores, the occurrence nearest the recorded box wins. Null only when
 * the quote occurs nowhere.
 */
function findQuote(ctx: ResolveContext, quote: TextQuoteSelector, box: NoteBox): Range | null {
  const exact = normalizeTrim(quote.exact);
  if (!exact) return null;
  const flow = ctx.flow();
  const found = findAll(flow.text, exact);
  if (found.length === 0) return null;

  let best = found;
  if (found.length > 1) {
    const prefix = normalizeText(quote.prefix ?? "");
    const suffix = normalizeText(quote.suffix ?? "");
    const scored = found.map((at) => {
      const m = contextMatch(flow, at, exact.length, prefix, suffix);
      return { at, score: m.before + m.after };
    });
    let top = -1;
    for (const s of scored) if (s.score > top) top = s.score;
    best = scored.filter((s) => s.score === top).map((s) => s.at);
  }
  if (best.length > MAX_TIED_OCCURRENCES) {
    // Reading a box for every tied occurrence is costly: keep the ones nearest, in
    // document order, to where the recorded box sits on the page.
    const pageHeight = Math.max(1, ctx.doc.documentElement.scrollHeight);
    const share = Math.min(1, Math.max(0, (box.y + box.height / 2) / pageHeight));
    const estimate = share * flow.text.length;
    best = best
      .slice()
      .sort((a, b) => Math.abs(a - estimate) - Math.abs(b - estimate))
      .slice(0, MAX_TIED_OCCURRENCES);
  }

  let chosen: Range | null = null;
  let chosenDistance = Infinity;
  for (const at of best) {
    const range = rangeFromFlow(ctx.doc, flow, at, at + exact.length);
    if (!range) continue;
    const distance = best.length > 1 ? distanceToBox(ctx.doc, range, box) : 0;
    if (distance < chosenDistance) {
      chosen = range;
      chosenDistance = distance;
    }
  }
  return chosen;
}

/** The one element of the page that a selector matches (none of the overlay's), or null: also for one that is no selector. */
export const elementOf = (doc: Document, selector: string, ignore: IgnoreOption): Element | null => uniqueMatch(doc, selector, makeIgnorer(ignore));

function uniqueMatch(doc: Document, selector: string, ignorer: Ignorer): Element | null {
  let list: NodeListOf<Element>;
  try {
    list = doc.querySelectorAll(selector);
  } catch {
    return null;
  }
  let found: Element | null = null;
  for (let i = 0; i < list.length; i++) {
    const element = list[i] as Element;
    if (ignorer.within(element)) continue;
    if (found) return null; // more than one
    found = element;
  }
  return found;
}

/**
 * Does the matched element still say what the note quoted? The fingerprint reads
 * only the first 64 characters of an element, and a position-based selector
 * (`:nth-of-type`) can land on a different element with the same text after
 * something is inserted above it. The quote can tell, so for every selector
 * (the council's ruling Q3.1) the quote, with its prefix and suffix, must be
 * inside the element, next to each other:
 * - `holds`: it is (or there is no quote to check);
 * - `differs`: the quote is inside the element, but the text around it is not what it was;
 * - `absent`: the quote is not inside the element (or the element has no text).
 * Only the element's own text and about a quote's context on each side is read,
 * never the page's flow.
 */
function quoteAgreement(ctx: ResolveContext, element: Element, quote: TextQuoteSelector | undefined): "holds" | "differs" | "absent" {
  const exact = quote && normalizeTrim(quote.exact);
  if (!quote || !exact) return "holds";
  const prefix = normalizeText(quote.prefix ?? "");
  const suffix = normalizeText(quote.suffix ?? "");
  const local = localFlow(element, ctx.ignorer.self, QUOTE_CONTEXT_CHARS + 8);
  if (!local) return "absent";
  const flow = local.flow;
  const inside = findAll(flow.text, exact).filter((at) => {
    const index = segmentIndexAt(flow, at);
    return index >= local.first && index <= local.last;
  });
  if (inside.length === 0) return "absent";
  const needBefore = Math.min(prefix.length, CONTEXT_MATCH_CHARS);
  const needAfter = Math.min(suffix.length, CONTEXT_MATCH_CHARS);
  const agrees = inside.some((at) => {
    const m = contextMatch(flow, at, exact.length, prefix, suffix);
    return m.before >= needBefore && m.after >= needAfter;
  });
  return agrees ? "holds" : "differs";
}

/**
 * The nearest element of a found range can be smaller than the element the
 * note was drawn on (the link, not its card). Among the ancestors with the
 * recorded tag and a width within the 0.5 to 2 clamp of the recorded box, take
 * the one whose width and height are closest to the recorded box (so a card
 * wins over a slightly narrower element inside it). The climb stops once an
 * ancestor is wider than twice the box. With none, keep the nearest element.
 */
function climbToAnchor(nearest: Element, target: NoteTarget): Element {
  const tag = target.element?.tag;
  const { width, height } = target.box;
  if (!tag || !(width > 0)) return nearest;
  let best: Element | undefined;
  let bestGap = Infinity;
  for (let node: Element | null = nearest; node && node.localName !== "html"; node = node.parentElement) {
    const rect = node.getBoundingClientRect();
    const ratio = rect.width / width;
    if (ratio > MAX_SCALE) break;
    if (node.localName !== tag || ratio < MIN_SCALE) continue;
    const gap = Math.abs(ratio - 1) + (height > 0 ? Math.abs(rect.height / height - 1) : 0);
    if (gap < bestGap) {
      best = node;
      bestGap = gap;
    }
  }
  return best ?? nearest;
}

/**
 * The design's step 3: the CSS selector matches exactly one element, its
 * fingerprint differs and the text quote was not found (or there is none). The
 * element is where the note was drawn but what it says has changed, so the note
 * stays on it, `moved`: the overlay marks it "page changed here" and the export
 * says so. The identical-content rulings of stage 2 stay as they are (a
 * positional selector whose quote context disagrees falls to `text`, never here).
 */
function resolveMoved(element: Element, _target: NoteTarget): ResolvedTarget {
  return { status: "moved", element };
}

/**
 * Is the quote, stored beside its anchor (not inside it), still beside it? Some occurrence must match the quote with
 * its whole prefix and suffix, and lie where the note is placed: its rect must meet the anchor's box grown by the
 * extent of the note's marks (`reach`, in anchor px, scaled like the marks). So an identical card elsewhere, with the
 * same price text, is not this note's quote. Rects are read only for occurrences whose context matches.
 */
function quoteIsBeside(
  ctx: ResolveContext,
  quote: TextQuoteSelector,
  anchor: Element,
  target: NoteTarget,
  reach: NoteBox | undefined,
): boolean {
  const exact = normalizeTrim(quote.exact);
  const prefix = normalizeText(quote.prefix ?? "");
  const suffix = normalizeText(quote.suffix ?? "");
  const flow = ctx.flow();
  const rect = anchor.getBoundingClientRect();
  const scroll = scrollOf(ctx.doc);
  const k = anchorScale(rect.width, target.box.width);
  const [ox, oy] = [rect.left + scroll.x, rect.top + scroll.y];
  const { x, y, width, height } = reach ?? { x: 0, y: 0, width: 0, height: 0 };
  const left = ox + Math.min(0, x * k);
  const top = oy + Math.min(0, y * k);
  const right = Math.max(rect.right + scroll.x, ox + (x + width) * k);
  const bottom = Math.max(rect.bottom + scroll.y, oy + (y + height) * k);
  return findAll(flow.text, exact)
    .filter((at) => {
      const m = contextMatch(flow, at, exact.length, prefix, suffix);
      return m.before === prefix.length && m.after === suffix.length;
    })
    .slice(0, MAX_TIED_OCCURRENCES)
    .some((at) => {
      const range = rangeFromFlow(ctx.doc, flow, at, at + exact.length);
      const r = range?.getBoundingClientRect();
      return (
        r !== undefined &&
        overlap(r.left + scroll.x, r.right + scroll.x, left, right) > 0 &&
        overlap(r.top + scroll.y, r.bottom + scroll.y, top, bottom) > 0
      );
    });
}

function resolveOne(target: NoteTarget, ctx: ResolveContext, reach?: NoteBox): ResolvedTarget {
  const { doc, ignorer } = ctx;
  // No selector this library knows (none, or only types from a later doodl): lost, without a page walk.
  if (statusFromSelectors(target) === "lost") return { status: "lost" };
  const known = knownSelectors(target);
  const quoteSelector = known.find((s): s is TextQuoteSelector => s.type === "TextQuoteSelector");

  let selected: Element | null = null;
  for (const selector of known) {
    if (selector.type !== "CssSelector") continue;
    selected = uniqueMatch(doc, selector.value, ignorer);
    if (selected) break;
  }
  if (selected && fingerprintOf(elementText(selected, ignorer.self, FINGERPRINT_READ)) === target.fingerprint) {
    // The element must also still say what the note quoted (see `quoteAgreement`). A quote that is not inside
    // the element at all (the marks reached past the anchor, so the quote lies in the text beside it) is
    // accepted only while it is still beside the anchor: an occurrence with its whole prefix and suffix, in the
    // note's placed box (`quoteIsBeside`). This deviates from the council's ruling Q3.1 (the quote inside the
    // matched element), as the hub accepted, because `createTarget` may store a quote that lies beside its anchor,
    // and the literal rule would turn such a note into `text` on an untouched page. An identical block elsewhere
    // does not count, so a positional selector that shifted onto the wrong card falls to `text`.
    const agrees = quoteAgreement(ctx, selected, quoteSelector);
    if (agrees === "holds" || (agrees === "absent" && quoteSelector && quoteIsBeside(ctx, quoteSelector, selected, target, reach))) {
      return { status: "exact", element: selected };
    }
  }

  for (const selector of known) {
    if (selector.type !== "TextQuoteSelector") continue;
    const range = findQuote(ctx, selector, target.box);
    if (range) return { status: "text", element: climbToAnchor(nearestElement(range), target), range };
  }

  return selected ? resolveMoved(selected, target) : { status: "lost" };
}

/**
 * Find the anchors of many notes again, in one pass: the page's text is built
 * once, on the first note that needs it, and shared. Call this on load and on
 * every reflow; one note at a time costs a whole-page walk per text match.
 *
 * Each note is resolved in the design's order:
 * 1. the CSS selector matches one element, the fingerprint agrees and the quote
 *    (with its prefix and suffix) is still in it: `exact`;
 * 2. the text quote is found: `text`, at the nearest element of the range, or
 *    the first ancestor of the recorded tag and size (an ambiguous quote takes
 *    the occurrence nearest the recorded box);
 * 3. the selector matches but the content differs: `moved`;
 * 4. otherwise `lost`.
 *
 * The results are in the order of `targets`.
 */
export function resolveTargets(targets: readonly NoteTarget[], options: ResolveOptions = {}): ResolvedTarget[] {
  const ctx = makeResolveContext(options);
  return targets.map((target, i) => {
    const found = resolveOne(target, ctx, options.reach?.[i]);
    if (!options.ranges?.[i] || found.status === "lost" || found.range) return found;
    // A highlight draws its quote's range: find it too when the element matched first. Of identical occurrences the
    // one nearest the matched element is taken (not the one nearest where the element was).
    const quote = target.selectors.find((s) => s.type === "TextQuoteSelector") as TextQuoteSelector | undefined;
    const range = quote && findQuote(ctx, quote, documentBox(found.element));
    return range ? { ...found, range } : found;
  });
}

/** One note: `resolveTargets` for a single target. */
export function resolveTarget(target: NoteTarget, options: ResolveOptions = {}): ResolvedTarget {
  return resolveTargets([target], options)[0] as ResolvedTarget;
}
