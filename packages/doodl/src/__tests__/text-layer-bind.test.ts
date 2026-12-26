// @vitest-environment jsdom
/**
 * The text tools on a text layer, against a document and a view that are only the interfaces of `contracts.ts`.
 * Property 7 of the council's list: what a partial erase keeps, and what it never does to a layer that is gone.
 */
import * as fc from "fast-check";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  BaseShape,
  DocumentSnapshot,
  DocumentTransaction,
  DoodlDocument,
  EphemeralEntry,
  PageView,
  PendingTextSelection,
  ShapeId,
  ShapePatch,
  TextLayerController,
  TextLayerOptions,
  TextMarkupShape,
  ToolDef,
  TransactionBuilder,
} from "../contracts";
import { TEXT_ERASE_CURSOR, TEXT_MARKUP_CURSOR } from "../kernel/cursors";
import { VIEW_CHANGE } from "../kernel/view-signal";
import { bindTextLayer } from "../text-layer/bind";
import { subtractHighlightRects } from "../text-layer/markup-rects";
import { textEraseTool, textMarkupTool } from "../text-layer/text-tools";
import { CHAR, element, installLayout, LINE, mountLayer, ORIGIN, pdfLines, row } from "./fixtures/text-layer/layout";

const PAGE = "p1";
const DOC_STYLE = { stroke: "#123456", strokeWidth: 3 };

// -- A document and a view, as small as the contracts allow ---------------------

function mockDocument(tools: readonly ToolDef[], tool: string) {
  const listeners = new Set<() => void>();
  const entries = new Map<string, EphemeralEntry>();
  const transactions: DocumentTransaction[] = [];
  let shapes: readonly BaseShape[] = [];
  let snapshot = { tool, readOnly: false, style: DOC_STYLE } as unknown as DocumentSnapshot;
  const set = (changes: Partial<DocumentSnapshot>): void => {
    snapshot = { ...snapshot, ...changes };
    for (const listener of listeners) listener();
  };
  const doc = {
    tools,
    getSnapshot: () => snapshot,
    getPageSnapshot: (pageId: string) => (pageId === PAGE ? shapes : []),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    ephemeral: {
      set: (entry: EphemeralEntry) => void entries.set(`${entry.actorId} ${entry.pageId}`, entry),
      get: (actorId: string, pageId: string) => entries.get(`${actorId} ${pageId}`),
      clear: (actorId: string, pageId: string) => void entries.delete(`${actorId} ${pageId}`),
    },
    transact(label: string, fn: (tx: TransactionBuilder) => void, options?: { origin?: string }) {
      const patches: ShapePatch[] = [];
      const get = (id: ShapeId) => shapes.find((shape) => shape.id === id);
      const swap = (id: ShapeId, after: BaseShape | null): void => {
        const before = get(id);
        if (!before) throw new Error(`no shape ${id}`);
        shapes = shapes.flatMap((shape) => (shape !== before ? [shape] : after ? [after] : []));
        patches.push({ pageId: PAGE, id, before, after });
      };
      fn({
        get,
        add(pageId, shape, { splitFromId } = {}) {
          if (get(shape.id)) throw new Error(`${shape.id} is there already`);
          shapes = [...shapes, shape];
          patches.push({ pageId, id: shape.id, before: null, after: shape, ...(splitFromId && { splitFromId }) });
        },
        update: (id, changes) => swap(id, typeof changes === "function" ? changes(get(id)!) : { ...get(id)!, ...changes }),
        remove: (id) => swap(id, null),
      } as TransactionBuilder);
      if (!patches.length) return null;
      const transaction = { id: transactions.length + 1, label, origin: options?.origin ?? "host", pageIds: [PAGE], patches } as unknown as DocumentTransaction;
      transactions.push(transaction);
      set({});
      return transaction;
    },
  };
  return {
    doc: doc as unknown as DoodlDocument,
    set,
    transactions,
    listeners,
    preview: () => entries.get(`pending-text-selection ${PAGE}`),
    markups: () => shapes as readonly TextMarkupShape[],
    put: (...some: BaseShape[]) => void (shapes = [...shapes, ...some]),
  };
}

function setup(layer: HTMLElement, { tool = "text-highlight", scale = 1, tools = TOOLS, ...options }: TextLayerOptions & { tool?: string; scale?: number; tools?: readonly ToolDef[] } = {}) {
  const rig = mockDocument(tools, tool);
  const canvas = document.createElement("canvas");
  document.body.append(canvas);
  const view = {
    doc: rig.doc,
    canvas,
    pageId: PAGE,
    readOnly: false,
    transform: { scale, offset: { x: 0, y: 0 } },
    toPage: ({ x, y }: { x: number; y: number }) => ({ x: (x - ORIGIN.x) / view.transform.scale, y: (y - ORIGIN.y) / view.transform.scale }),
    toClient: ({ x, y }: { x: number; y: number }) => ({ x: x * view.transform.scale + ORIGIN.x, y: y * view.transform.scale + ORIGIN.y }),
  };
  const controller = bindTextLayer(view as unknown as PageView, layer, options);
  controllers.push(controller);
  return { ...rig, canvas, view, layer, controller };
}
type Rig = ReturnType<typeof setup>;

const TOOLS: readonly ToolDef[] = [
  textMarkupTool(),
  textMarkupTool({ kind: "underline", style: { stroke: "red" } }),
  textEraseTool({ snap: "char" }),
  { ...textEraseTool(), id: "text-erase-words" },
  { id: "rect", label: "Rectangle" },
];

const controllers: TextLayerController[] = [];
let frames: Map<number, FrameRequestCallback>;
const runFrames = (): void => {
  const due = [...frames.values()];
  frames.clear();
  for (const frame of due) frame(0);
};

