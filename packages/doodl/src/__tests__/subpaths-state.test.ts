/**
 * `@n-uf/doodl/state`: property test 9 of the v2 architecture council. What any version 1 release saved is
 * read without loss, and what version 2 writes is read back as it was.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import type { AnyShapeDef, BaseShape, MigrateOptions, SerializedDocument } from "../contracts";
import { createDocument, createSchema, extendBehavior } from "../entries/index";
import { migrateV1Shapes, migrateV1State, parseState, repairState, serializeState, STATE_VERSION, validateShapes } from "../entries/state";

// The shapes' own definitions are another slice's. These only judge the fields, as the real ones have to.
type Raw = Readonly<Record<string, unknown>>;
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isAngle = (value: unknown): boolean => value === undefined || (isNumber(value) && value > -Math.PI && value <= Math.PI);
const areNumbers = (raw: Raw, ...keys: string[]): boolean => keys.every((key) => isNumber(raw[key]));
const FIELDS: Record<string, (raw: Raw) => boolean> = {
  rect: (raw) => areNumbers(raw, "x", "y", "width", "height") && isAngle(raw.rotation),
  ellipse: (raw) => areNumbers(raw, "cx", "cy", "rx", "ry") && isAngle(raw.rotation),
  polygon: (raw) => (raw.points as Raw[]).every((point) => areNumbers(point, "x", "y")),
  freehand: (raw) => (raw.points as Raw[]).every((point) => areNumbers(point, "x", "y")) && typeof raw.closed === "boolean",
  text: (raw) => typeof raw.text === "string" && areNumbers(raw, "x", "y", "fontSize") && typeof raw.fontFamily === "string" && isAngle(raw.rotation),
  "text-markup": (raw) => typeof raw.text === "string" && raw.kind === "highlight" && (raw.rects as Raw[]).every((rect) => areNumbers(rect, "x", "y", "width", "height")),
};
const schema = createSchema(
  Object.entries(FIELDS).map(([type, isValid]) => ({ type, validate: (raw: unknown): raw is BaseShape => isValid(raw as Raw) }) as unknown as AnyShapeDef)
);

const STYLE = { stroke: "#f00", strokeWidth: 2 };
const json = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
/** Loads the state into a document and saves it. */
const resave = (state: SerializedDocument): SerializedDocument => serializeState(createDocument({ schema, pages: state.pages }), { metadata: state.metadata });
const shapesOf = (state: SerializedDocument): readonly BaseShape[] => state.pages.flatMap((page) => page.shapes);

const fixtures = path.resolve(import.meta.dirname, "../../__fixtures__");
const saved = ["formats", "golden"].flatMap((folder) => {
  const dir = path.join(fixtures, folder, "doodl.state");
  return readdirSync(dir).map((name) => ({ name: `${folder}/${name}`, text: readFileSync(path.join(dir, name), "utf8") }));
});

// =============================================================================
// Version 1 files, as they come
// =============================================================================

