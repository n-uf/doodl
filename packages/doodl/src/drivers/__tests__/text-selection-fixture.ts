/**
 * A jsdom fixture for the document-wide text selection: three pages of one
 * document, each a canvas and a text layer of word spans, stacked 200 px apart.
 * jsdom has no layout, so a range reports one rect per span it covers, CHAR_W
 * px per character, at the span's known place (as a PDF.js text layer does).
 *
 * Gestures are what the driver hears: a mousedown on a text layer (with its
 * click count and Shift), the browser's selection set to a range, a mouseup,
 * then the frame that finishes the selection.
 *
 * Call `installTextSelectionStubs()` in `beforeEach` and `removeTextSelectionStubs()`
 * in `afterEach`.
 */

import { vi } from "vitest";
import { createAnnotationDocument, type AnnotationDocument } from "../../document/annotation-document";
import type { AnnotationDocumentOptions } from "../../document/types";
import { createPageView, type PageView, type PageViewOptions } from "../../page-view";
import type { TextHighlightShape } from "../../shapes/text-highlight/types";
import { installCanvasStubs } from "../../__tests__/doodl-harness";

export const CHAR_W = 8;
export const LINE_H = 20;
/** Page i's text layer occupies client y = PAGE_STEP * i .. PAGE_STEP * i + 100 */
export const PAGE_STEP = 200;

const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

const layout = new Map<Node, { left: number; top: number }>();
const originalGetClientRects = Range.prototype.getClientRects;
const frames: FrameRequestCallback[] = [];

/** Run the frames queued so far (frames they queue wait for the next flush). */
export function flushFrames(): void {
  for (const cb of frames.splice(0)) cb(0);
}

export function installTextSelectionStubs(): void {
  installCanvasStubs();
  vi.stubGlobal(
    "Path2D",
    class {
      constructor() {
        return new Proxy(this, { get: (t, p) => (p in t ? Reflect.get(t, p) : () => undefined) });
      }
    }
  );
  frames.length = 0;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
  Range.prototype.getClientRects = function (this: Range) {
    const out: DOMRect[] = [];
    for (const [node, at] of layout) {
      if (!this.intersectsNode(node)) continue;
      const from = node === this.startContainer ? this.startOffset : 0;
      const to = node === this.endContainer ? this.endOffset : (node.textContent ?? "").length;
      if (to > from) out.push(rect(at.left + from * CHAR_W, at.top, (to - from) * CHAR_W, LINE_H));
    }
    return out as unknown as DOMRectList;
  };
}

export function removeTextSelectionStubs(): void {
  Range.prototype.getClientRects = originalGetClientRects;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  layout.clear();
  window.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
}

/** Two lines of two words on each page. */
const LINES = [
  ["software ", "platform"],
  ["custom ", "build"],
];

export interface TextPage {
  id: string;
  canvas: HTMLCanvasElement;
  layer: HTMLElement;
  /** The word text nodes, line by line ([line][word]). */
  words: Text[][];
  view: PageView;
}

export interface PressOptions {
  /** The browser's click count (2: the second press of a double-click). */
  detail?: number;
  shift?: boolean;
}

export interface TextFixture {
  doc: AnnotationDocument;
  pages: TextPage[];
  /** A mousedown on a page's text (the event, so a test can see when its dispatch ends). */
  press(page: number, options?: PressOptions): MouseEvent;
  /** Set the browser's selection. */
  select(range: Range): void;
  /** The mouseup, then the frame that finishes the selection (`flush: false` keeps the frame queued). */
  release(flush?: boolean): void;
  /** A whole gesture: press, the selection, release. */
  gesture(page: number, range: Range | null, options?: PressOptions): void;
  /** A range over words of one page: from (line, word) to (line, word), inclusive. */
  words(page: number, from: [number, number], to: [number, number]): Range;
  /** A range from the last word of `page` into the first word of the next page. */
  across(page: number): Range;
  /** Mount a new view of `page` (the old one destroyed), as a virtualiser does. */
  remount(page: number): void;
}

export interface FixtureOptions {
  document?: AnnotationDocumentOptions;
  view?: Partial<PageViewOptions>;
  tool?: "text-highlight" | "text-unhighlight";
}

export function setupTextPages(options: FixtureOptions = {}): TextFixture {
  const doc = createAnnotationDocument(options.document);
  doc.setTool(options.tool ?? "text-highlight");
  const column = document.createElement("div");
  document.body.appendChild(column);
  const pages: TextPage[] = [];

  const mountView = (page: TextPage): void => {
    page.view = createPageView(doc, page.id, page.canvas, { textLayer: page.layer, ...options.view });
  };

  for (let i = 0; i < 3; i++) {
    const wrap = document.createElement("div");
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 100;
    const layer = document.createElement("div");
    layer.getBoundingClientRect = () => rect(0, PAGE_STEP * i, 600, 100);
    const words: Text[][] = LINES.map((line, l) =>
      line.map((word, w) => {
        const span = document.createElement("span");
        const text = document.createTextNode(word);
        span.appendChild(text);
        layer.appendChild(span);
        const left = 10 + line.slice(0, w).join("").length * CHAR_W;
        layout.set(text, { left, top: PAGE_STEP * i + 10 + l * 30 });
        return text;
      })
    );
    wrap.append(canvas, layer);
    column.appendChild(wrap);
    const page = { id: `p${i + 1}`, canvas, layer, words, view: null as unknown as PageView };
    mountView(page);
    pages.push(page);
  }

  const range = (sn: Node, so: number, en: Node, eo: number): Range => {
    const r = document.createRange();
    r.setStart(sn, so);
    r.setEnd(en, eo);
    return r;
  };

  const fixture: TextFixture = {
    doc,
    pages,
    press(page, o = {}) {
      const target = pages[page]!.words[0]![0]!.parentElement!;
      const event = new MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        detail: o.detail ?? 1,
        shiftKey: o.shift ?? false,
        clientX: 20,
        clientY: PAGE_STEP * page + 15,
      });
      target.dispatchEvent(event);
      return event;
    },
    select(r) {
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(r);
    },
    release(flush = true) {
      document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientY: PAGE_STEP * 3 }));
      if (flush) flushFrames();
    },
    gesture(page, r, o) {
      fixture.press(page, o);
      if (r) fixture.select(r);
      else window.getSelection()?.collapse(pages[page]!.words[0]![0]!, 0);
      fixture.release();
    },
    words(page, [fl, fw], [tl, tw]) {
      const w = pages[page]!.words;
      const end = w[tl]![tw]!;
      return range(w[fl]![fw]!, 0, end, end.length);
    },
    across(page) {
      const a = pages[page]!.words[1]![1]!;
      const b = pages[page + 1]!.words[0]![0]!;
      return range(a, 0, b, b.length);
    },
    remount(page) {
      const p = pages[page]!;
      p.view.destroy();
      mountView(p);
    },
  };
  return fixture;
}

/** The text highlights of a page. */
export function highlights(doc: AnnotationDocument, pageId: string): TextHighlightShape[] {
  return doc
    .getPageShapes(pageId)
    .filter((s) => s.type === "text-highlight") as unknown as TextHighlightShape[];
}

/** Every text highlight of the document. */
export function allHighlights(doc: AnnotationDocument): TextHighlightShape[] {
  return doc.getPageIds().flatMap((id) => highlights(doc, id));
}

/** A small seeded random source (mulberry32), so a property run is the same every time. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
