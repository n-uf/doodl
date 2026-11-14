// @vitest-environment jsdom
/**
 * The document-wide text selection driver: a selection that crosses pages is
 * split into one highlight per page (own rects, own text, one new `groupId`)
 * and committed as one transaction; a selection inside one page behaves as the
 * per-page driver did; gaps, page chrome and everything outside a text layer
 * contribute nothing; text-unhighlight works per page in one transaction.
 *
 * jsdom has no layout, so text geometry is faked as in selection-driver.test.ts:
 * every text node is one line at a known position (CHAR_W px per character).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAnnotationDocument } from "../../document/annotation-document";
import type { AnnotationDocument } from "../../document/annotation-document";
import { createPageView, type PageView } from "../../page-view";
import type { TextHighlightShape } from "../../shapes/text-highlight/types";
import { installCanvasStubs } from "../../__tests__/doodl-harness";
import { clipRangeToElement } from "../document-text-selection";

const CHAR_W = 8;
const LINE_H = 20;

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

const textLayout = new Map<Node, { left: number; top: number }>();
/** What range.getClientRects() returns for ranges that span several nodes */
let multiNodeRangeRects: DOMRect[] = [];
const originalGetClientRects = Range.prototype.getClientRects;
const frames: FrameRequestCallback[] = [];

/** Run the frames queued so far (frames they queue wait for the next flush). */
function flushFrames(): void {
  for (const cb of frames.splice(0)) cb(0);
}

beforeEach(() => {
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
  // frames run only when a test flushes them: the render loop re-queues itself
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.push(cb);
    return frames.length;
  });
  Range.prototype.getClientRects = function (this: Range) {
    const node = this.startContainer;
    if (node === this.endContainer && node.nodeType === Node.TEXT_NODE) {
      const pos = textLayout.get(node);
      if (!pos || this.endOffset <= this.startOffset) return [] as unknown as DOMRectList;
      return [
        rect(
          pos.left + this.startOffset * CHAR_W,
          pos.top,
          (this.endOffset - this.startOffset) * CHAR_W,
          LINE_H
        ),
      ] as unknown as DOMRectList;
    }
    return multiNodeRangeRects as unknown as DOMRectList;
  };
});

afterEach(() => {
  Range.prototype.getClientRects = originalGetClientRects;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  textLayout.clear();
  multiNodeRangeRects = [];
  window.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
});

// =============================================================================
// FIXTURE: three pages, each a canvas and a text layer, with chrome between
// =============================================================================

interface Page {
  id: string;
  canvas: HTMLCanvasElement;
  layer: HTMLElement;
  text: Text;
  view: PageView;
}

const PAGE_TEXT = ["page one text", "page two text", "page three text"];

interface Fixture {
  doc: AnnotationDocument;
  pages: Page[];
  gaps: Text[];
  press(target: Node, y: number): void;
  release(y: number, flush?: boolean): void;
  /** Press in `from`, select the range, release at `toY`. */
  drag(from: Node, range: Range, fromY: number, toY: number): void;
}

function setup(options: { mergeHighlights?: boolean; tool?: "text-highlight" | "text-unhighlight" | "select" } = {}): Fixture {
  const doc = createAnnotationDocument();
  doc.setTool(options.tool ?? "text-highlight");
  const column = document.createElement("div");
  document.body.appendChild(column);
  const pages: Page[] = [];
  const gaps: Text[] = [];
  PAGE_TEXT.forEach((content, i) => {
    const wrap = document.createElement("div");
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 100;
    const layer = document.createElement("div");
    const text = document.createTextNode(content);
    layer.appendChild(text);
    wrap.append(canvas, layer);
    column.appendChild(wrap);
    // page i occupies y = 200 * i .. 200 * i + 100
    layer.getBoundingClientRect = () => rect(0, 200 * i, 600, 100);
    textLayout.set(text, { left: 10, top: 200 * i + 10 });
    const id = `p${i + 1}`;
    const view = createPageView(doc, id, canvas, {
      textLayer: layer,
      mergeHighlights: options.mergeHighlights,
    });
    pages.push({ id, canvas, layer, text, view });
    if (i < PAGE_TEXT.length - 1) {
      const chrome = document.createElement("div");
      const gap = document.createTextNode(`chrome ${i + 1}`);
      gaps.push(gap);
      chrome.appendChild(gap);
      column.appendChild(chrome);
    }
  });
  const press = (target: Node, y: number) => {
    target.parentElement!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, clientY: y })
    );
  };
  const release = (y: number, flush = true) => {
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientY: y }));
    if (flush) flushFrames();
  };
  return {
    doc,
    pages,
    gaps,
    press,
    release,
    drag(from, range, fromY, toY) {
      press(from, fromY);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      release(toY);
    },
  };
}