/** (`+ 0`: JSON has no negative zero) */
const anyNumber = fc.double({ min: -1e6, max: 1e6, noNaN: true }).map((value) => value + 0);
const anyPoints = fc.array(fc.record({ x: anyNumber, y: anyNumber }), { maxLength: 5 });
const anyDegrees = fc.oneof(anyNumber, fc.integer({ min: -8, max: 8 }).map((n) => n * 90), fc.constantFrom(-12.5, 0, 359.999, 180.0000001));
const optional = <T>(arbitrary: fc.Arbitrary<T>): fc.Arbitrary<T | undefined> => fc.option(arbitrary, { nil: undefined });
const anyShared = fc.record({
  style: fc.record({ fill: fc.string(), strokeWidth: fc.nat(), strokeDash: fc.array(fc.nat()) }, { requiredKeys: [] }),
  behavior: optional(fc.constantFrom("interactive", "anchored", "pinned", "staged", "backdrop", extendBehavior("pinned", { zOrder: 7 }))),
  pageId: optional(fc.constantFrom("p1", "p2", "")),
  /** A field nobody knows. */
  hostField: optional(fc.jsonValue()),
});
const anyGeometry = fc.oneof(
  fc.record({ type: fc.constant("rect"), x: anyNumber, y: anyNumber, width: anyNumber, height: anyNumber, rotation: optional(anyDegrees) }),
  fc.record({ type: fc.constant("ellipse"), cx: anyNumber, cy: anyNumber, rx: anyNumber, ry: anyNumber, rotation: optional(anyDegrees) }),
  fc.record({ type: fc.constant("text"), text: fc.string(), x: anyNumber, y: anyNumber, fontSize: fc.integer({ min: 1, max: 99 }), fontFamily: fc.constant("serif"), rotation: optional(anyDegrees) }),
  fc.record({ type: fc.constant("polygon"), points: anyPoints }),
  fc.record({ type: fc.constant("freehand"), points: anyPoints, closed: fc.boolean(), pathMode: optional(fc.constant("linear")) }),
  fc.record({
    type: fc.constant("text-highlight"),
    text: fc.string(),
    rects: fc.array(fc.record({ x: anyNumber, y: anyNumber, width: anyNumber, height: anyNumber }), { maxLength: 3 }),
    anchor: optional(fc.record({ containerId: fc.string(), startOffset: fc.nat(), endOffset: fc.nat() })),
  })
);
const anyValid = fc.tuple(anyGeometry, anyShared).map(([geometry, shared]) => ({ kind: "valid" as const, raw: { ...geometry, ...shared } as Raw }));
const anyRegion = anyShared.map((shared) => ({ kind: "region" as const, raw: { type: "region", rects: [{ x: 1, y: 2, width: 3, height: 4 }], metadata: { kind: "email" }, ...shared } as Raw }));
const anyBroken = fc
  .oneof(
    fc.constantFrom<unknown[]>(null, 7, "rect", [], {}, { id: "x" }, { type: "rect" }, { type: "polygon", style: {} }, { type: "polygon", points: 5, style: {} }),
    fc.record({ type: fc.constantFrom("rect", "text", "__proto__", "constructor"), style: fc.constantFrom({}, null, "red"), x: fc.constantFrom("1", null), rotation: fc.constantFrom("a", null, 7) })
  )
  .map((raw) => ({ kind: "broken" as const, raw: raw as unknown }));

const anyList = fc
  .array(fc.oneof({ weight: 6, arbitrary: anyValid }, { weight: 1, arbitrary: anyRegion }, { weight: 2, arbitrary: anyBroken }), { maxLength: 14 })
  .map((entries) =>
    entries.map(({ kind, raw }, i) => ({ kind, raw: json(kind === "broken" ? raw : { ...(raw as Raw), id: `shape-${String(i).padStart(3, "0")}` }) }))
  );
/** How a list was saved: with the envelope, by releases before it, by hand, or as nothing but the list. */
const anyWrap = fc.constantFrom<((shapes: readonly unknown[]) => { readonly file: unknown; readonly metadata?: Raw })[]>(
  (shapes) => ({ file: { format: "doodl.state", version: 1, shapeVersion: 1, shapes, metadata: { source: "test" }, space: "kept by v1" }, metadata: { source: "test" } }),
  (shapes) => ({ file: { version: 1, shapes, metadata: { source: "old" } }, metadata: { source: "old" } }),
  (shapes) => ({ file: { shapes } }),
  (shapes) => ({ file: shapes })
);

/** What a version 1 shape is in version 2, but for its angle. */
const expected = ({ pageId: _page, rotation: _rotation, ...shape }: Raw): Raw =>
  shape.type === "text-highlight" ? { ...shape, type: "text-markup", kind: "highlight" } : shape;

