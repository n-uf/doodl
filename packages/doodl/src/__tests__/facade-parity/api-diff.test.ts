/**
 * API diff against the published release 26.11.1.
 *
 * Rule of the engine ruling (n-uf/doodl#95, section 8.2, "none of these removes
 * a name"): nothing a 26.11.1 consumer can name or call may disappear or
 * narrow. `__fixtures__/api/doodl-26.11.1.d.ts` is `dist/index.d.ts` of the
 * published tarball (`npm pack @n-uf/doodl@26.11.1`, unchanged). `diffApi`
 * (api-diff.ts) reads it and today's `index.ts` in one TypeScript program and
 * reports every lost name, lost member and narrowed member.
 *
 * A difference a human has judged and accepts goes in `ACCEPTED` below, with the
 * reason; an entry that no longer matches anything fails the test (remove it).
 * Additions are not differences.
 *
 * Later stages run this unchanged: stage 6 (the engine swap) and stage 10 (the
 * public API) must keep it green. The 0b rewrite does not touch it.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, describe, expect, test } from "vitest";
import { type ApiProblem, diffApi, lastRun, PACKAGE_ROOT } from "./api-diff";

const OLD = path.join(PACKAGE_ROOT, "__fixtures__/api/doodl-26.11.1.d.ts");
const NEW = path.join(PACKAGE_ROOT, "index.ts");

/**
 * Judged differences: `at` is the problem's `Name` or `Name.member`. Empty today.
 * Format: `{ at: "Name.member", reason: "why this is accepted, with the decision" }`.
 */
const ACCEPTED: Array<{ at: string; reason: string }> = [];

const key = (p: ApiProblem): string => p.at;

