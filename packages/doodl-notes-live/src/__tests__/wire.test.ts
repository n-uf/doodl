/** What of another browser's word comes in, field by field, and how small a gesture is when it goes out. */

import type { PeerEphemeral, ViewportState } from "@n-uf/doodl-notes";
import { describe, expect, it } from "vitest";
import { MAX_DRAFT_CHARS, MAX_POINTS, MAX_WORDS_CHARS, SENT_POINTS, packDraft, packGesture, packView, readDraft, readGesture, readView } from "../wire";

const stroke = (points: number, more: object = {}) => ({ id: "s", type: "freehand", style: { stroke: "#e5484d", strokeWidth: 3 }, points: Array.from({ length: points }, (_, at) => ({ x: at + 0.123456, y: 2 })), closed: false, ...more });
const gesture = (more: object = {}) => ({ kind: "draw", tool: "freehand", noteIds: [], anchor: { selector: "#one", width: 200, height: 100 }, shapes: [stroke(3)], cursor: { x: 1, y: 2 }, ...more });
const shapeOf = (shape: unknown): Record<string, unknown> | undefined => readGesture(gesture({ shapes: [shape] }))?.shapes[0] as Record<string, unknown> | undefined;

describe("a gesture that comes in", () => {
  it("is read as it is when it is sound", () => {
    expect(readGesture(gesture())).toEqual(gesture());
    expect(readGesture(gesture({ shapes: [] }))).toEqual(gesture({ shapes: [] }));
    for (const shape of [
      { id: "r", type: "rect", style: {}, x: 1, y: 2, width: 3, height: 4, rotation: 5 },
      { id: "e", type: "ellipse", style: { fill: "none", fillOpacity: 0.5 }, cx: 1, cy: 2, rx: 3, ry: 4 },
      { id: "l", type: "line", style: { strokeDash: [1, 2] }, start: { x: 0, y: 0 }, end: { x: 5, y: 5 }, endHead: "arrow" },
    ]) expect(shapeOf(shape)).toEqual(shape);
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["a text", "draw"],
    ["a list", [gesture()]],
    ["another kind", gesture({ kind: "erase" })],
    ["a tool that is no word", gesture({ tool: "<b>" })],
    ["a tool with a name of the language", gesture({ tool: "__proto__" })],
    ["no anchor", gesture({ anchor: undefined })],
    ["a selector that is none", gesture({ anchor: { selector: 5, width: 1, height: 1 } })],
    ["a selector without end", gesture({ anchor: { selector: "a".repeat(1001), width: 1, height: 1 } })],
    ["an anchor of no size", gesture({ anchor: { selector: "a", width: 0, height: 1 } })],
    ["an anchor of any size", gesture({ anchor: { selector: "a", width: Infinity, height: 1 } })],
    ["no list of shapes", gesture({ shapes: { length: 1 } })],
    ["too many shapes", gesture({ shapes: Array.from({ length: 51 }, () => stroke(1)) })],
    ["too many points", gesture({ shapes: [stroke(MAX_POINTS), stroke(1)] })],
    ["too many notes", gesture({ noteIds: Array.from({ length: 51 }, () => "n") })],
    ["a note's id that is none", gesture({ noteIds: [{}] })],
    ["a shape that is none", gesture({ shapes: [null] })],
    ["a shape of no known type", gesture({ shapes: [{ ...stroke(1), type: "image" }] })],
    ["nothing to see", gesture({ shapes: [], cursor: { x: NaN, y: 1 } })],
    ["fields it only inherits", Object.create(gesture())],
  ])("is left out when it is %s", (_what, raw) => {
    expect(readGesture(raw)).toBeUndefined();
  });

  it("brings no field that is not known, no number that is none and no colour that is more than one", () => {
    const shape = shapeOf(stroke(1, { src: "https://evil.test", hidden: true, meta: {}, rotation: Infinity, style: { stroke: "url(https://evil.test)", fill: "red;background:url(x)", strokeWidth: 1e9, blendMode: "evil", shadow: { color: "red" } } }));
    expect(shape).toEqual({ id: "s", type: "freehand", style: { stroke: "#687076", fill: "none" }, points: [{ x: 0.123456, y: 2 }], closed: false });
    expect(Object.keys(readGesture(gesture({ label: "<b>", color: "red", peerId: "ann" }))!).sort()).toEqual(["anchor", "cursor", "kind", "noteIds", "shapes", "tool"]);
    expect(shapeOf(stroke(3, { pressures: [1] }))).not.toHaveProperty("pressures");
  });

  it("has a few plain words with it at most", () => {
    const words = readGesture(gesture({ words: `a\n\u202e<img src=x>${"b".repeat(500)}` }))!.words!;
    expect(words).toHaveLength(MAX_WORDS_CHARS);
    expect(words.startsWith("a <img src=x>b")).toBe(true);
    expect(readGesture(gesture({ words: { toString: "x" } }))).not.toHaveProperty("words");
  });
});