function highlights(doc: AnnotationDocument, pageId: string): TextHighlightShape[] {
  return doc
    .getPageShapes(pageId)
    .filter((s) => s.type === "text-highlight") as unknown as TextHighlightShape[];
}

function range(startNode: Node, startOffset: number, endNode: Node, endOffset: number): Range {
  const r = document.createRange();
  r.setStart(startNode, startOffset);
  r.setEnd(endNode, endOffset);
  return r;
}

// =============================================================================
// SPLITTING A RANGE
// =============================================================================

describe("clipRangeToElement", () => {
  it("returns the range itself when it lies inside the element", () => {
    const f = setup();
    const [p1] = f.pages;
    const r = range(p1!.text, 2, p1!.text, 6);
    const clip = clipRangeToElement(r, p1!.layer);
    expect(clip?.whole).toBe(true);
    expect(clip?.range).toBe(r);
  });

  it("cuts a range that continues past the element's edges", () => {
    const f = setup();
    const [p1, p2, p3] = f.pages;
    const r = range(p1!.text, 5, p3!.text, 4); // page one (5..) through page three (..4)
    const mid = clipRangeToElement(r, p2!.layer);
    expect(mid?.whole).toBe(false);
    expect(mid?.range.toString()).toBe("page two text");
    const first = clipRangeToElement(r, p1!.layer);
    expect(first?.range.toString()).toBe("one text");
    const last = clipRangeToElement(r, p3!.layer);
    expect(last?.range.toString()).toBe("page");
  });

  it("is null for an element the range does not reach, or only touches", () => {
    const f = setup();
    const [p1, p2] = f.pages;
    expect(clipRangeToElement(range(p1!.text, 0, p1!.text, 4), p2!.layer)).toBeNull();
    // ends exactly at the start of page two's layer
    const touching = document.createRange();
    touching.setStart(p1!.text, 3);
    touching.setEnd(p2!.layer, 0);
    expect(clipRangeToElement(touching, p2!.layer)).toBeNull();
  });
});

// =============================================================================
// ACROSS PAGES
// =============================================================================