describe("today's entry against @n-uf/doodl 26.11.1", () => {
  const problems = diffApi(OLD, NEW);
  const compared = { ...lastRun };
  const open = problems.filter((p) => !ACCEPTED.some((a) => a.at === key(p)));

  test("no name of 26.11.1 is lost, and no member is lost or narrowed", () => {
    expect(
      open.map((p) => `${p.kind}: ${p.at}: ${p.detail}`),
      "a name or member a 26.11.1 consumer used is gone or narrower; restore it, or add it to ACCEPTED with the decision that allows it"
    ).toEqual([]);
  });

  test("it compared the whole entry: every name of the old file and the members of its classes and interfaces", () => {
    // not a pin of the number: a floor, so an empty comparison cannot pass (26.11.1: 298 names, 448 members compared)
    expect(compared.names).toBeGreaterThan(280);
    expect(compared.members).toBeGreaterThan(400);
  });

  test("every exported interface and type alias, of 26.11.1 and of today's entry, has a direction in TYPE_FLOW", () => {
    // a new export without a row fails here: say who builds it (in), who gives it (out), or both
    expect(compared.unclassified, "add a row to TYPE_FLOW in api-diff.ts for each of these").toEqual([]);
    expect(compared.stale, "rows of TYPE_FLOW that name no export: remove them").toEqual([]);
    // (26.11.1 plus what develop added: 91 types)
    const { in: into, out, both } = compared.classified;
    expect(into + out + both).toBeGreaterThan(80);
    expect(into).toBeGreaterThan(0);
    expect(out).toBeGreaterThan(0);
    expect(both).toBeGreaterThan(0);
  });

  test("every ACCEPTED entry still matches a difference", () => {
    const stale = ACCEPTED.filter((a) => !problems.some((p) => key(p) === a.at));
    expect(stale.map((a) => a.at)).toEqual([]);
  });

  test("the fixture is the 26.11.1 entry: createDoodl, Doodl and the state functions are in it", () => {
    const text = fs.readFileSync(OLD, "utf8");
    expect(text.includes("declare function createDoodl(")).toBe(true);
    expect(text.includes("declare class Doodl")).toBe(true);
    expect(/\bserializeState\b/.test(text)).toBe(true);
    // 26.11.1 had none of what the unreleased work added
    expect(text.includes("minStrokePx")).toBe(false);
    expect(text.includes("keyboard?:")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// The diff itself: it must see what it is for, and let additions through.

// (each self-test builds a TypeScript program: 0.5 to 2 s, several times that on a loaded machine)
describe("diffApi sees a loss and lets an addition pass", { timeout: 60_000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "doodl-api-diff-"));
  // Nothing here waits, so the event loop would stand still from the first test to the last and the
  // runner would miss its own reports' answers ("Timeout calling onTaskUpdate" after 60 s): a turn between
  afterEach(() => new Promise<void>((resolve) => setImmediate(resolve)));
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  function run(before: string, after: string): ApiProblem[] {
    const id = Math.random().toString(36).slice(2);
    const oldFile = path.join(dir, `old-${id}.d.ts`);
    const newFile = path.join(dir, `new-${id}.ts`);
    fs.writeFileSync(oldFile, before);
    fs.writeFileSync(newFile, after);
    return diffApi(oldFile, newFile);
  }
  const lines = (p: ApiProblem[]): string[] => p.map((x) => `${x.kind}: ${x.at}`);

  const OLD_API = `
    export type BoundsPolicy = "a" | "b"; // a name with a row in TYPE_FLOW ("in"): a self-test names its types as the real ones
    export interface Options { scale?: number; mode: "x" | "y"; onDone?: (n: number) => void }
    export interface Shape { id: string; label: string | null; size: number }
    export declare class Thing {
      constructor(options?: Options);
      go(n: number, m?: number): boolean;
      read(): string;
      static make(): Thing;
    }
    export declare function run(a: string, b?: number): void;
    export declare const LIMIT: 5;
  `;

  test("identical API: nothing", () => {
    expect(run(OLD_API, OLD_API)).toEqual([]);
  });

  test("additions are fine: a name, an optional option, a member, an optional parameter, a value where nothing was returned, a new constant value", () => {
    const next = `
      export type BoundsPolicy = "a" | "b" | "c";
      export interface Options { scale?: number; mode: "x" | "y" | "z"; extra?: boolean; onDone?: (n: number) => void }
      export interface Shape { id: string; label: string | null; size: number; tag?: string }
      export declare class Thing {
        constructor(options?: Options, more?: boolean);
        go(n: number, m?: number, k?: string): boolean;
        read(): string;
        also(): void;
        static make(): Thing;
      }
      export declare function run(a: string, b?: number, c?: boolean): number;
      export declare const LIMIT: 6;
      export declare const NEW_ONE: number;
    `;
    expect(lines(run(OLD_API, next))).toEqual([]);
  });

  test("a lost name", () => {
    const next = OLD_API.replace("export declare function run(a: string, b?: number): void;", "");
    expect(lines(run(OLD_API, next))).toEqual(["lost name: run"]);
  });

  test("a name that stopped being a value or a type", () => {
    const next = OLD_API.replace("export declare class Thing", "export interface Thing").replace(/constructor\(options\?: Options\);/, "");
    expect(lines(run(OLD_API, next))).toContain("lost name: Thing");
    const typeOnly = OLD_API.replace('export type BoundsPolicy = "a" | "b";', 'export declare const BoundsPolicy: "a";');
    expect(lines(run(OLD_API, typeOnly))).toContain("lost name: BoundsPolicy");
  });

  test("a lost member: of an interface, of a class, a static", () => {
    const next = OLD_API.replace("size: number }", "}")
      .replace("read(): string;", "")
      .replace("static make(): Thing;", "");
    expect(lines(run(OLD_API, next))).toEqual(["lost member: Shape.size", "lost member: Thing.read", "lost member: Thing.make"]);
  });

  test("an option that became required, or takes less", () => {
    const required = OLD_API.replace("scale?: number;", "scale: number;");
    expect(lines(run(OLD_API, required))).toEqual(["narrowed member: Options.scale"]);
    const narrower = OLD_API.replace('mode: "x" | "y"', 'mode: "x"');
    expect(lines(run(OLD_API, narrower))).toEqual(["narrowed member: Options.mode"]);
  });

  test("a member a reader relied on became optional, or gives something else", () => {
    const optional = OLD_API.replace("size: number }", "size?: number }");
    expect(lines(run(OLD_API, optional))).toEqual(["narrowed member: Shape.size"]);
    const wider = OLD_API.replace("size: number }", "size: number | string }");
    expect(lines(run(OLD_API, wider))).toEqual(["narrowed member: Shape.size"]);
  });

  test("a method or function that needs more, takes narrower, or returns something else", () => {
    const more = OLD_API.replace("go(n: number, m?: number): boolean;", "go(n: number, m: number): boolean;");
    expect(lines(run(OLD_API, more))).toEqual(["narrowed member: Thing.go"]);
    const narrower = OLD_API.replace("go(n: number, m?: number): boolean;", "go(n: 1, m?: number): boolean;");
    expect(lines(run(OLD_API, narrower))).toEqual(["narrowed member: Thing.go"]);
    const returns = OLD_API.replace("go(n: number, m?: number): boolean;", "go(n: number, m?: number): string;");
    expect(lines(run(OLD_API, returns))).toEqual(["narrowed member: Thing.go"]);
    const fewer = OLD_API.replace("export declare function run(a: string, b?: number): void;", "export declare function run(a: string): void;");
    expect(lines(run(OLD_API, fewer))).toEqual(["narrowed member: run"]);
  });

  test("a constructor that needs more", () => {
    const next = OLD_API.replace("constructor(options?: Options);", "constructor(options: Options);");
    expect(lines(run(OLD_API, next))).toEqual(["narrowed member: Thing"]);
  });

  test("a union alias that lost a member", () => {
    const next = OLD_API.replace('export type BoundsPolicy = "a" | "b";', 'export type BoundsPolicy = "a";');
    expect(lines(run(OLD_API, next))).toEqual(["narrowed member: BoundsPolicy"]);
  });

  test("a constant that changed its type (its literal value is not API)", () => {
    const next = OLD_API.replace("export declare const LIMIT: 5;", "export declare const LIMIT: string;");
    expect(lines(run(OLD_API, next))).toEqual(["narrowed member: LIMIT"]);
  });

  // A function the CALLER supplies is checked the other way round: the old caller's function must still fit.
  test("a callback an option holds: a payload widened breaks callers, a payload narrowed does not", () => {
    const wider = OLD_API.replace("onDone?: (n: number) => void", "onDone?: (n: number | string) => void");
    expect(lines(run(OLD_API, wider))).toEqual(["narrowed member: Options.onDone"]);
    const narrower = OLD_API.replace("onDone?: (n: number) => void", "onDone?: (n: 1) => void");
    expect(lines(run(OLD_API, narrower))).toEqual([]);
  });

  test("a callback an option holds: more arguments are fine, fewer are not, and a result nobody gave is not", () => {
    const fewer = OLD_API.replace("onDone?: (n: number) => void", "onDone?: () => void");
    expect(lines(run(OLD_API, fewer))).toEqual(["narrowed member: Options.onDone"]); // callers' functions need the argument
    const more = OLD_API.replace("onDone?: (n: number) => void", "onDone?: (n: number, extra: string) => void");
    expect(lines(run(OLD_API, more))).toEqual([]); // old function ignores the extra argument
    const result = OLD_API.replace("onDone?: (n: number) => void", "onDone?: (n: number) => boolean");
    expect(lines(run(OLD_API, result))).toEqual(["narrowed member: Options.onDone"]); // now it must return something
  });

  const EVENTS_API = `
    export interface DoodlEvents {
      change: (n: number) => void;
      done: (state: { ok: boolean }) => void;
    }
    export type HistoryChangeCallback = (state: { canUndo: boolean }) => void;
    export interface Offer { pick: (n: number) => void }
  `;

  test("a DoodlEvents handler whose payload widened breaks callers; a narrower or richer one does not", () => {
    const wider = EVENTS_API.replace("change: (n: number) => void", "change: (n: number | string) => void");
    expect(lines(run(EVENTS_API, wider))).toEqual(["narrowed member: DoodlEvents.change"]);
    const richer = EVENTS_API.replace("(state: { ok: boolean })", "(state: { ok: boolean; extra: number })");
    expect(lines(run(EVENTS_API, richer))).toEqual([]);
    const poorer = EVENTS_API.replace("(state: { ok: boolean })", "(state: { })");
    expect(lines(run(EVENTS_API, poorer))).toEqual(["narrowed member: DoodlEvents.done"]);
    const narrower = EVENTS_API.replace("change: (n: number) => void", "change: (n: 1) => void");
    expect(lines(run(EVENTS_API, narrower))).toEqual([]);
  });

  test("a ...Callback type is checked the same way", () => {
    const wider = EVENTS_API.replace("(state: { canUndo: boolean })", "(state: { canUndo: boolean | null })");
    expect(lines(run(EVENTS_API, wider))).toEqual(["narrowed member: HistoryChangeCallback"]);
    const richer = EVENTS_API.replace("(state: { canUndo: boolean })", "(state: { canUndo: boolean; canRedo: boolean })");
    expect(lines(run(EVENTS_API, richer))).toEqual([]);
  });

  test("a function the library offers keeps the old direction: it may not take narrower arguments, and may take wider ones", () => {
    const narrower = EVENTS_API.replace("pick: (n: number) => void", "pick: (n: 1) => void");
    expect(lines(run(EVENTS_API, narrower))).toEqual(["narrowed member: Offer.pick"]);
    const wider = EVENTS_API.replace("pick: (n: number) => void", "pick: (n: number | string) => void");
    expect(lines(run(EVENTS_API, wider))).toEqual([]);
  });

  // What a caller fills in or implements cannot GAIN a required member, whatever the old file's members were.
  test("a new REQUIRED option is reported; a new optional one is an addition", () => {
    const required = OLD_API.replace("export interface Options { ", "export interface Options { must: boolean; ");
    expect(lines(run(OLD_API, required))).toEqual(["narrowed member: Options.must"]);
    const optional = OLD_API.replace("export interface Options { ", "export interface Options { extra?: boolean; ");
    expect(lines(run(OLD_API, optional))).toEqual([]);
  });

  test("a new required member of a type a reader only reads is an addition", () => {
    const next = OLD_API.replace("export interface Shape { ", "export interface Shape { tag: string; ");
    expect(lines(run(OLD_API, next))).toEqual([]);
  });

  const MODULE_API = `
    export declare class Ctx { fill(): void }
    export interface ShapeModule<T extends { id: string }> {
      render(ctx: Ctx, shape: T): void;
      hitTestFill?(p: number, shape: T): boolean;
      getBounds(shape: T): { w: number };
    }
    export interface RenderStateProvider { getShapes: () => string[]; isReadOnly?: () => boolean }
    export type TextExtractor<T extends { id: string }> = (shape: T) => string;
    export type ActivationAnimationRenderer = (ctx: Ctx, frame: number) => void;
    export declare function registerShape<T extends { id: string }>(type: string, module: ShapeModule<T>): void;
  `;

  test("a caller-implemented type (ShapeModule) that gains a required member is reported; an optional one is not", () => {
    const required = MODULE_API.replace("getBounds(shape: T): { w: number };", "getBounds(shape: T): { w: number }; scale: number;");
    expect(lines(run(MODULE_API, required))).toEqual(["narrowed member: ShapeModule.scale"]);
    const optional = MODULE_API.replace("getBounds(shape: T): { w: number };", "getBounds(shape: T): { w: number }; scale?: number;");
    expect(lines(run(MODULE_API, optional))).toEqual([]);
    const method = MODULE_API.replace("getBounds(shape: T): { w: number };", "getBounds(shape: T): { w: number }; layout(shape: T): void;");
    expect(lines(run(MODULE_API, method))).toEqual(["narrowed member: ShapeModule.layout"]);
  });

  test("an optional member of a caller-implemented type that became required is reported", () => {
    const next = MODULE_API.replace("hitTestFill?(", "hitTestFill(");
    expect(lines(run(MODULE_API, next))).toEqual(["narrowed member: ShapeModule.hitTestFill"]);
  });

  test("a method of a caller-implemented type is checked in the caller's direction: a widened parameter is reported, a narrowed one is not", () => {
    const wider = MODULE_API.replace("render(ctx: Ctx, shape: T): void;", "render(ctx: Ctx | string, shape: T): void;");
    expect(lines(run(MODULE_API, wider))).toEqual(["narrowed member: ShapeModule.render"]);
    const fewer = MODULE_API.replace("render(ctx: Ctx, shape: T): void;", "render(ctx: Ctx): void;");
    expect(lines(run(MODULE_API, fewer))).toEqual(["narrowed member: ShapeModule.render"]); // callers' render needs the shape
    const narrower = MODULE_API.replace("hitTestFill?(p: number, shape: T)", "hitTestFill?(p: 1, shape: T)");
    expect(lines(run(MODULE_API, narrower))).toEqual([]);
    const returns = MODULE_API.replace("getBounds(shape: T): { w: number };", "getBounds(shape: T): { w: number; h: number };");
    expect(lines(run(MODULE_API, returns))).toEqual(["narrowed member: ShapeModule.getBounds"]); // callers' bounds lack h
    const returnsLess = MODULE_API.replace("getBounds(shape: T): { w: number };", "getBounds(shape: T): { };");
    expect(lines(run(MODULE_API, returnsLess))).toEqual([]);
  });

  test("the same rules for RenderStateProvider, TextExtractor and ActivationAnimationRenderer", () => {
    const provider = MODULE_API.replace("isReadOnly?: () => boolean", "isReadOnly?: () => boolean; getEdit: () => number");
    expect(lines(run(MODULE_API, provider))).toEqual(["narrowed member: RenderStateProvider.getEdit"]);
    // what the library gets back from the caller's function: expecting MORE of it breaks implementations, less does not
    const providerExpectsMore = MODULE_API.replace("getShapes: () => string[]", "getShapes: () => 'a'[]");
    expect(lines(run(MODULE_API, providerExpectsMore))).toEqual(["narrowed member: RenderStateProvider.getShapes"]);
    const providerExpectsLess = MODULE_API.replace("getShapes: () => string[]", "getShapes: () => (string | number)[]");
    expect(lines(run(MODULE_API, providerExpectsLess))).toEqual([]);
    const extractorMoreArgs = MODULE_API.replace("(shape: T) => string;", "(shape: T, context: number) => string;");
    expect(lines(run(MODULE_API, extractorMoreArgs))).toEqual([]); // the library passes one more; an implementation ignores it
    const extractor = MODULE_API.replace("(shape: T) => string;", "() => string;");
    expect(lines(run(MODULE_API, extractor))).toEqual(["narrowed member: TextExtractor"]); // the library no longer passes the shape
    const extractorExpectsMore = MODULE_API.replace("(shape: T) => string;", "(shape: T) => 'x';");
    expect(lines(run(MODULE_API, extractorExpectsMore))).toEqual(["narrowed member: TextExtractor"]);
    const extractorExpectsLess = MODULE_API.replace("(shape: T) => string;", "(shape: T) => string | null;");
    expect(lines(run(MODULE_API, extractorExpectsLess))).toEqual([]);
    const renderer = MODULE_API.replace("(ctx: Ctx, frame: number) => void;", "(ctx: Ctx, frame: number | string) => void;");
    expect(lines(run(MODULE_API, renderer))).toEqual(["narrowed member: ActivationAnimationRenderer"]);
  });

  // The direction of every type is a row of TYPE_FLOW (api-diff.ts); the names below are real rows.
  const FLOW_API = `
    export interface DrawShape { id: string; type: string }
    export interface ExtractedText { text: string }
    export interface Point { x: number; y: number }
    export interface HistoryState { canUndo: boolean; canRedo?: boolean }
    export interface FindTextOptions { exact?: boolean; mode: "a" | "b" }
    export declare function addShape(shape: DrawShape): void;
    export declare function extract(): ExtractedText;
  `;

  test("a shape a caller builds (DrawShape, both) that gains a required member is reported; an optional one is not", () => {
    const required = FLOW_API.replace("export interface DrawShape { id: string;", "export interface DrawShape { pageId: number; id: string;");
    expect(lines(run(FLOW_API, required))).toEqual(["narrowed member: DrawShape.pageId"]);
    const optional = FLOW_API.replace("export interface DrawShape { id: string;", "export interface DrawShape { pageId?: number; id: string;");
    expect(lines(run(FLOW_API, optional))).toEqual([]);
  });

  test("what a caller's function returns (ExtractedText, both) that gains a required member is reported; an optional one is not", () => {
    const required = FLOW_API.replace("{ text: string }", "{ text: string; rects: number[] }");
    expect(lines(run(FLOW_API, required))).toEqual(["narrowed member: ExtractedText.rects"]);
    const optional = FLOW_API.replace("{ text: string }", "{ text: string; rects?: number[] }");
    expect(lines(run(FLOW_API, optional))).toEqual([]);
  });

  test("a `both` type (Point) breaks in each direction: a member widened is read wrongly, narrowed is built wrongly, and its `?` may not change", () => {
    const wider = FLOW_API.replace("{ x: number; y: number }", "{ x: number | string; y: number }");
    expect(lines(run(FLOW_API, wider))).toEqual(["narrowed member: Point.x"]); // a reader of x gets a string now
    const narrower = FLOW_API.replace("{ x: number; y: number }", "{ x: 1; y: number }");
    expect(lines(run(FLOW_API, narrower))).toEqual(["narrowed member: Point.x"]); // a caller's x: number is refused now
    const optional = FLOW_API.replace("{ x: number; y: number }", "{ x?: number; y: number }");
    expect(lines(run(FLOW_API, optional))).toEqual(["narrowed member: Point.x"]); // a reader may find it missing
    const same = FLOW_API.replace("{ x: number; y: number }", "{ x: number; y: number; z?: number }");
    expect(lines(run(FLOW_API, same))).toEqual([]);
  });

  test("an `in` type (FindTextOptions): a new required member and a narrower member break, a wider one does not", () => {
    const required = FLOW_API.replace("{ exact?: boolean;", "{ must: boolean; exact?: boolean;");
    expect(lines(run(FLOW_API, required))).toEqual(["narrowed member: FindTextOptions.must"]);
    const narrower = FLOW_API.replace('mode: "a" | "b"', 'mode: "a"');
    expect(lines(run(FLOW_API, narrower))).toEqual(["narrowed member: FindTextOptions.mode"]);
    const wider = FLOW_API.replace('mode: "a" | "b"', 'mode: "a" | "b" | "c"');
    expect(lines(run(FLOW_API, wider))).toEqual([]);
    const becameRequired = FLOW_API.replace("exact?: boolean", "exact: boolean");
    expect(lines(run(FLOW_API, becameRequired))).toEqual(["narrowed member: FindTextOptions.exact"]);
  });

  test("an `out` type (HistoryState): a lost member, an optional one and a wider one break; a new required member and a narrower one do not", () => {
    const lost = FLOW_API.replace("canUndo: boolean; ", "");
    expect(lines(run(FLOW_API, lost))).toEqual(["lost member: HistoryState.canUndo"]);
    const optional = FLOW_API.replace("canUndo: boolean;", "canUndo?: boolean;");
    expect(lines(run(FLOW_API, optional))).toEqual(["narrowed member: HistoryState.canUndo"]);
    const wider = FLOW_API.replace("canUndo: boolean;", "canUndo: boolean | null;");
    expect(lines(run(FLOW_API, wider))).toEqual(["narrowed member: HistoryState.canUndo"]);
    const required = FLOW_API.replace("canRedo?: boolean", "canRedo?: boolean; size: number");
    expect(lines(run(FLOW_API, required))).toEqual([]); // a caller never builds it
    const narrower = FLOW_API.replace("canUndo: boolean;", "canUndo: true;");
    expect(lines(run(FLOW_API, narrower))).toEqual([]);
  });

  test("a union that is `both` may neither gain nor lose a member; `in` may gain; `out` may lose", () => {
    const API = `
      export type BlendMode = "a" | "b";
      export type BoundsPolicy = "a" | "b";
      export type KeyboardCommand = "a" | "b";
    `;
    const gains = API.replace(/"a" \| "b"/g, '"a" | "b" | "c"');
    expect(lines(run(API, gains))).toEqual(["narrowed member: BlendMode", "narrowed member: KeyboardCommand"]);
    const loses = API.replace(/"a" \| "b"/g, '"a"');
    expect(lines(run(API, loses))).toEqual(["narrowed member: BlendMode", "narrowed member: BoundsPolicy"]);
  });

  test("an export with no row fails the floor check: it is named in lastRun.unclassified", () => {
    const fresh = `${FLOW_API}\n export interface Fresh { a: number }\n export type FreshTool = "a" | "b";`;
    run(FLOW_API, fresh);
    expect(lastRun.unclassified).toEqual(["Fresh", "FreshTool"]);
    // and the classified ones are not named
    run(FLOW_API, FLOW_API);
    expect(lastRun.unclassified).toEqual([]);
    expect(lastRun.classified).toEqual({ in: 1, out: 1, both: 3 });
  });
});
