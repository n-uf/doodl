/**
 * Anchoring: tie a note to a page element and its text, and find them again.
 *
 * `createTarget` runs when a note is committed: it finds the anchor element
 * under the note's box and writes the selectors, the fingerprint and the facts
 * that go into the format. `resolveTarget` runs on load and on every reflow.
 *
 * This needs a real DOM (layout, `getBoundingClientRect`, ranges); the tests
 * run in Chromium. Only the pure helpers in `generated.ts` run in Node.
 *
 * Privacy: nothing here reads an input's `value`, a textarea's text, a
 * select's options or editable content. Those are skipped by the text flow
 * (see `text-flow.ts`) and never used for a name, a quote or a fingerprint.
 *
 * `moved` (the selector matches but the content there has changed) comes in
 * stage 4: see `resolveMoved`.
 */

import {
  cssEscape,
  fingerprintOf,
  isStableClass,
  looksGenerated,
  normalizeText,
  normalizeTrim,
  quoteAttributeValue,
} from "./generated";
import { knownSelectors, statusFromSelectors } from "./notes";
import type { KnownSelector, NoteBox, NoteElementFacts, NoteTarget, TextQuoteSelector, WriterNote } from "./notes";
import {
  buildFlow,
  elementText,
  findAll,
  rangeFromFlow,
  segmentAt,
  type IgnorePredicate,
  type TextFlow,
} from "./text-flow";

/** The overlay's own host: an element (and what is inside it) or a predicate. */
export type IgnoreOption = Element | ((element: Element) => boolean);

export interface AnchorOptions {
  /** The page's document. Defaults to the global `document`; pass an iframe's to anchor inside it. */
  document?: Document;
  /** The overlay host, which is never an anchor and whose text is never read. */
  ignore?: IgnoreOption;
  /**
   * The words under the marks, as the core's `extractShapeText` returns them.
   * When absent, `createTarget` reads the text that lies under the note's box.
   * (For the core call, the offset is the text layer's top-left in canvas
   * coordinates, not the other way round: see the stage 0 report, check 2.)
   */
  words?: string;
}

export type ResolveOptions = Pick<AnchorOptions, "document" | "ignore">;

/** What `resolveTarget` found. */
export type ResolvedTarget =
  | { status: "exact"; element: Element }
  | { status: "text"; element: Element; range: Range }
  | { status: "moved"; element: Element }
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

/** Test attributes, in the order a selector prefers them. */
export const TEST_ATTRIBUTES = ["data-testid", "data-test", "data-qa", "data-cy", "data-component"] as const;

/** `data-*` attributes that state or framework plumbing, never a stable hook. */
const UNSTABLE_DATA =
  /^data-(state|open|opened|active|selected|checked|expanded|collapsed|disabled|focus|focused|hover|hovered|loading|loaded|highlighted|orientation|side|align|motion|status|v-|react|radix|headlessui|emotion|styled|nextjs|n-|sentry|rr-|astro|svelte|hk|ssr|hydrat)/i;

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

/**
 * The anchor element for a note: the smallest element whose box holds at least
 * 80 % of the note's box (document px). The overlay host is skipped; `body`
 * and `html` are a last resort. Elements with no box and hidden ones are not
 * candidates. When two boxes tie, the deeper element wins.
 */