describe("a text-highlight drag across pages", () => {
  it("creates one highlight per page with its own rects and text, sharing a groupId", () => {
    const f = setup();
    const [p1, p2] = f.pages;
    // "text" (offset 9) of page one into "page" (offset 4) of page two
    f.drag(p1!.text, range(p1!.text, 9, p2!.text, 4), 215, 215);

    const h1 = highlights(f.doc, "p1");
    const h2 = highlights(f.doc, "p2");
    expect(h1).toHaveLength(1);
    expect(h2).toHaveLength(1);
    expect(h1[0]!.text).toBe("text");
    expect(h2[0]!.text).toBe("page");
    expect(h1[0]!.rects).toEqual([{ x: 10 + 9 * CHAR_W, y: 10, width: 4 * CHAR_W, height: LINE_H }]);
    expect(h2[0]!.rects).toEqual([{ x: 10, y: 10, width: 4 * CHAR_W, height: LINE_H }]);
    expect(h1[0]!.groupId).toBeTruthy();
    expect(h2[0]!.groupId).toBe(h1[0]!.groupId);
    expect(h1[0]!.id).not.toBe(h2[0]!.id);
    expect(highlights(f.doc, "p3")).toHaveLength(0);
  });

  it("is one transaction: one undo removes every part, one redo restores them", () => {
    const f = setup();
    const [p1, p2] = f.pages;
    f.drag(p1!.text, range(p1!.text, 5, p2!.text, 4), 15, 215);
    expect(f.doc.undoCount).toBe(1);

    f.doc.undo();
    expect(highlights(f.doc, "p1")).toHaveLength(0);
    expect(highlights(f.doc, "p2")).toHaveLength(0);
    expect(f.doc.undoCount).toBe(0);

    f.doc.redo();
    expect(highlights(f.doc, "p1")).toHaveLength(1);
    expect(highlights(f.doc, "p2")).toHaveLength(1);
    expect(highlights(f.doc, "p1")[0]!.groupId).toBe(highlights(f.doc, "p2")[0]!.groupId);
  });

  it("fires one shapesChange per page and no selection change", () => {
    const f = setup();
    const [p1, p2] = f.pages;
    const shapesChanges: string[] = [];
    const changes: string[][] = [];
    f.doc.on("shapesChange", (pageId) => shapesChanges.push(pageId));
    f.doc.on("change", (e) => changes.push([...e.pageIds]));
    const selection = vi.fn();
    f.doc.on("selectionChange", selection);
    f.drag(p1!.text, range(p1!.text, 5, p2!.text, 4), 15, 215);
    expect(changes).toHaveLength(1); // one transaction
    expect(shapesChanges.sort()).toEqual(["p1", "p2"]); // one change per page
    expect(selection).not.toHaveBeenCalled();
    expect(f.doc.getSelection().ids).toEqual([]);
  });

  it("spans three pages: the middle page is highlighted whole", () => {
    const f = setup();
    const [p1, , p3] = f.pages;
    f.drag(p1!.text, range(p1!.text, 5, p3!.text, 4), 15, 415);
    const [h1] = highlights(f.doc, "p1");
    const [h2] = highlights(f.doc, "p2");
    const [h3] = highlights(f.doc, "p3");
    expect(h1!.text).toBe("one text");
    expect(h2!.text).toBe("page two text");
    expect(h3!.text).toBe("page");
    expect(new Set([h1!.groupId, h2!.groupId, h3!.groupId]).size).toBe(1);
    expect(f.doc.undoCount).toBe(1);
  });

  it("works backwards (drag from page two up into page one)", () => {
    const f = setup();
    const [p1, p2] = f.pages;
    const r = document.createRange();
    r.setStart(p1!.text, 9);
    r.setEnd(p2!.text, 4);
    f.press(p2!.text, 215);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.setBaseAndExtent(p2!.text, 4, p1!.text, 9); // anchor in page two
    f.release(15);
    expect(highlights(f.doc, "p1")[0]!.text).toBe("text");
    expect(highlights(f.doc, "p2")[0]!.text).toBe("page");
    expect(f.doc.undoCount).toBe(1);
  });

  it("the gap, page chrome and a page the drag only touches add nothing", () => {
    const f = setup();
    const [p1, p2] = f.pages;
    // ends inside the chrome text between page one and page two
    f.drag(p1!.text, range(p1!.text, 9, f.gaps[0]!, 6), 15, 150);
    expect(highlights(f.doc, "p1")).toHaveLength(1);
    expect(highlights(f.doc, "p1")[0]!.text).toBe("text");
    expect(highlights(f.doc, "p1")[0]!.groupId).toBeUndefined();
    expect(highlights(f.doc, "p2")).toHaveLength(0);

    // ends exactly at the start of page two's text layer
    const touching = document.createRange();
    touching.setStart(p1!.text, 5);
    touching.setEnd(p2!.layer, 0);
    f.drag(p1!.text, touching, 15, 200);
    expect(highlights(f.doc, "p2")).toHaveLength(0);
  });

  it("a part merges with the highlight it overlaps and keeps the new groupId", () => {
    const f = setup();
    const [p1, p2] = f.pages;
    f.doc.setPageShapes("p2", [
      {
        id: "old",
        type: "text-highlight",
        rects: [{ x: 10 + 2 * CHAR_W, y: 10, width: 6 * CHAR_W, height: LINE_H }],
        text: "ge two",
        style: { fill: "#FFEB3B", fillOpacity: 0.4, stroke: "none", strokeWidth: 0, blendMode: "multiply" },
        groupId: "older",
      } as TextHighlightShape,
    ]);
    f.drag(p1!.text, range(p1!.text, 9, p2!.text, 4), 15, 215);
    const h2 = highlights(f.doc, "p2");
    expect(h2).toHaveLength(1);
    expect(h2[0]!.id).not.toBe("old");
    expect(h2[0]!.groupId).toBe(highlights(f.doc, "p1")[0]!.groupId);
    expect(f.doc.undoCount).toBe(1);
    f.doc.undo();
    expect(highlights(f.doc, "p2").map((s) => s.id)).toEqual(["old"]);
  });

  it("an erase across pages subtracts from each page in one transaction", () => {
    const f = setup({ tool: "text-unhighlight" });
    const [p1, p2] = f.pages;
    const style = { fill: "#FFEB3B", fillOpacity: 0.4, stroke: "none", strokeWidth: 0 };
    const full = (id: string, text: string): TextHighlightShape => ({
      id,
      type: "text-highlight",
      rects: [{ x: 10, y: 10, width: 13 * CHAR_W, height: LINE_H }],
      text,
      style,
    });
    f.doc.setPageShapes("p1", [full("a", "page one text")]);
    f.doc.setPageShapes("p2", [full("b", "page two text")]);

    f.drag(p1!.text, range(p1!.text, 9, p2!.text, 4), 15, 215);

    const a = highlights(f.doc, "p1");
    const b = highlights(f.doc, "p2");
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    // page one lost its last 4 characters, page two its first 4
    expect(a[0]!.rects).toEqual([{ x: 10, y: 10, width: 9 * CHAR_W, height: LINE_H }]);
    expect(b[0]!.rects).toEqual([{ x: 10 + 4 * CHAR_W, y: 10, width: 9 * CHAR_W, height: LINE_H }]);
    expect(f.doc.undoCount).toBe(1);
    expect(a[0]!.groupId).toBeUndefined();

    f.doc.undo();
    expect(highlights(f.doc, "p1")[0]!.rects[0]!.width).toBe(13 * CHAR_W);
    expect(highlights(f.doc, "p2")[0]!.rects[0]!.width).toBe(13 * CHAR_W);
  });

  it("an erase that reaches highlights on one page only still works", () => {
    const f = setup({ tool: "text-unhighlight" });
    const [p1, p2] = f.pages;
    f.doc.setPageShapes("p2", [
      {
        id: "b",
        type: "text-highlight",
        rects: [{ x: 10, y: 10, width: 13 * CHAR_W, height: LINE_H }],
        text: "page two text",
        style: { fill: "#FFEB3B", fillOpacity: 0.4, stroke: "none", strokeWidth: 0 },
      } as TextHighlightShape,
    ]);
    f.drag(p1!.text, range(p1!.text, 9, p2!.text, 4), 15, 215);
    expect(highlights(f.doc, "p2")[0]!.rects[0]!.width).toBe(9 * CHAR_W);
    expect(f.doc.undoCount).toBe(1);
  });
});