beforeAll(installLayout);
beforeEach(() => {
  frames = new Map();
  let last = 0;
  vi.spyOn(document.defaultView!, "requestAnimationFrame").mockImplementation((frame) => {
    frames.set(++last, frame);
    return last;
  });
  vi.spyOn(document.defaultView!, "cancelAnimationFrame").mockImplementation((id) => void frames.delete(id));
});
afterEach(() => {
  for (const controller of controllers.splice(0)) controller.destroy();
  vi.restoreAllMocks();
  document.getSelection()!.removeAllRanges();
  document.body.replaceChildren();
});

// -- A person with a mouse ------------------------------------------------------

const pointer = (type: string, target: EventTarget, x: number, y: number, init: PointerEventInit = {}): void =>
  void target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true, button: 0, ...init }));

/** The text node that has a character of the index's text, and where in it. */
function nodeAt({ controller }: Rig, offset: number, edge: "start" | "end"): [Text, number] {
  const { nodes } = controller.getIndex();
  const found = nodes.find(({ node, start }) => (edge === "start" ? offset < start + node.length : offset <= start + node.length))!;
  return [found.node, Math.max(0, offset - found.start)];
}

/** Drags over the characters from `start` to `end`, up to the release. */
function drag(rig: Rig, start: number, end: number): void {
  const { controller, layer, view } = rig;
  const index = controller.getIndex();
  const [from] = index.getRects(start, start + 1);
  const [to] = index.getRects(end - 1, end);
  const a = view.toClient({ x: from!.x, y: from!.y + from!.height / 2 });
  const b = view.toClient({ x: to!.x + to!.width, y: to!.y + to!.height / 2 });
  pointer("pointerdown", layer, a.x, a.y);
  document.getSelection()!.setBaseAndExtent(...nodeAt(rig, start, "start"), ...nodeAt(rig, end, "end"));
  pointer("pointermove", document, b.x, b.y);
  document.dispatchEvent(new Event("selectionchange"));
  pointer("pointerup", document, b.x, b.y);
}

function select(rig: Rig, start: number, end: number): void {
  drag(rig, start, end);
  runFrames();
}

/** The same by the text itself. */
function selectText(rig: Rig, text: string): void {
  const at = rig.controller.getIndex().text.indexOf(text);
  if (at < 0) throw new Error(`no "${text}"`);
  select(rig, at, at + text.length);
}

const TEXT = ["Reading is mostly a matter", "of finding the three or four", "sentences that carry it"];
const texts = (rig: Rig): string[] => rig.markups().map(({ text }) => text);
const lines = (from: number, to: number, line = 0) => ({ x: from * CHAR, y: line * LINE, width: (to - from) * CHAR, height: LINE });

describe("marking", () => {
  it("a selection is one markup, one transaction of the user, with a box for each line", () => {
    const rig = setup(pdfLines(TEXT));
    selectText(rig, "a matter of finding");
    expect(rig.markups()).toEqual([
      {
        id: expect.any(String),
        type: "text-markup",
        kind: "highlight",
        rects: [lines(18, 26), lines(0, 10, 1)],
        text: "a matter of finding",
        anchor: { startOffset: 18, endOffset: 37 },
        style: { ...DOC_STYLE, ...TOOLS[0]!.styleOverride },
      },
    ]);
    expect(rig.transactions).toHaveLength(1);
    expect(rig.transactions[0]!.origin).toBe("user");
    expect(rig.preview()).toBeUndefined();
    expect(document.getSelection()!.rangeCount).toBe(0);
  });

  it("the boxes are in page units at any zoom, and follow it", () => {
    const rig = setup(pdfLines(TEXT, 2), { scale: 2 });
    selectText(rig, "mostly");
    expect(rig.markups()[0]!.rects).toEqual([lines(11, 17)]);
    const before = rig.controller.getIndex();
    expect(rig.controller.getIndex()).toBe(before);
    rig.view.transform = { ...rig.view.transform, scale: 4 };
    expect(rig.controller.getIndex()).not.toBe(before);
    expect(rig.controller.getIndex().getRects(0, 1)[0]!.width).toBe(CHAR / 2);
  });

  it("shows the selection while it is made, and takes it away without a selection", () => {
    const rig = setup(pdfLines(TEXT));
    drag(rig, 0, 7);
    expect(rig.preview()).toMatchObject({ kind: "text-selection", shapes: [{ type: "text-markup", rects: [lines(0, 7)], text: "Reading" }] });
    document.getSelection()!.removeAllRanges();
    runFrames();
    expect(rig.preview()).toBeUndefined();
    expect(rig.markups()).toEqual([]);
  });

  it("leaves out spaces at the ends, and a selection of only spaces or of too little", () => {
    const rig = setup(pdfLines(TEXT), { minSelectionLength: 3 });
    select(rig, 7, 11);
    expect(rig.markups()).toEqual([]);
    select(rig, 7, 18);
    expect(rig.markups()).toMatchObject([{ text: "is mostly", rects: [lines(8, 17)] }]);
  });

  it("a double click is one selection: the second press takes the first one's place", () => {
    const rig = setup(pdfLines(TEXT));
    drag(rig, 0, 3);
    selectText(rig, "Reading");
    expect(texts(rig)).toEqual(["Reading"]);
  });

  it("text the pointer was never near is not marked", () => {
    const layer = mountLayer(element("span", row("one line", 0, 0)), element("br"), element("span", row("far away", 0, 400)));
    const rig = setup(layer);
    pointer("pointerdown", layer, ORIGIN.x, ORIGIN.y + 10);
    document.getSelection()!.setBaseAndExtent(...nodeAt(rig, 0, "start"), ...nodeAt(rig, 17, "end"));
    pointer("pointermove", document, ORIGIN.x + 90, ORIGIN.y + 60);
    pointer("pointerup", document, ORIGIN.x + 90, ORIGIN.y + 60);
    runFrames();
    expect(texts(rig)).toEqual(["one line"]);
  });

  it("only the part of a selection that is in this layer counts, and one elsewhere is left alone", () => {
    const outside = element("p", row("outside"));
    document.body.append(outside);
    const rig = setup(pdfLines(["inside"]));
    document.getSelection()!.setBaseAndExtent(outside.firstChild!, 0, outside.firstChild!, 7);
    pointer("pointerdown", rig.layer, 20, 20);
    pointer("pointerup", document, 20, 20);
    runFrames();
    expect(rig.markups()).toEqual([]);
    expect(document.getSelection()!.toString()).toBe("outside");
    pointer("pointerdown", rig.layer, 20, 20);
    document.getSelection()!.setBaseAndExtent(outside.firstChild!, 2, ...nodeAt(rig, 2, "end"));
    pointer("pointerup", document, 20, 20);
    runFrames();
    expect(texts(rig)).toEqual(["in"]);
  });

  it("skipEditable reaches the index", () => {
    const field = element("span", row("typed", 60));
    field.setAttribute("contenteditable", "true");
    const rig = setup(mountLayer(element("span", row("Name: ")), field, element("span", row(" end", 110))), { skipEditable: true });
    select(rig, 0, 10);
    expect(rig.markups()).toMatchObject([{ text: "Name:  end", rects: [lines(0, 6), lines(11, 15)] }]);
  });

  it("clearNativeSelection: false leaves the browser's selection", () => {
    const rig = setup(pdfLines(TEXT), { clearNativeSelection: false });
    selectText(rig, "mostly");
    expect(document.getSelection()!.toString()).toBe("mostly");
  });

  it("the anchor names the layer when it has an id", () => {
    const layer = pdfLines(TEXT);
    layer.id = "page-1-text";
    const rig = setup(layer);
    selectText(rig, "mostly");
    expect(rig.markups()[0]!.anchor).toEqual({ containerId: "page-1-text", startOffset: 11, endOffset: 17 });
  });
});