describe("property 9: a version 1 file is read without loss, and a saved document comes back as it was", () => {
  it("whatever shapes it has, and however it was saved", async () => {
    await fc.assert(
      fc.property(anyList, anyWrap, fc.boolean(), (entries, wrap, isText) => {
        const { file, metadata } = wrap(entries.map(({ raw }) => raw));
        const before = JSON.stringify(file);
        const { state, sourceVersion, dropped } = parseState(isText ? before : file, schema);
        expect(JSON.stringify(file)).toBe(before);
        expect(sourceVersion).toBe(1);
        expect(state).toMatchObject({ format: "doodl.state", version: 2 });
        expect(state.metadata).toEqual(metadata);

        // each valid shape is there, on its page and in its place, and the rest is reported
        const byPage = new Map<string, Raw[]>();
        for (const { kind, raw } of entries) {
          if (kind !== "valid") continue;
          const pageId = ((raw as Raw).pageId as string) || "main";
          byPage.set(pageId, [...(byPage.get(pageId) ?? []), raw as Raw]);
        }
        const isLeft = ({ kind }: { kind: string }): boolean => kind !== "valid";
        expect(dropped.map(({ index }) => index).sort((a, b) => a - b)).toEqual(entries.flatMap((entry, i) => (isLeft(entry) ? [i] : [])));
        for (const { index, raw } of dropped) expect(raw).toEqual(entries[index]!.raw);
        for (const { id, shapes } of state.pages) {
          const sources = byPage.get(id) ?? [];
          expect(shapes).toHaveLength(sources.length);
          shapes.forEach((shape, i) => {
            const { rotation, ...rest } = shape as unknown as Raw;
            expect(rest).toEqual(expected(sources[i]!));
            const degrees = sources[i]!.rotation as number | undefined;
            expect(typeof rotation).toBe(typeof degrees);
            if (degrees === undefined) return;
            expect(isAngle(rotation)).toBe(true);
            // the same direction, by an own reckoning
            const turned = (degrees * Math.PI) / 180;
            expect(Math.cos(rotation as number)).toBeCloseTo(Math.cos(turned), 6);
            expect(Math.sin(rotation as number)).toBeCloseTo(Math.sin(turned), 6);
          });
          byPage.delete(id);
        }
        expect([...byPage.keys()]).toEqual([]);

        // saved, read and saved again: the same text
        const first = resave(state);
        const text = JSON.stringify(first);
        const again = parseState(text, schema);
        expect(again).toEqual({ state: json(first), sourceVersion: 2, dropped: [] });
        expect(JSON.stringify(resave(again.state))).toBe(text);
        // and nothing is lost but what is not to be saved
        const persisted = shapesOf(state).filter(({ behavior }) => behavior !== "staged" && behavior !== "backdrop");
        expect(new Set(shapesOf(first))).toEqual(new Set(persisted));
      }),
      { numRuns: 500 }
    );
  });

  it("repairs as it parses, and never throws, whatever it is given", async () => {
    const anyJunk = fc.oneof(
      fc.anything(),
      fc.json(),
      fc.record({ format: fc.anything(), version: fc.anything(), shapes: fc.anything(), pages: fc.oneof(fc.anything(), fc.array(fc.oneof(fc.anything(), fc.record({ id: fc.constantFrom("a", "a-2", 1, undefined), size: fc.anything(), shapes: fc.oneof(fc.anything(), anyList.map((list) => list.map(({ raw }) => raw))) })))) }, { requiredKeys: [] })
    );
    await fc.assert(
      fc.property(fc.oneof(anyJunk, fc.tuple(anyList, anyWrap).map(([entries, wrap]) => wrap(entries.map(({ raw }) => raw)).file)), (input) => {
        const repaired = repairState(input, schema);
        expect(repaired.state).toMatchObject({ format: "doodl.state", version: 2 });
        const ids = repaired.state.pages.map(({ id }) => id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const shape of shapesOf(repaired.state)) expect(schema.validate(shape)).toBe(true);
        // what it gives can be loaded, and saved, and read strictly
        expect(parseState(JSON.stringify(resave(repaired.state)), schema).dropped).toEqual([]);
        let parsed;
        try {
          parsed = parseState(input, schema);
        } catch (error) {
          expect((error as Error).message).toMatch(/^doodl: /);
          return;
        }
        // (a shape without an id gets a new one each time)
        const withoutIds = (value: unknown): unknown => JSON.parse(JSON.stringify(value).replace(/"id":"[0-9a-z]{21}"/g, '"id":"new"'));
        expect(withoutIds(repaired)).toEqual(withoutIds(parsed));
      }),
      { numRuns: 1000 }
    );
  });
});

describe("files of the releases", () => {
  it.each(saved)("$name", ({ text }) => {
    const file = JSON.parse(text) as { readonly shapes: readonly Raw[]; readonly metadata?: Raw };
    const { state, dropped, sourceVersion } = parseState(text, schema);
    expect(sourceVersion).toBe(1);
    expect(dropped.map(({ raw }) => (raw as Raw).type)).toEqual(file.shapes.flatMap(({ type }) => (type === "region" ? [type] : [])));
    expect(state.metadata).toEqual(file.metadata);
    expect(state.pages.map(({ id }) => id)).toEqual(["main"]);
    const withoutAngle = ({ rotation: _, ...shape }: Raw): Raw => shape;
    expect((shapesOf(state) as unknown as Raw[]).map(withoutAngle)).toEqual(file.shapes.filter(({ type }) => type !== "region").map(expected));
    expect(JSON.stringify(resave(parseState(resave(state), schema).state))).toBe(JSON.stringify(resave(state)));
  });

  it("are all there", () => {
    expect(saved.length).toBeGreaterThanOrEqual(7);
  });
});