export function findAnchorElement(noteBox: NoteBox, options: AnchorOptions = {}): Element {
  const doc = pageDocument(options);
  const root = pageRoot(doc);
  const ignorer = makeIgnorer(options.ignore);
  const scroll = scrollOf(doc);
  const noteArea = noteBox.width * noteBox.height;

  const candidates: { element: Element; area: number; order: number }[] = [];
  const all = root.getElementsByTagName("*");
  for (let i = 0; i < all.length; i++) {
    const element = all[i] as Element;
    if (NON_VISUAL.has(element.tagName.toUpperCase())) continue;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    const left = rect.left + scroll.x;
    const top = rect.top + scroll.y;
    let covered: boolean;
    if (noteArea > 0) {
      const shared =
        overlap(left, left + rect.width, noteBox.x, noteBox.x + noteBox.width) *
        overlap(top, top + rect.height, noteBox.y, noteBox.y + noteBox.height);
      covered = shared / noteArea >= ANCHOR_COVERAGE;
    } else {
      // A point or a line: the element must contain it.
      covered =
        noteBox.x >= left &&
        noteBox.x <= left + rect.width &&
        noteBox.y >= top &&
        noteBox.y <= top + rect.height;
    }
    if (covered) candidates.push({ element, area: rect.width * rect.height, order: i });
  }

  // Smallest first; on a tie the later one in document order (the descendant).
  candidates.sort((a, b) => a.area - b.area || b.order - a.order);
  const view = doc.defaultView;
  for (const { element } of candidates) {
    if (ignorer.within(element)) continue;
    if (view && view.getComputedStyle(element).visibility === "hidden") continue;
    return element;
  }
  return root;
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
 */
function strongTokens(ctx: SelectorContext, element: Element): string[] {
  const cached = ctx.strong.get(element);
  if (cached) return cached;
  const tokens: string[] = [];
  const tag = element.localName;

  const id = element.getAttribute("id");
  if (id && !looksGenerated(id)) tokens.push(`#${cssEscape(id)}`);

  for (const name of TEST_ATTRIBUTES) {
    const value = element.getAttribute(name);
    if (value && value.length <= MAX_ATTRIBUTE_VALUE && !looksGenerated(value.replace(/[^A-Za-z0-9:_-]/g, "-"))) {
      tokens.push(`[${name}=${quoteAttributeValue(value)}]`);
    }
  }

  for (let i = 0; i < element.attributes.length; i++) {
    const attr = element.attributes[i] as Attr;
    const name = attr.name.toLowerCase();
    if (!name.startsWith("data-")) continue;
    if ((TEST_ATTRIBUTES as readonly string[]).includes(name) || UNSTABLE_DATA.test(name)) continue;
    const value = attr.value;
    if (!value || value.length > 60 || /[\n\r]/.test(value) || looksGenerated(value)) continue;
    tokens.push(`[${name}=${quoteAttributeValue(value)}]`);
  }

  const label = element.getAttribute("aria-label")?.trim();
  if (label && label.length <= 60) {
    const role = explicitRole(element);
    tokens.push(`${tag}${role ? `[role=${quoteAttributeValue(role)}]` : ""}[aria-label=${quoteAttributeValue(label)}]`);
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
 * then `:nth-of-type`). A path may start at the nearest ancestor that has a
 * unique hook of its own and reach down from it with a descendant combinator.
 * Generated ids and class names are never used.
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

  const ancestors: Element[] = [];
  for (let up = element.parentElement; up; up = up.parentElement) {
    const t = up.localName;
    if (t === "body" || t === "html") break;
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
 * then `title`.
 */
function accessibleName(element: Element, ignorer: Ignorer): string | undefined {
  const doc = element.ownerDocument;
  const tag = element.localName;

  const labelledby = element.getAttribute("aria-labelledby");
  if (labelledby) {
    const parts: string[] = [];
    for (const id of labelledby.split(/\s+/).filter(Boolean)) {
      const target = doc.getElementById(id);
      if (target) parts.push(elementText(target, ignorer.self));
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
    const name = oneName(labels.map((l) => elementText(l, ignorer.self)).join(" "));
    if (name) return name;
    const placeholder = oneName(element.getAttribute("placeholder") ?? "");
    if (placeholder) return placeholder;
  } else {
    const role = explicitRole(element) ?? roleOf(element);
    if (NAME_FROM_CONTENT_TAGS.has(tag) || (role && NAME_FROM_CONTENT_ROLES.has(role))) {
      const name = oneName(elementText(element, ignorer.self));
      if (name) return name;
    }
  }

  return oneName(element.getAttribute("title") ?? "");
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

function nearbyTextOf(element: Element, name: string | undefined, flow: TextFlow, ignorer: Ignorer): string | undefined {
  const own = elementText(element, ignorer.self);
  if (own && own !== name) return own.slice(0, MAX_NEARBY_TEXT).trim();

  let first = -1;
  let last = -1;
  flow.segments.forEach((segment, i) => {
    if (element.contains(segment.node)) {
      if (first === -1) first = i;
      last = i;
    }
  });
  if (first === -1) return undefined;
  const start = (flow.segments[first] as { start: number }).start;
  const end = (flow.segments[last] as { end: number }).end;
  const before = flow.text.slice(Math.max(0, start - MAX_NEARBY_TEXT), start).trim();
  if (before) return before;
  const after = flow.text.slice(end, end + MAX_NEARBY_TEXT).trim();
  return after || undefined;
}

function elementFacts(element: Element, flow: TextFlow, ignorer: Ignorer): NoteElementFacts {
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

  const nearby = nearbyTextOf(element, name, flow, ignorer);
  if (nearby) facts.nearbyText = nearby;
  return facts;
}

// ── Text quote ──────────────────────────────────────────────────────────

/**
 * The text that lies under the note's box, as a range of the anchor's flow:
 * from the first character whose centre is inside the box to the last.
 */
function textUnderBox(
  doc: Document,
  anchorFlow: TextFlow,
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
  for (const segment of anchorFlow.segments) {
    range.selectNodeContents(segment.node);
    if (!near(range.getBoundingClientRect())) continue;
    for (let at = segment.start; at < segment.end && budget > 0; at++) {
      if (anchorFlow.text.charAt(at) === " ") continue;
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
  anchor: Element,
  noteBox: NoteBox,
  pageFlow: TextFlow,
  ignorer: Ignorer,
  words: string | undefined,
): TextQuoteSelector | undefined {
  const anchorFlow = buildFlow(anchor, ignorer.self);
  let exact: string;
  let occurrence = 0; // which occurrence inside the anchor

  if (words !== undefined) {
    exact = normalizeTrim(words).slice(0, MAX_QUOTE_CHARS).trim();
  } else {
    const covered = textUnderBox(doc, anchorFlow, noteBox);
    if (!covered) return undefined;
    exact = anchorFlow.text.slice(covered.from, covered.to + 1).slice(0, MAX_QUOTE_CHARS).trim();
    occurrence = Math.max(0, findAll(anchorFlow.text, exact).indexOf(covered.from));
  }
  if (!exact) return undefined;

  const all = findAll(pageFlow.text, exact);
  const inAnchor = all.filter((at) => {
    const segment = segmentAt(pageFlow, at);
    return segment ? anchor.contains(segment.node) : false;
  });
  const at = inAnchor[occurrence] ?? inAnchor[0] ?? (all.length === 1 ? all[0] : undefined);
  if (at === undefined) return undefined;

  const quote: TextQuoteSelector = { type: "TextQuoteSelector", exact };
  const prefix = pageFlow.text.slice(Math.max(0, at - QUOTE_CONTEXT_CHARS), at).trimStart();
  const suffix = pageFlow.text.slice(at + exact.length, at + exact.length + QUOTE_CONTEXT_CHARS).trimEnd();
  if (prefix) quote.prefix = prefix;
  if (suffix) quote.suffix = suffix;
  return quote;
}

// ── createTarget ────────────────────────────────────────────────────────

/**
 * Make the `target` of a note from the note's bounding box in document px.
 * Needs a laid-out page. See the module comment for what it never reads.
 */
export function createTarget(noteBoxDocPx: NoteBox, options: AnchorOptions = {}): WriterNote["target"] {
  const doc = pageDocument(options);
  const ignorer = makeIgnorer(options.ignore);
  const anchor = findAnchorElement(noteBoxDocPx, options);

  const selectors: KnownSelector[] = [];
  const css = cssSelectorFor(anchor, options);
  if (css) selectors.push({ type: "CssSelector", value: css });

  const pageFlow = buildFlow(pageRoot(doc), ignorer.self);
  const quote = buildQuote(doc, anchor, noteBoxDocPx, pageFlow, ignorer, options.words);
  if (quote) selectors.push(quote);

  return {
    selectors,
    fingerprint: fingerprintOf(elementText(anchor, ignorer.self)),
    box: documentBox(anchor),
    element: elementFacts(anchor, pageFlow, ignorer),
  };
}

// ── resolveTarget ───────────────────────────────────────────────────────

function nearestElement(range: Range): Element {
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

/**
 * Find a quote in the page. One occurrence is taken as it is (the text around
 * it may have changed). With several, the prefix and suffix decide: the best
 * score must beat the next, otherwise the quote is ambiguous and not used.
 */
function findQuote(doc: Document, quote: TextQuoteSelector, ignorer: Ignorer): Range | null {
  const exact = normalizeTrim(quote.exact);
  if (!exact) return null;
  const flow = buildFlow(pageRoot(doc), ignorer.self);
  const found = findAll(flow.text, exact);
  if (found.length === 0) return null;

  let chosen: number | undefined;
  if (found.length === 1) {
    chosen = found[0];
  } else {
    const prefix = normalizeText(quote.prefix ?? "");
    const suffix = normalizeText(quote.suffix ?? "");
    const scored = found
      .map((at) => ({
        at,
        score:
          commonSuffixLength(flow.text.slice(Math.max(0, at - prefix.length), at), prefix) +
          commonPrefixLength(flow.text.slice(at + exact.length, at + exact.length + suffix.length), suffix),
      }))
      .sort((a, b) => b.score - a.score);
    const best = scored[0];
    const next = scored[1];
    if (best && next && best.score > next.score) chosen = best.at;
  }
  if (chosen === undefined) return null;
  return rangeFromFlow(doc, flow, chosen, chosen + exact.length);
}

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
 * Stage 4's seam. Called when the CSS selector matches exactly one element, its
 * fingerprint differs and the text quote was not found (or there is none): the
 * design's step 3, status `moved`. Stage 2 returns null, so the note is `lost`.
 * Stage 4 returns `{ status: "moved", element }` here, and nothing else in
 * `resolveTarget` has to change.
 */
function resolveMoved(_element: Element, _target: NoteTarget): ResolvedTarget | null {
  return null;
}

/**
 * Find a note's anchor again, in the design's order:
 * 1. the CSS selector matches one element and the fingerprint agrees: `exact`;
 * 2. the text quote is found: `text`, anchored to the range's nearest element;
 * 3. (stage 4) the selector matches but the content differs: `moved`;
 * 4. otherwise `lost`.
 */
export function resolveTarget(target: NoteTarget, options: ResolveOptions = {}): ResolvedTarget {
  const doc = pageDocument(options);
  const ignorer = makeIgnorer(options.ignore);
  // No selector this library knows (none, or only types from a later doodl): lost, without a page walk.
  if (statusFromSelectors(target) === "lost") return { status: "lost" };
  const known = knownSelectors(target);

  let selected: Element | null = null;
  for (const selector of known) {
    if (selector.type !== "CssSelector") continue;
    selected = uniqueMatch(doc, selector.value, ignorer);
    if (selected) break;
  }
  if (selected && fingerprintOf(elementText(selected, ignorer.self)) === target.fingerprint) {
    return { status: "exact", element: selected };
  }

  for (const selector of known) {
    if (selector.type !== "TextQuoteSelector") continue;
    const range = findQuote(doc, selector, ignorer);
    if (range) return { status: "text", element: nearestElement(range), range };
  }

  if (selected) {
    const moved = resolveMoved(selected, target);
    if (moved) return moved;
  }
  return { status: "lost" };
}