describe("joining with what is marked", () => {
  it("a new markup takes in those of its kind that it touches", () => {
    const rig = setup(pdfLines(TEXT));
    selectText(rig, "is mostly");
    selectText(rig, "three or");
    const other = rig.markups()[1]!;
    selectText(rig, "mostly a matter");
    expect(texts(rig)).toEqual(["three or", "is mostly a matter"]);
    expect(rig.markups()[0]).toBe(other);
    expect(rig.markups()[1]).toMatchObject({ rects: [lines(8, 26)], anchor: { startOffset: 8, endOffset: 26 } });
    expect(rig.transactions).toHaveLength(3);
    rig.set({ tool: "text-underline" });
    selectText(rig, "mostly");
    expect(rig.markups()).toHaveLength(3);
    expect(rig.markups()[2]).toMatchObject({ kind: "underline", style: { stroke: "red", strokeWidth: 3, fill: "none" } });
  });

  it("not with one that is locked, hidden or fixed", () => {
    const rig = setup(pdfLines(TEXT));
    selectText(rig, "is mostly");
    const [mine] = rig.markups();
    rig.controller.destroy();
    for (const changes of [{ locked: true }, { hidden: true }, { behavior: "pinned" }] as const) {
      const again = setup(rig.layer);
      again.put({ ...mine!, ...changes } as TextMarkupShape);
      selectText(again, "mostly a");
      expect(texts(again), JSON.stringify(changes)).toEqual(["is mostly", "mostly a"]);
      again.set({ tool: "text-erase" });
      selectText(again, "mostly");
      expect(texts(again), JSON.stringify(changes)).toEqual(["is mostly", "a"]);
      again.controller.destroy();
    }
  });

  it("mergeHighlights: false keeps each selection apart, and its own lines and spans together", () => {
    const layer = mountLayer(element("span", row("SOFT")), element("span", row("WARE and", 40)), element("br"), element("span", row("services", 0, LINE)));
    const rig = setup(layer, { mergeHighlights: false });
    select(rig, 0, 21);
    select(rig, 0, 8);
    select(rig, 4, 12);
    expect(rig.markups().map(({ rects }) => rects)).toEqual([[lines(0, 12), lines(0, 8, 1)], [lines(0, 8)], [lines(4, 12)]]);
    expect(new Set(rig.markups().map(({ id }) => id)).size).toBe(3);
  });
});