describe("migrateV1Shapes", () => {
  const rotated = (type: string, rotation: number) => (migrateV1Shapes([{ id: "a", type, rotation }])[0] as unknown as Raw).rotation;

  it.each([
    [0, 0],
    [90, Math.PI / 2],
    [180, Math.PI],
    [-180, Math.PI],
    [540, Math.PI],
    [270, -Math.PI / 2],
    [-90, -Math.PI / 2],
    [360, 0],
    [-360, 0],
    [-12.5, (-12.5 * Math.PI) / 180],
  ])("%s degrees are %s radians, on a rect, an ellipse and a text", (degrees, radians) => {
    for (const type of ["rect", "ellipse", "text"]) {
      const angle = rotated(type, degrees);
      expect(angle).toBeCloseTo(radians, 14);
      expect(Object.is(angle, -0)).toBe(false);
    }
  });

  it("leaves a rotation that is none, or is not one of a turned shape", () => {
    expect([rotated("polygon", 90), rotated("rect", "90" as never), rotated("rect", null as never)]).toEqual([90, "90", null]);
  });

  it("fills in what version 1 filled in, and no coordinate", () => {
    const [freehand, text, highlight, rect] = migrateV1Shapes([
      { type: "freehand", points: [] },
      { id: "", type: "text", text: "x" },
      { id: "h", type: "text-highlight", rects: [] },
      { id: "r", type: "rect" },
    ]);
    expect(freehand).toMatchObject({ closed: false, id: expect.stringMatching(/./) as unknown });
    expect(text).toMatchObject({ fontSize: 16, fontFamily: "sans-serif", id: expect.stringMatching(/./) as unknown });
    expect(highlight).toEqual({ id: "h", type: "text-markup", kind: "highlight", rects: [], text: "" });
    expect(rect).toEqual({ id: "r", type: "rect" });
  });

  it("gives a shape that needs no change as it is, with the page it names", () => {
    const shape = { id: "a", type: "polygon", points: [], pageId: "p2", style: STYLE };
    expect(migrateV1Shapes([shape])[0]).toBe(shape);
  });

  it("asks for a type version 2 does not have, and only for that", () => {
    const region = { id: "r", type: "region", rects: [{ x: 1, y: 2, width: 3, height: 4 }], style: STYLE };
    const other = { id: "o", type: "stamp" };
    const known = [{ id: "a", type: "rect" }, { id: "b", type: "line" }, { id: "c", type: "text-markup" }, { id: "d" }, null];
    const convertUnknown = vi.fn((raw: Raw): BaseShape | null =>
      raw.type === "region" ? ({ type: "rect", style: raw.style, ...(raw.rects as object[])[0] } as unknown as BaseShape) : null
    );
    expect(migrateV1Shapes([region, other, ...known], { convertUnknown })).toEqual([
      { id: expect.stringMatching(/./) as unknown, type: "rect", x: 1, y: 2, width: 3, height: 4, style: STYLE },
      ...known,
    ]);
    expect(convertUnknown.mock.calls).toEqual([[region], [other]]);
    expect(migrateV1Shapes([region, other])).toEqual([region, other]);
  });
});

describe("migrateV1State", () => {
  it("puts the shapes on the pages they name, the rest on one page", () => {
    const shapes = [{ id: "a", type: "polygon", pageId: "p2" }, { id: "b", type: "rect", rotation: 90 }, { id: "c", type: "polygon", pageId: "p2" }];
    expect(migrateV1State({ version: 1, shapes, metadata: { pageIndex: 3 } }, { pageId: "scan" })).toEqual({
      format: "doodl.state",
      version: 2,
      pages: [
        { id: "p2", shapes: [{ id: "a", type: "polygon" }, { id: "c", type: "polygon" }] },
        { id: "scan", shapes: [{ id: "b", type: "rect", rotation: Math.PI / 2 }] },
      ],
      metadata: { pageIndex: 3 },
    });
    expect(migrateV1State(shapes.slice(0, 1)).pages).toEqual([{ id: "p2", shapes: [{ id: "a", type: "polygon" }] }]);
    expect(migrateV1State({ shapes: [] }).pages).toEqual([{ id: "main", shapes: [] }]);
  });

  it("refuses what is not of version 1", () => {
    for (const input of [null, "x", {}, { version: 2, pages: [] }, { version: 1, shapes: {} }, { format: "other", shapes: [] }]) {
      expect(() => migrateV1State(input)).toThrow(/^doodl: /);
    }
  });
});