// =============================================================================
// ONE PAGE: AS BEFORE
// =============================================================================

describe("a text-highlight drag inside one page", () => {
  it("makes one highlight with no groupId and one undo step", () => {
    const f = setup();
    const [p1] = f.pages;
    f.drag(p1!.text, range(p1!.text, 5, p1!.text, 8), 15, 15);
    const h = highlights(f.doc, "p1");
    expect(h).toHaveLength(1);
    expect(h[0]!.text).toBe("one");
    expect(h[0]!.groupId).toBeUndefined();
    expect("groupId" in h[0]!).toBe(false);
    expect(f.doc.undoCount).toBe(1);
    expect(f.doc.getSelection().ids).toEqual([]);
  });

  it("a collapsed selection or a press outside every text layer does nothing", () => {
    const f = setup();
    const [p1] = f.pages;
    f.drag(p1!.text, range(p1!.text, 3, p1!.text, 3), 15, 15);
    expect(highlights(f.doc, "p1")).toHaveLength(0);

    // press on chrome: no gesture, so the selection that follows is ignored
    f.press(f.gaps[0]!, 150);
    window.getSelection()!.addRange(range(p1!.text, 0, p1!.text, 4));
    f.release(150);
    expect(highlights(f.doc, "p1")).toHaveLength(0);
    expect(f.doc.undoCount).toBe(0);
  });

  it("honours minSelectionLength of the page the press started on", () => {
    const f = setup();
    const [p1] = f.pages;
    // replace p1's view with one that wants 5 characters
    p1!.view.destroy();
    createPageView(f.doc, "p1", p1!.canvas, {
      textLayer: p1!.layer,
      selectionOptions: { minSelectionLength: 5 },
    });
    f.drag(p1!.text, range(p1!.text, 5, p1!.text, 8), 15, 15);
    expect(highlights(f.doc, "p1")).toHaveLength(0);
    f.drag(p1!.text, range(p1!.text, 5, p1!.text, 13), 15, 15);
    expect(highlights(f.doc, "p1")).toHaveLength(1);
  });

  it("a read-only document takes no text selection", () => {
    const f = setup();
    const [p1] = f.pages;
    f.doc.setReadOnly(true);
    f.drag(p1!.text, range(p1!.text, 5, p1!.text, 8), 15, 15);
    expect(highlights(f.doc, "p1")).toHaveLength(0);
    expect(p1!.canvas.style.pointerEvents).toBe("auto");
  });
});

