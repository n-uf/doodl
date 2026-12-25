/**
 * The ground the v2 slices stand on: fast-check runs in Vitest, every subpath can be imported
 * where there is no page, and the contracts infer what they promise.
 */

import * as fc from "fast-check";
import { describe, expect, expectTypeOf, it } from "vitest";
import manifest from "../../package.json";
import type { BaseShape, InferShape, LineShape, RectShape, ShapeDef } from "../contracts";
import { createSchema } from "../entries/index";
import { lineShape, rectShape } from "../entries/shapes";

const ENTRIES: Record<string, () => Promise<object>> = {
  ".": () => import("../entries/index"),
  "./shapes": () => import("../entries/shapes"),
  "./render": () => import("../entries/render"),
  "./models": () => import("../entries/models"),
  "./text-layer": () => import("../entries/text-layer"),
  "./history": () => import("../entries/history"),
  "./keyboard": () => import("../entries/keyboard"),
  "./effects": () => import("../entries/effects"),
  "./export": () => import("../entries/export"),
  "./state": () => import("../entries/state"),
};

// Always `await fc.assert(...)`, also for a synchronous property: since fast-check 5 it gives a promise.
describe("fast-check", () => {
  it("checks a property", async () => {
    await fc.assert(fc.property(fc.integer(), fc.integer(), fc.integer(), (a, b, c) => a + b + c === a + (b + c)));
  });

  it("finds a counterexample, so a property here can fail", async () => {
    await expect(fc.assert(fc.property(fc.integer(), fc.integer(), (a, b) => a - b === b - a))).rejects.toThrow(/Counterexample/);
  });
});

describe("the subpaths", () => {
  it("are the ones package.json exports", () => {
    expect(Object.keys(manifest.exports)).toEqual(Object.keys(ENTRIES));
  });

  it.each(Object.keys(ENTRIES))("%s can be imported without a page", async (subpath) => {
    for (const name of ["window", "document", "HTMLElement", "HTMLCanvasElement", "CanvasRenderingContext2D", "Path2D"]) {
      expect(name in globalThis, name).toBe(false);
    }
    expect(Object.keys(await ENTRIES[subpath]!())).not.toHaveLength(0);
  });
});

describe("the contracts", () => {
  it("infer a schema's shapes, a custom one too", () => {
    interface NoteShape extends BaseShape<"note"> {
      readonly body: string;
    }
    // (compiled and never called: the stubs throw)
    const makeSchema = (noteShape: ShapeDef<"note", NoteShape>) => createSchema([rectShape, lineShape, noteShape]);
    expectTypeOf(makeSchema).returns.toExtend<{ validate(raw: unknown): raw is RectShape | LineShape | NoteShape }>();
    expectTypeOf<InferShape<ReturnType<typeof makeSchema>>>().toEqualTypeOf<RectShape | LineShape | NoteShape>();
  });
});