describe("serializeState", () => {
  const rect = (id: string, fields: object = {}): BaseShape => ({ id, type: "rect", x: 0, y: 0, width: 1, height: 1, style: STYLE, ...fields }) as BaseShape;

  it("writes the pages in their order, sizes that are known, and the shapes that are to be saved in paint order", () => {
    const doc = createDocument({
      schema,
      pages: [
        { id: "p2", size: { width: 10, height: 20 }, shapes: [rect("a"), rect("guide", { behavior: "backdrop" }), rect("draft", { behavior: "staged" }), rect("ref", { behavior: "anchored" }), rect("help", { behavior: "transient" })] },
        { id: "p1" },
      ],
    });
    doc.ephemeral.set({ actorId: "local", pageId: "p1", kind: "draw", shapes: [rect("preview")] });
    const state = serializeState(doc);
    expect(state).toEqual({
      format: "doodl.state",
      version: 2,
      pages: [
        { id: "p2", size: { width: 10, height: 20 }, shapes: [rect("ref", { behavior: "anchored" }), rect("a")] },
        { id: "p1", shapes: [] },
      ],
    });
    expect(Object.keys(state)).toEqual(["format", "version", "pages"]);
    expect(serializeState(doc, { metadata: { by: "me" } }).metadata).toEqual({ by: "me" });
    expect(STATE_VERSION).toBe(2);
  });

  it("writes hidden and locked shapes, groups and the host's data as they are", () => {
    const shape = rect("a", { hidden: true, locked: true, groupId: "g", meta: { note: [1, { deep: true }] } });
    const state = parseState(JSON.stringify(serializeState(createDocument({ schema, pages: [{ id: "main", shapes: [shape] }] }))), schema).state;
    expect(state.pages[0]!.shapes).toEqual([shape]);
  });
});

describe("parseState", () => {
  const page = (id: unknown, fields: object = {}) => ({ id, shapes: [], ...fields });
  const v2 = (fields: object): object => ({ format: "doodl.state", version: 2, pages: [], ...fields });

  it.each([
    ["no JSON", "{", /not JSON/],
    ["no object", "7", /not a saved drawing/],
    ["another format", { format: "x", version: 1, shapes: [] }, /format is "x"/],
    ["a newer version", v2({ version: 3 }), /newer version/],
    ["newer shapes", { version: 1, shapeVersion: 2, shapes: [] }, /newer version/],
    ["a version that is none", { version: 1.5, shapes: [] }, /no version 1.5/],
    ["no shapes", { version: 1 }, /no list of shapes/],
    ["no pages", v2({ pages: {} }), /no list of pages/],
    ["a page without an id", v2({ pages: [page("a"), page(undefined)] }), /page 2 .* damaged/],
    ["a page that is there twice", v2({ pages: [page("a"), page("a")] }), /page 2 .* damaged/],
    ["a page without shapes", v2({ pages: [page("a", { shapes: null })] }), /page 1 .* damaged/],
    ["a size that is none", v2({ pages: [page("a", { size: { width: "1" } })] }), /page 1 .* damaged/],
  ])("refuses %s; repairState does not", (_, input, message) => {
    expect(() => parseState(input, schema)).toThrow(message);
    expect(() => repairState(input, schema)).not.toThrow();
  });

  it("drops a second shape with an id that is there, on whatever page, since a document keeps one", () => {
    const shape = (x: number) => ({ id: "a", type: "rect", x, y: 0, width: 1, height: 1, style: {} });
    const { state, dropped } = parseState(v2({ pages: [page("p1", { shapes: [shape(1)] }), page("p2", { shapes: [shape(2)] })] }), schema);
    expect(state.pages.map(({ shapes }) => shapes.length)).toEqual([1, 0]);
    expect(dropped).toEqual([{ pageId: "p2", index: 0, raw: shape(2) }]);
  });

  it("converts a legacy type, and reports what the host's answer is not valid for", () => {
    const region = (id: string) => ({ id, type: "region", rects: [{ x: 1, y: 2, width: 3, height: 4 }], style: {} });
    const options: MigrateOptions = {
      pageId: "scan",
      convertUnknown: (raw) => (raw.id === "out" ? null : ({ id: raw.id, type: "rect", style: {}, ...(raw.id === "bad" ? {} : (raw.rects as object[])[0]) } as BaseShape)),
    };
    const { state, dropped } = parseState([region("out"), region("bad"), region("good")], schema, options);
    expect(state.pages).toEqual([{ id: "scan", shapes: [{ id: "good", type: "rect", x: 1, y: 2, width: 3, height: 4, style: {} }] }]);
    // (in the words of the file, at its place there)
    expect(dropped).toEqual([{ pageId: "scan", index: 1, raw: region("bad") }]);
  });

  it("does not ask for a type of a version 2 file, nor turn its angles", () => {
    const convertUnknown = vi.fn(() => null);
    const shape = { id: "a", type: "rect", x: 0, y: 0, width: 1, height: 1, rotation: 1.5, style: {} };
    const { state, dropped } = parseState(v2({ pages: [page("main", { shapes: [shape, { id: "b", type: "region", style: {} }] })] }), schema, { convertUnknown });
    expect(state.pages[0]!.shapes).toEqual([shape]);
    expect(dropped).toHaveLength(1);
    expect(convertUnknown).not.toHaveBeenCalled();
  });

  it("a host's error in convertUnknown is the host's; repairState goes on", () => {
    const region = { id: "r", type: "region", style: {} };
    const convertUnknown = (): never => {
      throw new Error("host");
    };
    expect(() => parseState([region], schema, { convertUnknown })).toThrow("host");
    expect(repairState([region], schema, { convertUnknown }).dropped).toEqual([{ pageId: "main", index: 0, raw: region }]);
  });
});