describe("erasing", () => {
  const erased = (marked: string, taken: string, tool = "text-erase"): Rig => {
    const rig = setup(pdfLines(TEXT));
    selectText(rig, marked);
    rig.set({ tool });
    selectText(rig, taken);
    return rig;
  };

  it("the first piece stays the shape it was, the next says what it was cut from", () => {
    const rig = setup(pdfLines(TEXT));
    selectText(rig, "is mostly a matter of finding");
    const [before] = rig.markups();
    rig.put({ ...before!, id: "zz", rects: [lines(0, 9, 2)], text: "the host's own", meta: { note: 1 } } as TextMarkupShape);
    const untouched = rig.markups()[1];
    rig.set({ tool: "text-erase" });
    selectText(rig, "a matter");
    expect(rig.markups()).toEqual([
      { ...before, rects: [lines(8, 18)], text: "is mostly", anchor: { startOffset: 8, endOffset: 17 } },
      untouched,
      { ...before, id: expect.any(String), rects: [lines(0, 10, 1)], text: "of finding", anchor: { startOffset: 27, endOffset: 37 } },
    ]);
    expect(rig.markups()[1]).toBe(untouched);
    const { patches } = rig.transactions[1]!;
    expect(patches.map(({ splitFromId }) => splitFromId)).toEqual([undefined, before!.id]);
    expect(rig.markups()[2]!.id > before!.id).toBe(true);
  });

  it("by characters keeps the rest of a word, by words takes it whole", () => {
    expect(texts(erased("is mostly a", "ostl"))).toEqual(["is m", "y a"]);
    expect(texts(erased("is mostly a", "ostl", "text-erase-words"))).toEqual(["is", "a"]);
  });

  it("a word in a script without spaces is not the whole sentence", () => {
    const rig = setup(pdfLines(["我们今天去公园，然后回家"]));
    select(rig, 0, 12);
    rig.set({ tool: "text-erase-words" });
    selectText(rig, "公园");
    expect(texts(rig)).toEqual(["我们今天去", "，然后回家"]);
  });

  it("a piece of only spaces goes, all of it goes, and none of it changes nothing", () => {
    expect(texts(erased("is mostly", "is"))).toEqual(["mostly"]);
    expect(erased("is mostly", "Reading is mostly a").markups()).toEqual([]);
    const rig = erased("is mostly", "finding");
    expect(texts(rig)).toEqual(["is mostly"]);
    expect(rig.transactions).toHaveLength(1);
    const spaced = setup(mountLayer(row("ab c")));
    spaced.put({ id: "m", type: "text-markup", kind: "highlight", rects: [lines(0, 3)], text: "ab ", style: {} } as TextMarkupShape);
    spaced.set({ tool: "text-erase" });
    select(spaced, 0, 2);
    expect(spaced.markups()).toEqual([]);
  });

  it("a stale text is right again once it was read", () => {
    const rig = setup(pdfLines(TEXT), { tool: "text-erase" });
    rig.put({ id: "m", type: "text-markup", kind: "strikeout", rects: [lines(0, 17)], text: "Reading is mostly a", textStale: true, style: {} } as TextMarkupShape);
    selectText(rig, "Reading");
    expect(rig.markups()).toEqual([{ id: "m", type: "text-markup", kind: "strikeout", rects: [lines(7, 17)], text: "is mostly", anchor: { startOffset: 8, endOffset: 17 }, style: {} }]);
  });

  it("slivers from rounding are not left behind", () => {
    const rig = setup(pdfLines(TEXT), { tool: "text-erase" });
    const wide = { ...lines(0, 7), x: -1.5, width: 73 };
    rig.put({ id: "m", type: "text-markup", kind: "highlight", rects: [wide], text: "Reading", style: {} } as TextMarkupShape);
    selectText(rig, "Reading");
    expect(rig.markups()).toEqual([]);
  });
});

describe("property 7: a partial erase", () => {
  const steps = fc.array(
    fc.oneof(
      fc.record({ erase: fc.constant(false), from: fc.nat(200), length: fc.integer({ min: 1, max: 70 }) }),
      fc.record({ erase: fc.constant(true), from: fc.nat(200), length: fc.integer({ min: 1, max: 12 }) })
    ),
    { minLength: 1, maxLength: 12 }
  );
  /** A step's characters, without the spaces at its ends. */
  const rangeOf = (text: string, { from, length }: { from: number; length: number }): [number, number] => {
    let start = from % text.length;
    let end = Math.min(text.length, start + length);
    while (start < end && text[start] === " ") start++;
    while (start < end && text[end - 1] === " ") end--;
    return [start, end];
  };

  it("keeps the first piece's id, names the origin of the others, and marks exactly what is left", async () => {
    let splits = 0;
    await fc.assert(
      fc.property(steps, (some) => {
        const rig = setup(pdfLines(TEXT), { mergeHighlights: false });
        const { text } = rig.controller.getIndex();
        let model: { id: ShapeId; start: number; end: number }[] = [];
        const everMade = new Set<ShapeId>();
        for (const step of some) {
          const [start, end] = rangeOf(text, step);
          if (start === end) continue;
          const before = new Map(rig.markups().map((shape) => [shape.id, shape]));
          const made = rig.transactions.length;
          rig.set({ tool: step.erase ? "text-erase" : "text-highlight" });
          select(rig, start, end);
          const added = rig.transactions.slice(made).flatMap(({ patches }) => patches.filter((patch) => !patch.before));
          for (const { id } of added) {
            for (const known of everMade) expect(id > known, "a new id is greater than every one before").toBe(true);
            everMade.add(id);
          }
          if (!step.erase) {
            expect(added, "one selection is one markup").toHaveLength(1);
            model.push({ id: added[0]!.id, start, end });
          } else {
            model = model.flatMap((shape) => {
              if (shape.end <= start || shape.start >= end) {
                expect(rig.markups(), "a markup that was not touched is the same object").toContain(before.get(shape.id));
                return [shape];
              }
              const left = [
                { start: shape.start, end: Math.min(start, shape.end) },
                { start: Math.max(end, shape.start), end: shape.end },
              ].filter((piece) => piece.start < piece.end && text.slice(piece.start, piece.end).trim());
              const cut = added.filter(({ splitFromId }) => splitFromId === shape.id);
              expect(cut, "each further piece names its origin").toHaveLength(Math.max(0, left.length - 1));
              splits += cut.length;
              return left.map((piece, i) => ({ id: i ? cut[i - 1]!.id : shape.id, ...piece }));
            });
          }
          expect(rig.markups()).toHaveLength(model.length);
          for (const shape of model) {
            const found = rig.markups().find(({ id }) => id === shape.id);
            expect(found?.text).toBe(text.slice(shape.start, shape.end).trim());
            expect(found?.textStale).toBeUndefined();
            expect(text.slice(found!.anchor!.startOffset, found!.anchor!.endOffset)).toBe(found!.text);
          }
        }
        rig.controller.destroy();
        document.body.replaceChildren();
      }),
      { numRuns: 60 }
    );
    expect(splits).toBeGreaterThan(20);
  });

  it("with the layer gone, keeps every box that is left and the whole text, and says that it is stale", async () => {
    let pieces = 0;
    let untouched = 0;
    let runningIn = 0;
    const anyTaken = fc.oneof(
      { weight: 3, arbitrary: fc.record({ overlap: fc.constant(true as const), at: fc.double({ min: 0, max: 0.99, noNaN: true }), length: fc.integer({ min: 1, max: 20 }) }) },
      { weight: 1, arbitrary: fc.record({ overlap: fc.constant(false as const), side: fc.constantFrom("before" as const, "after" as const), offset: fc.nat(200), length: fc.integer({ min: 1, max: 20 }) }) }
    );
    await fc.assert(
      fc.property(fc.record({ from: fc.nat(200), length: fc.integer({ min: 2, max: 60 }) }), anyTaken, fc.constantFrom("removed", "emptied", "hidden"), (marked, taken, how) => {
        const rig = setup(pdfLines(TEXT), { selectionMode: "host", interceptErase: true });
        const { text } = rig.controller.getIndex();
        const [start, end] = rangeOf(text, marked);
        // An erase that overlaps may begin before the markup and run into it.
        const first = Math.max(0, start - (taken.length - 1));
        const [from, to] =
          start < end
            ? taken.overlap
              ? rangeOf(text, { from: first + Math.floor(taken.at * (end - first)), length: taken.length })
              : (() => {
                  const beforeRoom = start;
                  const afterRoom = text.length - end;
                  const pickBefore = (taken.side === "before" && beforeRoom > 0) || afterRoom === 0;
                  if (pickBefore && beforeRoom > 0) {
                    const startAt = taken.offset % beforeRoom;
                    return rangeOf(text, { from: startAt, length: Math.min(taken.length, beforeRoom - startAt) });
                  }
                  if (afterRoom > 0) {
                    const startAt = end + (taken.offset % afterRoom);
                    return rangeOf(text, { from: startAt, length: Math.min(taken.length, text.length - startAt) });
                  }
                  return rangeOf(text, { from: taken.offset, length: taken.length });
                })()
            : [0, 0];
        if (start < end && from < to) {
          select(rig, start, end);
          rig.controller.commitTextSelection();
          const [before] = rig.markups();
          rig.set({ tool: "text-erase" });
          select(rig, from, to);
          const { pending } = rig.controller;
          expect(pending!.action).toBe("erase");
          if (how === "removed") rig.layer.remove();
          else rig.layer.replaceChildren(...(how === "hidden" ? [element("span", "not shown")] : []));
          pending!.commit();

          const expected = subtractHighlightRects(before!.rects, pending!.rects);
          const left = rig.markups();
          expect(left.flatMap(({ rects }) => rects)).toEqual(expected);
          if (to <= start || from >= end) {
            expect(left).toEqual([before]);
            untouched++;
          } else {
            const { anchor: _anchor, ...rest } = before!;
            left.forEach((shape, i) => {
              expect(shape).toEqual({ ...rest, id: i ? expect.any(String) : before!.id, rects: shape.rects, textStale: true });
            });
            const added = rig.transactions[1]!.patches.filter((patch) => !patch.before);
            expect(added.map(({ splitFromId }) => splitFromId)).toEqual(left.slice(1).map(() => before!.id));
            pieces += left.length;
            if (from < start) runningIn++;
          }
        }
        rig.controller.destroy();
        document.body.replaceChildren();
      }),
      { numRuns: 60 }
    );
    expect(pieces).toBeGreaterThan(20);
    expect(untouched).toBeGreaterThan(0);
    expect(runningIn).toBeGreaterThan(0);
  });
});