// =============================================================================
// TOOL AND LIFECYCLE
// =============================================================================

describe("the document's driver follows the tool and the pages", () => {
  it("enables every page's text layer for text tools and releases them otherwise", () => {
    const f = setup({ tool: "select" });
    for (const p of f.pages) {
      expect(p.layer.style.userSelect).toBe("");
      expect(p.canvas.style.pointerEvents).not.toBe("none");
    }
    f.doc.setTool("text-highlight");
    for (const p of f.pages) {
      expect(p.layer.style.userSelect).toBe("text");
      expect(p.canvas.style.pointerEvents).toBe("none");
    }
    f.doc.setTool("select");
    for (const p of f.pages) {
      expect(p.layer.style.userSelect).toBe("");
      expect(p.canvas.style.pointerEvents).toBe("auto");
    }
  });

  it("a destroyed page drops out; the others still split the selection", () => {
    const f = setup();
    const [p1, p2, p3] = f.pages;
    p2!.view.destroy();
    p2!.layer.remove();
    f.drag(p1!.text, range(p1!.text, 5, p3!.text, 4), 15, 415);
    expect(highlights(f.doc, "p1")).toHaveLength(1);
    expect(highlights(f.doc, "p2")).toHaveLength(0);
    expect(highlights(f.doc, "p3")).toHaveLength(1);
    expect(f.doc.undoCount).toBe(1);
  });

  it("a text layer set later takes part", () => {
    const f = setup();
    const [p1] = f.pages;
    p1!.view.setTextLayer(null);
    f.drag(p1!.text, range(p1!.text, 5, p1!.text, 8), 15, 15);
    expect(highlights(f.doc, "p1")).toHaveLength(0);
    p1!.view.setTextLayer(p1!.layer);
    f.drag(p1!.text, range(p1!.text, 5, p1!.text, 8), 15, 15);
    expect(highlights(f.doc, "p1")).toHaveLength(1);
  });

  it("a double-click's second press cancels the first one's pending finalization", () => {
    const f = setup();
    const [p1] = f.pages;
    f.press(p1!.text, 15);
    window.getSelection()!.addRange(range(p1!.text, 5, p1!.text, 8));
    f.release(15, false);
    f.press(p1!.text, 15); // click two arrives before the first frame
    f.release(15, false);
    flushFrames();
    expect(highlights(f.doc, "p1")).toHaveLength(1);
    expect(f.doc.undoCount).toBe(1);
  });
});