describe("a gesture that goes out", () => {
  const long = (points: number, more: object = {}): PeerEphemeral => gesture({ color: "#e5484d", shapes: [stroke(points, more)] }) as unknown as PeerEphemeral;

  it("has numbers to a tenth of a pixel, and says no colour of its own", () => {
    const sent = packGesture(long(2), "Words")!;
    expect(sent).toMatchObject({ words: "Words", shapes: [{ points: [{ x: 0.12, y: 2 }, { x: 1.1, y: 2 }] }] });
    expect(sent).not.toHaveProperty("color");
  });

  it("has a limit however long the stroke is, and keeps its two ends", () => {
    const sent = packGesture(long(50_000, { pressures: Array.from({ length: 50_000 }, () => 0.5) }))!;
    const { points, pressures } = sent.shapes[0] as unknown as { points: { x: number }[]; pressures: number[] };
    expect([points.length, pressures.length]).toEqual([SENT_POINTS, SENT_POINTS]);
    expect([points[0]!.x, points.at(-1)!.x]).toEqual([0.12, 49_999.1]);
    expect(JSON.stringify(sent).length).toBeLessThan(10_000);
    // (What goes out comes in.)
    expect(readGesture(JSON.parse(JSON.stringify(sent)))).toEqual(sent);
    const many = packGesture(gesture({ shapes: Array.from({ length: 50 }, () => stroke(1000)) }) as unknown as PeerEphemeral)!;
    expect(many.shapes).toHaveLength(50);
  });
});

describe("what is typed", () => {
  it("is read, with a limit", () => {
    expect(readDraft({ noteId: "n", text: "" })).toEqual({ noteId: "n", text: "" });
    expect(readDraft({ noteId: "n", text: "x".repeat(9999), author: "Host" })).toEqual({ noteId: "n", text: "x".repeat(MAX_DRAFT_CHARS) });
    expect(packDraft("n", "hello", "Words")).toEqual({ noteId: "n", text: "hello", words: "Words" });
    for (const raw of [undefined, null, 5, {}, { noteId: "n" }, { noteId: 5, text: "" }, { noteId: "n", text: {} }, { noteId: "n".repeat(201), text: "" }]) expect(readDraft(raw)).toBeUndefined();
  });
});

describe("what someone has on the screen", () => {
  const view = { width: 390, height: 800, scrollY: 100, centre: { selector: "#one", y: 0.5 }, disclosures: [{ selector: "#more", open: true }] };

  it("is read, and what does not read is left out", () => {
    expect(readView(view)).toEqual(view);
    expect(readView({ ...view, scrollY: -1, centre: { selector: "#one", y: 7 }, disclosures: [{ selector: "#more", open: "yes" }], hidden: ["n"] })).toEqual({ width: 390, height: 800, scrollY: 0 });
    expect(readView({ ...view, disclosures: Array.from({ length: 101 }, () => view.disclosures[0]) })).not.toHaveProperty("disclosures");
    for (const raw of [undefined, null, [], { ...view, width: 0 }, { ...view, height: "800" }, { ...view, width: NaN }]) expect(readView(raw)).toBeUndefined();
  });

  it("goes out without the ids of hidden notes, and as it can be read", () => {
    const state: ViewportState = { ...view, width: 390.4, dpr: 3, scrollX: 5, scrollY: -20.5, centre: { selector: "#one", y: 1.2 }, hidden: ["n"], disclosures: [...view.disclosures, { selector: "x".repeat(2000), open: true }] };
    expect(packView(state)).toEqual({ ...view, scrollY: 0, centre: { selector: "#one", y: 1 } });
  });
});