describe('selectionMode: "host"', () => {
  function pendingRig(options: TextLayerOptions = {}) {
    const asked: PendingTextSelection[] = [];
    const rig = setup(pdfLines(TEXT), { selectionMode: "host", onPendingSelection: (pending) => void asked.push(pending), ...options });
    selectText(rig, "mostly a matter of");
    return { rig, asked };
  }

  it("waits for the host, and shows the selection meanwhile", () => {
    const { rig, asked } = pendingRig();
    expect(asked).toHaveLength(1);
    expect(rig.controller.pending).toBe(asked[0]);
    expect(asked[0]).toMatchObject({
      pageId: PAGE,
      tool: "text-highlight",
      action: "markup",
      text: "mostly a matter of",
      rects: [lines(11, 26), lines(0, 2, 1)],
      anchor: { startOffset: 11, endOffset: 29 },
    });
    expect(rig.markups()).toEqual([]);
    expect(rig.preview()).toMatchObject({ actorId: "pending-text-selection", pageId: PAGE, kind: "text-selection", shapes: [{ rects: asked[0]!.rects }] });
  });

  it("commit makes the markup with the host's changes, once", () => {
    const { rig, asked } = pendingRig();
    const overrides = { id: "mine", kind: "strikeout", style: { stroke: "green" }, behavior: "anchored", text: "as the host says", meta: { reason: "x" } } as const;
    const transaction = asked[0]!.commit(overrides);
    expect(transaction).toBe(rig.transactions[0]);
    expect(rig.markups()).toEqual([
      { ...overrides, type: "text-markup", rects: asked[0]!.rects, anchor: asked[0]!.anchor, style: { ...DOC_STYLE, ...TOOLS[0]!.styleOverride, stroke: "green" } },
    ]);
    expect(rig.preview()).toBeUndefined();
    expect(rig.controller.pending).toBeNull();
    expect(asked[0]!.commit()).toBeNull();
    asked[0]!.cancel();
    expect(rig.controller.commitTextSelection()).toBeNull();
    expect(rig.transactions).toHaveLength(1);
  });

  it("cancel leaves nothing, and a commit after it does nothing", () => {
    const { rig, asked } = pendingRig();
    rig.controller.cancelTextSelection();
    rig.controller.cancelTextSelection();
    expect(rig.preview()).toBeUndefined();
    expect(rig.controller.pending).toBeNull();
    expect(asked[0]!.commit()).toBeNull();
    expect(rig.transactions).toEqual([]);
  });

  it("a new selection takes the place of the old one; a press without one does not", () => {
    const { rig, asked } = pendingRig();
    pointer("pointerdown", rig.layer, 20, 20);
    pointer("pointerup", document, 20, 20);
    runFrames();
    expect(rig.controller.pending).toBe(asked[0]);
    expect(rig.preview()).toBeDefined();
    selectText(rig, "carry it");
    expect(rig.controller.pending).toBe(asked[1]);
    asked[0]!.cancel();
    expect(asked[0]!.commit()).toBeNull();
    expect(rig.controller.pending).toBe(asked[1]);
    rig.controller.commitTextSelection({ meta: { n: 1 } });
    expect(rig.markups()).toMatchObject([{ text: "carry it", meta: { n: 1 } }]);
  });

  it("stays when the tool changes, waits while the document is read-only, and goes with the binding", () => {
    const { rig } = pendingRig();
    rig.set({ tool: "rect" });
    expect(rig.controller.pending).not.toBeNull();
    rig.set({ readOnly: true });
    expect(rig.controller.commitTextSelection()).toBeNull();
    expect(rig.preview()).toBeDefined();
    rig.controller.destroy();
    expect(rig.controller.pending).toBeNull();
    expect(rig.preview()).toBeUndefined();
  });

  it("the host can decide while it is told", () => {
    const { rig } = pendingRig({ onPendingSelection: (pending) => void pending.commit() });
    expect(texts(rig)).toEqual(["mostly a matter of"]);
    expect(rig.controller.pending).toBeNull();
    expect(rig.preview()).toBeUndefined();
  });

  it("erases at once, or with interceptErase when the host says so", () => {
    for (const interceptErase of [false, true]) {
      const { rig, asked } = pendingRig({ interceptErase });
      asked[0]!.commit();
      rig.set({ tool: "text-erase" });
      selectText(rig, "a matter");
      expect(asked).toHaveLength(interceptErase ? 2 : 1);
      if (interceptErase) {
        expect(texts(rig)).toEqual(["mostly a matter of"]);
        expect(asked[1]).toMatchObject({ action: "erase", tool: "text-erase", text: "a matter" });
        expect(asked[1]!.commit()).toBe(rig.transactions[1]);
      }
      expect(texts(rig)).toEqual(["mostly", "of"]);
      rig.controller.destroy();
      document.body.replaceChildren();
    }
  });

  it("joined after the layer is gone, the text says that it is not sure", () => {
    const { rig, asked } = pendingRig();
    asked[0]!.commit();
    selectText(rig, "is mostly");
    rig.layer.remove();
    asked[1]!.commit();
    expect(rig.markups()).toMatchObject([{ rects: [lines(8, 26), lines(0, 2, 1)], text: "mostly a matter of is mostly", textStale: true }]);
    expect(rig.markups()[0]!.anchor).toBeUndefined();
  });
});

