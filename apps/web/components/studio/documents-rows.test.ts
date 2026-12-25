import type { AnnotationShape as DrawShape } from "@n-uf/doodl-react";
import { describe, expect, it } from "vitest";
import type { Drawing, DrawingDocument } from "@/lib/drawings";
import {
  documentsOf,
  forgetDead,
  groupDrawings,
  heightOf,
  keepOrder,
  leavingRows,
  nameFor,
  openRow,
  ROW,
  rowsOf,
  WEB_KEY,
  whenLabel,
  withLeaving,
  type DeadDrawing,
} from "./documents-rows";

const GUIDE: DrawingDocument = { kind: "sample", id: "guide" };
const LEASE: DrawingDocument = { kind: "file", name: "lease.pdf", fingerprint: "1" };
const drawing = (id: string, document: DrawingDocument | null = { kind: "web" }): Drawing => ({ id, name: id, document, shapes: [], createdAt: 1, updatedAt: 1, unreadable: false });
const guide = { id: "guide", name: "doodl guide.pdf", own: false, label: "6 pages", document: GUIDE };
const lease = { id: "pdf-1", name: "lease.pdf", own: true, document: LEASE };

function rows(drawings: Drawing[], { pdfs = [guide], dead = [] as DeadDrawing[], expanded = [WEB_KEY], all = [] as string[], openId = null as string | null } = {}) {
  const documents = documentsOf(pdfs, [...drawings, ...dead.map((d) => d.drawing)]);
  return rowsOf({ documents, groups: groupDrawings(drawings, dead), expanded: new Set(expanded), all: new Set(all), openId, heights: ROW });
}
const keys = (of: ReturnType<typeof rows>) => of.map((row) => row.key);
const many = (n: number) => Array.from({ length: n }, (_, i) => drawing(`d${i + 1}`));

describe("the documents", () => {
  it("are the web page and the open PDFs, and nothing more before the first save", () => {
    const list = rows([]);
    expect(list.map((row) => [row.key, row.kind, row.kind === "document" && row.count])).toEqual([["web", "document", 0], ["sample:guide", "document", 0]]);
    expect(heightOf(list)).toBe(80);
  });

  it("have a closed PDF only for its drawings", () => {
    expect(documentsOf([guide], [drawing("a", LEASE)]).at(-1)).toMatchObject({ key: "file:1", name: "lease.pdf", tag: "NOT OPEN", gone: true, pdfId: null });
    expect(documentsOf([guide, lease], [drawing("a", LEASE)]).at(-1)).toMatchObject({ tag: "PDF", gone: false, pdfId: "pdf-1" });
    expect(documentsOf([guide], [drawing("old", null)])).toHaveLength(2);
  });

  it("stay where they are when one closes or opens again", () => {
    expect(keepOrder(["web", "file:1", "file:2"], ["web", "file:2", "file:1", "file:3"])).toEqual(["web", "file:1", "file:2", "file:3"]);
    expect(keepOrder(["web", "file:1"], ["web"])).toEqual(["web"]);
  });
});

