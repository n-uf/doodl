// @vitest-environment jsdom
/** Property 3: the reading order is a strict total order, and a mark's text is read once for each place it has. */
import { createAnnotationDocument, type AnnotationShape } from "@n-uf/doodl-react";
import { createEllipse, createFreehand, createLine, createPolygon, createRect, createText, createTextMarkup } from "@n-uf/doodl/shapes";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compareReadingOrder, createMarkIndex, createMarkTextCache, getMarkFingerprint, useMarkIndex } from "../mark-index";
import type { MarkEntry, MarkTextHydrator, UseMarkIndexOptions } from "../types";
import { renderHook } from "./harness";
import { forAll, type Random } from "./random";

const indexOf = (pages: Record<string, readonly AnnotationShape[]>) => createMarkIndex({ pages: new Map(Object.entries(pages)) });

/** Marks on lines that are never quite level: the steps between them are about as large as what counts as one line. */
const jittered = (random: Random, count: number): AnnotationShape[] =>
  Array.from({ length: count }, (_, i) => {
    const at = { x: random.int(0, 20) * 10, y: random.int(0, 12) * 5 + random.next() * 4, width: random.int(5, 60), height: random.pick([0.5, 8, 12, 14, 200]) };
    const id = `m${i}`;
    return random.chance(0.5) ? createRect({ id, ...at }) : createTextMarkup({ id, kind: "highlight", text: "", rects: random.shuffle([at, { ...at, x: 0, y: at.y + 14 }]) });
  });

describe("Property 3a: the reading order", () => {
  it("is a strict total order, whatever the order of the shapes", () => {
    forAll(400, (random) => {
      const pages = { "10": jittered(random, 9), "2": jittered(random, 9).map((shape) => ({ ...shape, id: `n${shape.id}` })), notes: [createRect({ id: "z", x: 0, y: 0, width: 1, height: 1 })] };
      const { entries } = indexOf(pages);
      expect(entries).toHaveLength(19);
      const sign = (a: MarkEntry, b: MarkEntry): number => Math.sign(compareReadingOrder(a, b));
      for (const a of entries) {
        for (const b of entries) {
          const ab = sign(a, b);
          const want = a === b ? 0 : -sign(b, a);
          if (ab !== want || (a !== b && ab === 0)) throw new Error(`antisymmetry failed for ${a.id} vs ${b.id}: ${ab} vs ${want}`);
          for (const c of entries) {
            if (ab < 0 && sign(b, c) < 0 && sign(a, c) !== -1) throw new Error(`transitivity failed for ${a.id} < ${b.id} < ${c.id}`);
          }
        }
      }
      entries.slice(1).forEach((entry, i) => {
        if (sign(entries[i]!, entry) !== -1) throw new Error(`order failed at ${i}: ${entries[i]!.id} vs ${entry.id}`);
      });
      // Pages by their number and not as text, and those without one last
      expect([...new Set(entries.map(({ pageId }) => pageId))]).toEqual(["2", "10", "notes"]);
      // Another order of painting, the same reading
      const again = indexOf({ notes: pages.notes, "2": random.shuffle(pages["2"]), "10": random.shuffle(pages["10"]) });
      expect(again.entries.map(({ id, lineBandId }) => [id, lineBandId])).toEqual(entries.map(({ id, lineBandId }) => [id, lineBandId]));
      // A line is never above one that comes before it
      for (const a of entries) {
        for (const b of entries) {
          if (a.pageId === b.pageId && a.lineBandId < b.lineBandId && a.top > b.top) {
            throw new Error(`band order failed: ${a.id} (${a.top}) before ${b.id} (${b.top})`);
          }
        }
      }
    });
  }, 30_000);

  it("has marks of one line from left to right, and begins a markup at its first line", () => {
    const { entries } = indexOf({
      "1": [
        createRect({ id: "right", x: 200, y: 100, width: 50, height: 12 }),
        createRect({ id: "left", x: 10, y: 103, width: 50, height: 12 }),
        createRect({ id: "tall", x: 300, y: 98, width: 9, height: 500 }),
        createRect({ id: "below", x: 0, y: 120, width: 50, height: 12 }),
        createTextMarkup({ id: "lines", kind: "highlight", text: "two lines", rects: [{ x: 0, y: 116, width: 90, height: 12 }, { x: 120, y: 101, width: 60, height: 12 }] }),
      ],
    });
    expect(entries.map(({ id }) => id)).toEqual(["left", "lines", "right", "tall", "below"]);
    expect(entries.find(({ id }) => id === "lines")!.bounds).toMatchObject({ x: 0, y: 101 });
  });

  it("groups by type in a fixed order, and leaves out what is no mark", () => {
    const points = [{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 5, y: 9 }];
    const box = { x: 5, y: 5, width: 20, height: 10 };
    const markup = (kind: "highlight" | "underline" | "strikeout" | "squiggly") => createTextMarkup({ id: kind, kind, rects: [box], text: kind });
    const index = indexOf({
      "1": [
        createPolygon({ id: "polygon", points }),
        createLine({ id: "arrow", start: points[0]!, end: points[1]!, endHead: "arrow" }),
        createRect({ id: "rect", ...box }),
        createRect({ id: "hidden", hidden: true, ...box }),
        createRect({ id: "hit", behavior: "backdrop", ...box }),
        createFreehand({ id: "freehand", points, closed: false }),
        createText({ id: "text", x: 0, y: 0, text: "Note", fontSize: 12, fontFamily: "serif" }),
        markup("squiggly"),
        markup("strikeout"),
        createLine({ id: "line", start: points[0]!, end: points[1]! }),
        createEllipse({ id: "ellipse", cx: 9, cy: 9, rx: 2, ry: 2 }),
        markup("underline"),
        markup("highlight"),
      ],
    });
    expect(index.groups.map(({ label }) => label)).toEqual(["Highlight", "Underline", "Strikeout", "Squiggly", "Text", "Freehand", "Line / Arrow", "Shapes"]);
    for (const { entries } of index.groups) expect([...entries].sort(compareReadingOrder)).toEqual(entries);
    expect(index.groups.flatMap(({ entries }) => entries)).toHaveLength(11);
    expect(index.byId.get("arrow")).toMatchObject({ label: "Arrow", type: "arrow", pageNumber: 1, textSource: "none" });
    expect(index.byId.get("text")).toMatchObject({ text: "Note", textSource: "shape" });
  });
});