// =============================================================================
// SCROLLING DURING THE DRAG
// =============================================================================

describe("drag bounds follow the page when the view scrolls during a drag", () => {
  it("keeps a line that scrolled away from where the press happened", () => {
    document.body.innerHTML = "";
    const doc = createAnnotationDocument();
    doc.setTool("text-highlight");
    const canvas = document.createElement("canvas");
    const layer = document.createElement("div");
    layer.className = "textLayer"; // positioned (PDF.js) layer: drag bounds apply
    const first = document.createTextNode("first line");
    const second = document.createTextNode("second line");
    layer.append(first, second);
    document.body.append(canvas, layer);
    let top = 0;
    layer.getBoundingClientRect = () => rect(0, top, 600, 1000);
    createPageView(doc, "p", canvas, { textLayer: layer });

    layer.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientY: 15 }));
    // the view scrolls 400px up while dragging down to y = 100
    top = -400;
    document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientY: 100 }));
    multiNodeRangeRects = [rect(10, -390, 80, LINE_H), rect(10, 90, 90, LINE_H)];
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range(first, 0, second, 11));
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientY: 100 }));
    flushFrames();

    const [h] = doc.getPageShapes("p") as unknown as TextHighlightShape[];
    expect(h).toBeDefined();
    // both lines kept (page units: layer top is -400)
    expect(h!.rects).toHaveLength(2);
  });

  it("keeps the lines when the span rects were measured before the view scrolled", () => {
    // Pages stacked in one shared scroller: the scroll moves both layers. The
    // live preview measures (and caches) the spans before the scroll; the
    // finished selection is checked against them after it.
    document.body.innerHTML = "";
    const doc = createAnnotationDocument();
    doc.setTool("text-highlight");
    let scrollTop = 0;
    const lines: Text[][] = [];
    for (let p = 0; p < 2; p++) {
      const canvas = document.createElement("canvas");
      const layer = document.createElement("div");
      layer.className = "textLayer"; // positioned (PDF.js) layer: spans validate the rects
      const pageTop = p * 300;
      layer.getBoundingClientRect = () => rect(0, pageTop - scrollTop, 600, 260);
      const texts: Text[] = [];
      for (let k = 0; k < 2; k++) {
        const span = document.createElement("span");
        const text = document.createTextNode(`page ${p + 1} line ${k + 1}`);
        span.appendChild(text);
        const lineTop = pageTop + 200 + k * 30;
        span.getBoundingClientRect = () => rect(10, lineTop - scrollTop, 96, LINE_H);
        layer.appendChild(span);
        texts.push(text);
      }
      lines.push(texts);
      document.body.append(canvas, layer);
      createPageView(doc, `p${p + 1}`, canvas, { textLayer: layer });
    }
    const [p1, p2] = lines as [Text[], Text[]];
    const lineRect = (p: number, k: number) =>
      rect(10, p * 300 + 200 + k * 30 - scrollTop, 96, LINE_H);
    const selection = window.getSelection()!;

    // press on page 1's first line; the preview runs while the selection grows
    p1[0]!.parentElement!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, clientY: 210 })
    );
    multiNodeRangeRects = [lineRect(0, 0), lineRect(0, 1)];
    selection.removeAllRanges();
    selection.addRange(range(p1[0]!, 0, p1[1]!, 11));
    document.dispatchEvent(new Event("selectionchange"));

    // the shared scroller scrolls 250px (page 1's first line leaves the view), the
    // drag ends on page 2's first line
    scrollTop = 250;
    multiNodeRangeRects = [lineRect(0, 0), lineRect(0, 1), lineRect(1, 0)];
    selection.removeAllRanges();
    selection.addRange(range(p1[0]!, 0, p2[0]!, 11));
    document.dispatchEvent(new Event("selectionchange"));
    const endY = lineRect(1, 0).top + 10;
    document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientY: endY }));
    document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientY: endY }));
    flushFrames();

    const [h1] = highlights(doc, "p1");
    const [h2] = highlights(doc, "p2");
    expect(h1).toBeDefined();
    expect(h2).toBeDefined();
    // page 1 keeps both lines (page units: 200 and 230), page 2 its first line
    expect(h1!.rects.map((r) => r.y)).toEqual([200, 230]);
    expect(h2!.rects.map((r) => r.y)).toEqual([200]);
    expect(h2!.groupId).toBe(h1!.groupId);
    expect(doc.undoCount).toBe(1);
  });
});