describe("when it works", () => {
  it("only with a text tool in a document that can be changed, and it puts the styles back", () => {
    const layer = pdfLines(TEXT);
    layer.style.cursor = "help";
    const rig = setup(layer, { tool: "rect" });
    expect(rig.canvas.style.pointerEvents).toBe("");
    rig.canvas.style.cursor = "crosshair";
    rig.set({ tool: "text-highlight" });
    expect(rig.canvas.style.pointerEvents).toBe("none");
    expect(layer.style.userSelect).toBe("text");
    expect(layer.style.cursor).toBe("crosshair");
    rig.canvas.style.cursor = "wait";
    layer.dispatchEvent(new PointerEvent("pointerenter"));
    expect(layer.style.cursor).toBe("wait");
    drag(rig, 0, 7);
    rig.set({ readOnly: true });
    runFrames();
    expect(rig.markups()).toEqual([]);
    expect(rig.preview()).toBeUndefined();
    expect(rig.canvas.style.pointerEvents).toBe("");
    expect(layer.style.userSelect).toBe("");
    expect(layer.style.cursor).toBe("help");
    selectText(rig, "Reading");
    expect(rig.markups()).toEqual([]);
  });

  it("takes the canvas's cursor over with the change that gives it another one, and only then", () => {
    const layer = pdfLines(TEXT);
    layer.style.cursor = "help";
    const rig = setup(layer);
    rig.canvas.style.cursor = "crosshair";
    rig.set({ style: { ...DOC_STYLE, stroke: "#ff0000" } });
    expect(layer.style.cursor).toBe("crosshair");
    layer.style.cursor = "wait";
    rig.set({ style: DOC_STYLE });
    expect(layer.style.cursor).toBe("wait");
    layer.style.cursor = "crosshair";
    rig.canvas.style.cursor = "";
    rig.set({});
    expect(layer.style.cursor).toBe("text");
    rig.set({ tool: "rect" });
    expect(layer.style.cursor).toBe("help");
    // without a text tool it is not the binding's
    rig.canvas.style.cursor = "cell";
    rig.set({});
    expect(layer.style.cursor).toBe("help");
  });

  it("a view that only shows marks and erases nothing, also when its document can be changed", () => {
    const rig = setup(pdfLines(TEXT));
    selectText(rig, "is mostly");
    const before = rig.markups();
    // (nobody told the binding: it asks the view before it does something)
    rig.view.readOnly = true;
    drag(rig, 0, 7);
    expect(rig.preview()).toBeUndefined();
    runFrames();
    rig.set({ tool: "text-erase" });
    selectText(rig, "mostly");
    expect(rig.markups()).toBe(before);
    expect(rig.transactions).toHaveLength(1);
    const asked = vi.fn();
    const host = setup(pdfLines(TEXT), { selectionMode: "host", onPendingSelection: asked });
    selectText(host, "mostly");
    expect(asked).toHaveBeenCalledOnce();
    host.view.readOnly = true;
    expect(host.controller.commitTextSelection()).toBeNull();
    expect(host.controller.pending).not.toBeNull();
    selectText(host, "Reading");
    expect(asked).toHaveBeenCalledOnce();
    host.view.readOnly = false;
    expect(host.controller.commitTextSelection()).not.toBeNull();
  });

  it("gives the canvas its pointer back while the view only shows, and takes it again after", () => {
    const rig = setup(pdfLines(TEXT));
    const become = (readOnly: boolean): void => {
      rig.view.readOnly = readOnly;
      rig.canvas.dispatchEvent(new Event(VIEW_CHANGE));
    };
    drag(rig, 0, 7);
    become(true);
    expect(rig.canvas.style.pointerEvents).toBe("");
    expect(rig.preview()).toBeUndefined();
    runFrames();
    expect(rig.markups()).toEqual([]);
    become(false);
    expect(rig.canvas.style.pointerEvents).toBe("none");
    selectText(rig, "Reading");
    expect(texts(rig)).toEqual(["Reading"]);
    rig.controller.destroy();
    become(true);
    become(false);
    expect(rig.canvas.style.pointerEvents).toBe("");
  });

  it("another button, a second finger and a cancelled press select nothing", () => {
    const rig = setup(pdfLines(TEXT));
    const [node] = nodeAt(rig, 0, "start");
    for (const init of [{ button: 2 }, { isPrimary: false }]) {
      pointer("pointerdown", rig.layer, 10, 20, init);
      document.getSelection()!.setBaseAndExtent(node, 0, node, 7);
      pointer("pointerup", document, 80, 20, init);
      runFrames();
    }
    pointer("pointerdown", rig.layer, 10, 20);
    pointer("pointercancel", document, 80, 20);
    pointer("pointerup", document, 80, 20);
    runFrames();
    expect(rig.markups()).toEqual([]);
  });

  it("reads the layer when it is first asked, again after invalidate, and by itself when its nodes were replaced", () => {
    const rig = setup(pdfLines(["one"]));
    const first = rig.controller.getIndex();
    expect(rig.controller.getIndex()).toBe(first);
    first.nodes[0]!.node.parentElement!.append(" more");
    expect(rig.controller.getIndex()).toBe(first);
    rig.controller.invalidate();
    expect(rig.controller.getIndex().text).toBe("one more");
    rig.layer.replaceChildren("two");
    expect(rig.controller.getIndex().text).toBe("two");
    rig.layer.remove();
    expect(rig.controller.getIndex().text).toBe("two");
  });

  it("destroy lets go of the document and the page", () => {
    const rig = setup(pdfLines(TEXT));
    expect(rig.listeners.size).toBe(1);
    drag(rig, 0, 7);
    rig.controller.destroy();
    rig.controller.destroy();
    runFrames();
    selectText(rig, "mostly");
    expect(rig.listeners.size).toBe(0);
    expect(rig.markups()).toEqual([]);
    expect(rig.canvas.style.pointerEvents).toBe("");
  });
});