// ---------------------------------------------------------------------------

/** How often the browser was asked for a layout, or a layer was walked. */
let reads = 0;
const CHAR = 10;
const LINE = 12;

/** A layer whose words are 10 by 12 for each letter, one below the other. */
function createLayer(words: readonly string[]): HTMLElement {
  const layer = document.createElement("div");
  words.forEach((word, line) => {
    const span = document.createElement("span");
    span.textContent = word;
    span.dataset.line = String(line);
    layer.append(span);
  });
  return layer;
}

beforeEach(() => {
  reads = 0;
  const rectOf = (node: Node, from: number, to: number): DOMRect => {
    reads++;
    const line = Number(node.parentElement?.dataset.line ?? 0);
    return new DOMRect(from * CHAR, line * 20, (to - from) * CHAR, LINE);
  };
  Range.prototype.getClientRects = function (this: Range) {
    return [rectOf(this.startContainer, this.startOffset, this.endOffset)] as unknown as DOMRectList;
  };
  Range.prototype.getBoundingClientRect = function (this: Range) {
    return rectOf(this.startContainer, this.startOffset, this.endOffset);
  };
  const walk = document.createTreeWalker.bind(document);
  vi.spyOn(document, "createTreeWalker").mockImplementation((...args) => {
    reads++;
    return walk(...args);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** Over one word of `createLayer`. */
const over = (id: string, line: number, extra: Partial<AnnotationShape> = {}): AnnotationShape =>
  ({ ...createRect({ id, x: -2, y: line * 20 - 2, width: 104, height: LINE + 4 }), ...extra }) as AnnotationShape;
const WORDS = ["alpha", "bravo", "charlie", "delta"];

describe("Property 3b: the text of marks", () => {
  it("is read once for each place, and never for a style, a zoom or a page that goes", () => {
    let moved = 0;
    forAll(220, (random) => {
      const cache = createMarkTextCache();
      const layer = createLayer(WORDS);
      let shapes = Array.from({ length: 4 }, (_, i) => over(`m${i}`, random.int(0, 3)));
      const lineOf = (shape: AnnotationShape): number => ((shape as { y: number }).y + 2) / 20;
      const index = () => createMarkIndex({ pages: new Map([["1", shapes]]) }, { readText: cache.read });
      const pending = () => index().entries.filter(({ textSource }) => textSource === "pending");
      cache.extract(pending(), () => layer, 1);
      for (let i = 0; i < 10; i++) {
        const at = random.int(0, 3);
        const shape = shapes[at]!;
        const isMove = random.chance(0.3);
        const next = isMove
          ? over(shape.id, random.int(0, 3))
          : ({ ...shape, ...random.pick<Partial<AnnotationShape>>([{ style: { fill: "#fff", strokeWidth: random.int(0, 30) } }, { style: { fillOpacity: random.next() } }, { locked: true }, { groupId: "g" }, { meta: { seen: true } }]) } as AnnotationShape);
        shapes = shapes.map((one) => (one === shape ? next : one));
        const isElsewhere = lineOf(next) !== lineOf(shape);
        expect(getMarkFingerprint(next) === getMarkFingerprint(shape)).toBe(!isElsewhere);
        const before = reads;
        // The index itself never reads the DOM
        const waiting = pending();
        expect(reads).toBe(before);
        expect(waiting.map(({ id }) => id)).toEqual(isElsewhere ? [shape.id] : []);
        // A zoom, or the page is gone: nothing waits, so nothing is read
        const isRead = cache.extract(waiting, () => (random.chance(0.5) || isElsewhere ? layer : null), random.pick([1, 1.5]) === 1 || isElsewhere ? 1 : 1.5);
        expect(isRead).toBe(isElsewhere);
        if (!isElsewhere) expect(reads).toBe(before);
        else moved++;
        for (const entry of index().entries) expect(entry).toMatchObject({ text: WORDS[lineOf(entry.shape)], textSource: "text-layer" });
      }
    });
    expect(moved).toBeGreaterThan(200);
  }, 30_000);

  it("is the mark's own where it has one, and waits for a layer that is still empty", () => {
    const cache = createMarkTextCache();
    const layer = createLayer([]);
    const own = createTextMarkup({ id: "own", kind: "underline", rects: [{ x: 0, y: 0, width: 50, height: 12 }], text: "marked" });
    const stale = { ...own, id: "stale", textStale: true } as AnnotationShape;
    expect(cache.read(own, "1")).toEqual({ text: "marked", textSource: "shape" });
    expect(cache.read(stale, "1")).toEqual({ text: "marked", textSource: "pending" });
    const { entries } = createMarkIndex({ pages: new Map([["1", [stale]]]) }, { readText: cache.read });
    expect(cache.extract(entries, () => layer, 1)).toBe(false);
    cache.write(stale, "1", "mark");
    expect(cache.read(stale, "1")).toEqual({ text: "mark", textSource: "text-layer" });
    cache.clear();
    expect(cache.read(stale, "1").textSource).toBe("pending");
  });
});

describe("useMarkIndex", () => {
  const frames = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) await act(async () => void (await new Promise((done) => requestAnimationFrame(done))));
  };
  const createDoc = () =>
    createAnnotationDocument({ history: { mode: "per-page" }, pages: [{ id: "1", shapes: [over("a", 0), over("b", 1)] }, { id: "2", shapes: [over("c", 2)] }] });

  it("reads after the paint, keeps what it read as pages go, and asks for the pages that are not there", async () => {
    const doc = createDoc();
    const layers = new Map([["1", createLayer(WORDS)]]);
    const hydrateMarkText = vi.fn<MarkTextHydrator>(async (_page, shapes) => new Map(shapes.map(({ id }) => [id, `text of ${id}`])));
    const options: UseMarkIndexOptions = { getTextLayer: (page) => layers.get(page) ?? null, hydrateMarkText };
    const hook = renderHook((given: UseMarkIndexOptions) => useMarkIndex(doc, given), options);
    const texts = (): unknown[] => hook.now.entries.map(({ text, textSource }) => [text, textSource]);
    expect(texts()).toEqual([["", "pending"], ["", "pending"], ["", "pending"]]);
    expect(reads).toBe(0);
    await frames();
    const all = [["alpha", "text-layer"], ["bravo", "text-layer"], ["text of c", "text-layer"]];
    expect(texts()).toEqual(all);
    expect(hydrateMarkText).toHaveBeenCalledTimes(1);

    // Restyled, zoomed and the page gone
    const before = reads;
    layers.clear();
    act(() => void doc.transact("Style", (tx) => tx.update("a", { style: { fill: "#000" } })));
    hook.render({ ...options, scale: 2, layerVersion: 1 });
    await frames();
    expect(texts()).toEqual(all);
    expect(reads).toBe(before);

    // Moved: the old text stays until the new one is there
    act(() => void doc.transact("Move", (tx) => tx.update("a", { y: 58 } as Partial<AnnotationShape>)));
    expect(hook.now.byId.get("a")).toMatchObject({ text: "alpha", textSource: "pending" });
    layers.set("1", createLayer(WORDS));
    await frames();
    hook.unmount();
  });

  it("goes on waiting without a file, and reads again when a layer comes or fills", async () => {
    const doc = createDoc();
    const layer = createLayer([]);
    let isThere = false;
    const options: UseMarkIndexOptions = { getTextLayer: (page) => (isThere && page === "1" ? layer : null), hydrateMarkText: async () => null };
    const hook = renderHook((given: UseMarkIndexOptions) => useMarkIndex(doc, given), options);
    await frames();
    expect(hook.now.entries.every(({ textSource }) => textSource === "pending")).toBe(true);
    isThere = true;
    hook.render({ ...options, layerVersion: 1 });
    await frames();
    layer.append(...createLayer(WORDS).childNodes);
    await frames();
    expect(hook.now.byId.get("a")).toMatchObject({ text: "alpha", textSource: "text-layer" });
    expect(hook.now.byId.get("c")!.textSource).toBe("pending");
    hook.unmount();
  });

  it("reads a page's marks again when the host changes its words, and for no style", async () => {
    const doc = createDoc();
    const layers = new Map([["1", createLayer(["Original phrase", "bravo"])], ["2", createLayer(WORDS)]]);
    // (over all of the first line, which is longer than the words of the others)
    act(() => void doc.transact("Widen", (tx) => tx.update("a", { width: 200 } as Partial<AnnotationShape>)));
    const hook = renderHook((given: UseMarkIndexOptions) => useMarkIndex(doc, given), { getTextLayer: (page) => layers.get(page) ?? null });
    const texts = (): string[] => hook.now.entries.map(({ text, textSource }) => (textSource === "text-layer" ? text : textSource));
    await frames();
    expect(texts()).toEqual(["Original phrase", "bravo", "charlie"]);

    // The text of a node, and other nodes in its place
    const [first, second] = layers.get("1")!.children;
    first!.firstChild!.nodeValue = "Updated phrase";
    // (told of it, and not yet at the frame that reads: the words are still there, so no quote blinks)
    await act(async () => void (await Promise.resolve()));
    expect(hook.now.entries.map(({ text, textSource }) => [text, textSource])).toEqual([["Original phrase", "pending"], ["bravo", "pending"], ["charlie", "text-layer"]]);
    await frames();
    expect(texts()).toEqual(["Updated phrase", "bravo", "charlie"]);
    second!.replaceChildren(document.createTextNode("tango"));
    await frames();
    expect(texts()).toEqual(["Updated phrase", "tango", "charlie"]);
    first!.textContent = "Final phrase";
    await frames();
    expect(texts()).toEqual(["Final phrase", "tango", "charlie"]);

    const before = reads;
    for (const style of [{ fill: "#123456" }, { fillOpacity: 0.3 }, { stroke: "#000", strokeWidth: 5 }]) {
      act(() => void doc.transact("Style", (tx) => ["a", "b", "c"].forEach((id) => tx.update(id, { style }))));
      await frames();
    }
    expect(reads).toBe(before);
    expect(texts()).toEqual(["Final phrase", "tango", "charlie"]);
    hook.unmount();
  });

  it("does not wait for what nobody will read, and is one object while no shape changes", () => {
    const doc = createDoc();
    const hook = renderHook(() => useMarkIndex(doc), {});
    const index = hook.now;
    expect(index.entries.map(({ textSource }) => textSource)).toEqual(["none", "none", "none"]);
    act(() => void doc.select(["a"]));
    hook.render({});
    expect(hook.now).toBe(index);
    hook.unmount();
  });
});