describe("the drawings", () => {
  it("stand under their document, the newest first; an old one under the web page", () => {
    const list = rows([drawing("old", null), drawing("a"), drawing("g", GUIDE), drawing("b")], { expanded: ["web", "sample:guide"] });
    expect(keys(list)).toEqual(["web", "b", "a", "old", "sample:guide", "g"]);
    expect(list.map((row) => row.y)).toEqual([0, 40, 74, 108, 142, 182]);
  });

  it("are folded away with their document, which still counts them", () => {
    const list = rows([drawing("a"), drawing("g", GUIDE)], { expanded: [] });
    expect(list.map((row) => row.kind === "document" && row.count)).toEqual([1, 1]);
  });

  it("are the newest three of more than four, with the open one, until all are asked for", () => {
    expect(keys(rows(many(4)))).toEqual(["web", "d4", "d3", "d2", "d1", "sample:guide"]);
    const list = rows(many(20), { openId: "d2" });
    expect(keys(list)).toEqual(["web", "d20", "d19", "d18", "d2", "web+", "sample:guide"]);
    expect(list.find((row) => row.kind === "more")).toMatchObject({ left: 16 });
    const whole = rows(many(20), { all: ["web"] });
    expect(whole).toHaveLength(23);
    expect(whole.find((row) => row.kind === "more")).toMatchObject({ left: 0 });
  });

  it("deleted ones keep their place until they are forgotten", () => {
    const [a, b, c, d] = many(4) as [Drawing, Drawing, Drawing, Drawing];
    // d4, then d3, then d2 are deleted
    const dead: DeadDrawing[] = [{ drawing: d, after: null }, { drawing: c, after: "d4" }, { drawing: b, after: "d3" }];
    expect(keys(rows([a], { dead }))).toEqual(["web", "d4", "d3", "d2", "d1", "sample:guide"]);
    expect(keys(rows([a], { dead: forgetDead(dead, "d3") }))).toEqual(["web", "d4", "d2", "d1", "sample:guide"]);
    expect(keys(rows([a], { dead: forgetDead(forgetDead(dead, "d4"), "d3") }))).toEqual(["web", "d2", "d1", "sample:guide"]);
    // brought back: one row, a live one
    expect(rows([a, b], { dead: [{ drawing: b, after: null }] }).filter((row) => row.key === "d2")).toMatchObject([{ dead: false }]);
    expect(rows([a], { dead })[0]).toMatchObject({ count: 1 });
  });

  it("a deleted one shows its Undo even beyond the newest three, and keeps its closed PDF in the list", () => {
    const list = many(10);
    expect(keys(rows(list.slice(1), { dead: [{ drawing: list[0]!, after: "d2" }] }))).toContain("d1");
    expect(keys(rows([], { dead: [{ drawing: drawing("a", LEASE), after: null }], expanded: ["file:1"] }))).toEqual(["web", "sample:guide", "file:1", "a"]);
  });

  it("the open one is marked, or its document while they are folded away", () => {
    expect(openRow(rows(many(2)), "d1", "web")?.key).toBe("d1");
    expect(openRow(rows(many(2), { expanded: [] }), "d1", "web")?.key).toBe("web");
    expect(openRow(rows(many(2)), null, "sample:guide")?.key).toBe("sample:guide");
  });
});

describe("rows on their way out", () => {
  const before = rows(many(3));
  const folded = rows(many(3), { expanded: [] });

  it("stand where they stood", () => {
    const leaving = leavingRows(before, folded, []);
    expect(withLeaving(folded, leaving).map(({ row, leaving: out }) => [row.key, out])).toEqual([
      ["web", false],
      ["d3", true],
      ["d2", true],
      ["d1", true],
      ["sample:guide", false],
    ]);
  });

  it("are not drawn twice when they come back, or leave again", () => {
    const leaving = leavingRows(before, folded, []);
    expect(leavingRows(folded, before, leaving)).toEqual([]);
    expect(leavingRows(before, folded, leaving)).toHaveLength(3);
  });
});

describe("when a drawing was changed", () => {
  const now = new Date(2026, 11, 23, 14, 30).getTime();
  it.each([
    [now - 20_000, "now"],
    [new Date(2026, 11, 23, 9, 5).getTime(), "09:05"],
    [new Date(2026, 11, 22, 23, 59).getTime(), "Tue"],
    [new Date(2026, 11, 17, 1).getTime(), "Thu"],
    [new Date(2026, 11, 16, 23).getTime(), "16 Dec"],
    [new Date(2025, 11, 9).getTime(), "Dec 2025"],
    [0, ""],
  ])("%i is %s", (time, label) => expect(whenLabel(time, now)).toBe(label));
});

describe("the name of new marks", () => {
  const over = (text: string | undefined) => [{ shape: { id: "a", type: "rect", text } as unknown as DrawShape }];
  it.each([
    ["the deposit equals two months of rent", "The deposit equals two"],
    ["core. You draw shapes and highlight text", "You draw shapes"],
    ["Late payment\n  bears interest, at four per cent", "Late payment bears interest"],
    ["", "Drawing 7"],
    [undefined, "Drawing 7"],
    ["a", "Drawing 7"],
  ])("%j: %s", (text, name) => expect(nameFor(over(text), 7)).toBe(name));
  it("has a number without marks", () => expect(nameFor([], 1)).toBe("Drawing 1"));
});