describe("a finger and a pen", () => {
  const FINGER: PointerEventInit = { pointerType: "touch", pointerId: 7 };
  const SECOND: PointerEventInit = { pointerType: "touch", pointerId: 8, isPrimary: false };
  /** The middle of a character, a little to its left or right, in client coordinates. */
  const at = (char: number, line = 0, dx = 0): [number, number] => [ORIGIN.x + (char + 0.5) * CHAR + dx, ORIGIN.y + (line + 0.5) * LINE];
  /** From before one character to after another, without what a browser would select. */
  const swipe = (rig: Rig, from: [number, number], to: [number, number], init = FINGER): void => {
    pointer("pointerdown", rig.layer, ...from, init);
    pointer("pointermove", rig.layer, (from[0] + to[0]) / 2, (from[1] + to[1]) / 2, init);
    pointer("pointermove", rig.layer, ...to, init);
    document.dispatchEvent(new Event("selectionchange"));
  };
  const lift = (rig: Rig, [x, y]: [number, number], init = FINGER): void => {
    pointer("pointerup", rig.layer, x, y, init);
    runFrames();
  };

  it("by default a finger is the browser's: it marks nothing, and what a long press selects stays", () => {
    const rig = setup(pdfLines(TEXT));
    expect(rig.layer.style.getPropertyValue("touch-action")).toBe("");
    swipe(rig, at(0, 0, -3), at(6, 0, 3));
    expect(document.getSelection()!.isCollapsed).toBe(true);
    expect(rig.preview()).toBeUndefined();
    // a long press selects a word, natively
    document.getSelection()!.setBaseAndExtent(...nodeAt(rig, 0, "start"), ...nodeAt(rig, 7, "end"));
    document.dispatchEvent(new Event("selectionchange"));
    const menu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    rig.layer.dispatchEvent(menu);
    lift(rig, at(6));
    expect(menu.defaultPrevented).toBe(false);
    expect(document.getSelection()!.toString()).toBe("Reading");
    expect(rig.preview()).toBeUndefined();
    expect(rig.markups()).toEqual([]);
  });

  it("touch: true marks what one finger is dragged over, over several lines, and shows it meanwhile", () => {
    const rig = setup(pdfLines(TEXT), { touch: true });
    swipe(rig, at(18, 0, -3), at(9, 1, 3));
    expect(rig.preview()).toMatchObject({ kind: "text-selection", shapes: [{ text: "a matter of finding" }] });
    lift(rig, at(9, 1, 3));
    expect(rig.markups()).toMatchObject([{ text: "a matter of finding", rects: [lines(18, 26), lines(0, 10, 1)] }]);
    expect(rig.transactions).toHaveLength(1);
    expect(document.getSelection()!.rangeCount).toBe(0);
  });

  it("touch: true erases, and marks backwards", () => {
    const rig = setup(pdfLines(TEXT), { touch: true });
    swipe(rig, at(16, 0, 3), at(8, 0, -3));
    lift(rig, at(8, 0, -3));
    expect(texts(rig)).toEqual(["is mostly"]);
    rig.set({ tool: "text-erase" });
    swipe(rig, at(8, 0, -3), at(9, 0, 3));
    lift(rig, at(9, 0, 3));
    expect(texts(rig)).toEqual(["mostly"]);
  });

  it("goes to the nearest text where the finger is over none, at any zoom", () => {
    const rig = setup(pdfLines(TEXT, 2), { touch: true, scale: 2 });
    // from left of the second line to far below and right of the last one
    swipe(rig, [ORIGIN.x - 5, ORIGIN.y + 1.5 * LINE * 2], [ORIGIN.x + 1500, ORIGIN.y + 1500]);
    lift(rig, [ORIGIN.x + 1500, ORIGIN.y + 1500]);
    expect(texts(rig)).toEqual(["of finding the three or four sentences that carry it"]);
  });

  it("a second finger cancels at once, wherever it comes down, and the first one does not go on", () => {
    for (const where of ["layer", "page"] as const) {
      const rig = setup(pdfLines(TEXT), { touch: true });
      swipe(rig, at(0, 0, -3), at(6, 0, 3));
      expect(rig.preview()).toBeDefined();
      pointer("pointerdown", where === "layer" ? rig.layer : document.body, ...at(3, 2), SECOND);
      expect(rig.preview()).toBeUndefined();
      expect(document.getSelection()!.rangeCount).toBe(0);
      pointer("pointermove", rig.layer, ...at(20), FINGER);
      pointer("pointermove", rig.layer, ...at(9, 2), SECOND);
      lift(rig, at(9, 2), SECOND);
      lift(rig, at(20));
      expect(document.getSelection()!.isCollapsed).toBe(true);
      expect(rig.transactions).toEqual([]);
      // and the next finger marks again
      swipe(rig, at(0, 0, -3), at(6, 0, 3));
      lift(rig, at(6, 0, 3));
      expect(texts(rig)).toEqual(["Reading"]);
      rig.controller.destroy();
      document.body.replaceChildren();
    }
  });

  it("a drag that the browser takes for a scroll leaves nothing, and a tap leaves the page's selection", () => {
    const rig = setup(pdfLines(TEXT), { touch: true });
    swipe(rig, at(0, 0, -3), at(6, 0, 3));
    pointer("pointercancel", rig.layer, ...at(6), FINGER);
    runFrames();
    expect(rig.preview()).toBeUndefined();
    expect(document.getSelection()!.rangeCount).toBe(0);
    const outside = element("p", "outside");
    document.body.append(outside);
    document.getSelection()!.selectAllChildren(outside);
    pointer("pointerdown", rig.layer, ...at(3), FINGER);
    lift(rig, at(3));
    expect(document.getSelection()!.toString()).toBe("outside");
    expect(rig.markups()).toEqual([]);
  });

  it("no menu opens while a finger marks", () => {
    const rig = setup(pdfLines(TEXT), { touch: true });
    const menu = (): boolean => !rig.layer.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    expect(menu()).toBe(false);
    pointer("pointerdown", rig.layer, ...at(3), FINGER);
    expect(menu()).toBe(true);
    lift(rig, at(3));
    expect(menu()).toBe(false);
  });

  it("a pen drags with and without touch, the page does not scroll under it, and a palm changes nothing", () => {
    const PEN: PointerEventInit = { pointerType: "pen", pointerId: 3 };
    for (const touch of [false, true]) {
      const rig = setup(pdfLines(TEXT), { touch });
      const scrolls = (): boolean => rig.layer.dispatchEvent(new Event("touchmove", { bubbles: true, cancelable: true }));
      expect(scrolls()).toBe(true);
      swipe(rig, at(0, 0, -3), at(6, 0, 3), PEN);
      expect(scrolls()).toBe(false);
      pointer("pointerdown", rig.layer, ...at(5, 2), FINGER);
      lift(rig, at(5, 2));
      lift(rig, at(6, 0, 3), PEN);
      expect(texts(rig)).toEqual(["Reading"]);
      expect(scrolls()).toBe(true);
      rig.controller.destroy();
      document.body.replaceChildren();
    }
  });

  it("text beside a short line and a slanted watermark are not taken for the text that is meant", () => {
    const mark = element("span", row("DRAFT", 0, 0));
    mark.style.transform = "matrix(0.7, 0.7, -0.7, 0.7, 0, 0)";
    const layer = mountLayer(mark, element("span", row("short", 0, 0)), element("br"), element("span", row("a longer line", 0, LINE)), element("br"), element("span", row("the next column", 300, 0)));
    const rig = setup(layer, { touch: true });
    swipe(rig, at(0, 0, -3), at(11));
    lift(rig, at(11));
    expect(texts(rig)).toEqual(["short"]);
  });
});

describe("the tools", () => {
  it("say what they do and hold nothing that runs", () => {
    expect(["highlight", "underline", "strikeout", "squiggly"].map((kind) => textMarkupTool({ kind: kind as "highlight" })).map(({ id, cursor, textAction }) => ({ id, cursor, textAction }))).toEqual(
      ["highlight", "underline", "strikeout", "squiggly"].map((kind) => ({ id: `text-${kind}`, cursor: TEXT_MARKUP_CURSOR, textAction: { action: "markup", kind } }))
    );
    expect(textEraseTool()).toMatchObject({ id: "text-erase", cursor: TEXT_ERASE_CURSOR, textAction: { action: "erase", snap: "word" } });
    expect(textMarkupTool({ style: { fill: "pink" } }).styleOverride).toMatchObject({ fill: "pink", blendMode: "multiply" });
  });
});