describe("repairState", () => {
  it("keeps the pages that can be read, gives each an id of its own, and reports the rest", () => {
    const shape = { id: "a", type: "rect", x: 0, y: 0, width: 1, height: 1, style: {} };
    const { state, dropped, sourceVersion } = repairState(
      { version: 9, pages: [{ id: "p", size: { width: 1 }, shapes: [shape, 7] }, { id: "p", shapes: [] }, { shapes: [] }, "junk", { id: "q", shapes: "none" }], metadata: [1] },
      schema
    );
    expect(sourceVersion).toBe(9);
    expect(state).toEqual({
      format: "doodl.state",
      version: 2,
      pages: [
        { id: "p", shapes: [shape] },
        { id: "p-2", shapes: [] },
        { id: "page-3", shapes: [] },
        { id: "page-4", shapes: [] },
        { id: "q", shapes: [] },
      ],
    });
    expect(dropped).toEqual([
      { pageId: "p", index: 1, raw: 7 },
      { pageId: "page-4", index: -1, raw: "junk" },
      { pageId: "q", index: -1, raw: { id: "q", shapes: "none" } },
    ]);
  });

  it("gives an empty page for what is nothing", () => {
    expect(repairState(undefined, schema)).toEqual({ state: { format: "doodl.state", version: 2, pages: [{ id: "main", shapes: [] }] }, sourceVersion: 0, dropped: [] });
    expect(repairState("{", schema, { pageId: "p" })).toMatchObject({ state: { pages: [{ id: "p" }] }, dropped: [{ pageId: "p", index: -1, raw: "{" }] });
  });

  it("takes the shapes of a version 1 file where a host put a `pages` of its own beside them", () => {
    // (a file that names no version is one of version 1, for `parseState` too)
    const unnamed = { pages: [], shapes: [{ id: "a", type: "polygon", points: [], style: {} }] };
    expect(repairState(unnamed, schema)).toEqual(parseState(unnamed, schema));
    expect(repairState(unnamed, schema)).toMatchObject({ sourceVersion: 1, state: { pages: [{ id: "main", shapes: [{ id: "a" }] }] } });
    const { state, sourceVersion } = repairState({ version: 1, pages: ["host"], shapes: [{ id: "a", type: "polygon", points: [], style: {} }] }, schema);
    expect([sourceVersion, state.pages.length, shapesOf(state).length]).toEqual([1, 1, 1]);
  });
});

describe("validateShapes", () => {
  it("sorts a list, also where a definition does not expect what it gets", () => {
    const good = { id: "a", type: "polygon", points: [], style: {} };
    const throwing = { id: "b", type: "polygon", style: {} };
    expect(validateShapes([good, throwing, good, null], schema)).toEqual({
      shapes: [good],
      dropped: [{ index: 1, raw: throwing }, { index: 2, raw: good }, { index: 3, raw: null }],
    });
  });
});