describe("the press point stays the anchor when the browser moves it", () => {
  // Chrome restarts a drag whose selection is still a caret once the view
  // scrolls: the native anchor jumps to the pointer (page chrome, the next page).
  const pressAt = (target: Node, y: number, init: MouseEventInit = {}) =>
    target.parentElement!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, clientY: y, detail: 1, ...init })
    );

  it("rebuilds the range from the press caret, and the native selection with it", () => {
    const f = setup();
    const [p1, p2] = f.pages;
    const selection = window.getSelection()!;
    pressAt(p1!.text, 15);
    // the press places the caret mid-word ("page o|ne text": offset 6)
    selection.collapse(p1!.text, 6);
    document.dispatchEvent(new Event("selectionchange"));
    // the browser re-anchors: the selection now runs from page two's start
    selection.setBaseAndExtent(p2!.text, 0, p2!.text, 4);
    document.dispatchEvent(new Event("selectionchange"));
    expect(selection.anchorNode).toBe(p1!.text);
    expect(selection.anchorOffset).toBe(6);
    expect(selection.focusNode).toBe(p2!.text);
    expect(selection.focusOffset).toBe(4);

    // and even if the browser moves it once more just before the release
    selection.setBaseAndExtent(p2!.text, 0, p2!.text, 4);
    f.release(215);
    expect(highlights(f.doc, "p1")[0]!.text).toBe("ne text");
    expect(highlights(f.doc, "p2")[0]!.text).toBe("page");
    expect(highlights(f.doc, "p2")[0]!.groupId).toBe(highlights(f.doc, "p1")[0]!.groupId);
    expect(f.doc.undoCount).toBe(1);
  });

  it("a caret the browser moved into page chrome still selects from the press point", () => {
    const f = setup();
    const [p1] = f.pages;
    const selection = window.getSelection()!;
    pressAt(p1!.text, 15);
    selection.collapse(p1!.text, 5);
    document.dispatchEvent(new Event("selectionchange"));
    // the caret jumped into the chrome under the pointer and stayed a caret
    selection.collapse(f.gaps[0]!, 3);
    f.release(150);
    expect(highlights(f.doc, "p1")[0]!.text).toBe("one text");
    expect(highlights(f.doc, "p2")).toHaveLength(0);
  });

  it("works backwards: the press on page two stays the anchor", () => {
    const f = setup();
    const [p1, p2] = f.pages;
    const selection = window.getSelection()!;
    pressAt(p2!.text, 215);
    selection.collapse(p2!.text, 4);
    document.dispatchEvent(new Event("selectionchange"));
    // re-anchored on page one, focus on page one's "text"
    selection.setBaseAndExtent(p1!.text, 13, p1!.text, 9);
    f.release(15);
    expect(highlights(f.doc, "p1")[0]!.text).toBe("text");
    expect(highlights(f.doc, "p2")[0]!.text).toBe("page");
    expect(f.doc.undoCount).toBe(1);
  });

  it.each([
    ["a double-click", { detail: 2 }],
    ["a Shift+click", { shiftKey: true }],
  ])("%s keeps the browser's selection as it is", (_name, init) => {
    const f = setup();
    const [p1, p2] = f.pages;
    const selection = window.getSelection()!;
    pressAt(p1!.text, 15, init);
    selection.setBaseAndExtent(p2!.text, 0, p2!.text, 4);
    document.dispatchEvent(new Event("selectionchange"));
    expect(selection.anchorNode).toBe(p2!.text);
    f.release(240);
    expect(highlights(f.doc, "p1")).toHaveLength(0);
    expect(highlights(f.doc, "p2")[0]!.text).toBe("page");
  });
});
