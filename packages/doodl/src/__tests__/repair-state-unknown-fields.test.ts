// @vitest-environment jsdom
/**
 * `repairState` keeps unknown top-level fields of the envelope (a future
 * `space`, say), as `readState` and `serializeState` already do. `getState` and
 * `exportJSON` build a fresh envelope and are unchanged.
 */

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Doodl } from "../doodl";
import { repairState } from "../drivers/state-driver";
import { registerBuiltinShapes } from "../shapes/register-builtins";

describe("repairState keeps unknown top-level fields", () => {
  test("a future space survives, like readState and serializeState", () => {
    const space = { kind: "relative", width: 1000, height: 750 };
    const repaired = repairState({
      format: "doodl.state",
      version: 1,
      shapeVersion: 1,
      shapes: [],
      space,
      other: "kept",
    }) as unknown as Record<string, unknown>;
    expect(repaired.space).toEqual(space);
    expect(repaired.other).toBe("kept");
    expect(Object.keys(repaired).slice(0, 4)).toEqual(["format", "version", "shapeVersion", "shapes"]);
  });

  test("a bare { shapes } with an unknown field keeps it", () => {
    const repaired = repairState({ shapes: [], space: { kind: "pixels" } }) as unknown as Record<
      string,
      unknown
    >;
    expect(repaired.space).toEqual({ kind: "pixels" });
    expect(repaired.format).toBe("doodl.state");
  });

  test("metadata is still rebuilt, and createdAt kept", () => {
    const repaired = repairState({
      shapes: [],
      metadata: { createdAt: "2020-01-01T00:00:00.000Z", modifiedAt: "x" },
    });
    expect(repaired.metadata?.createdAt).toBe("2020-01-01T00:00:00.000Z");
    expect(repaired.metadata?.modifiedAt).not.toBe("x");
  });
});

describe("getState and exportJSON are unchanged", () => {
  const instances: Doodl[] = [];

  beforeEach(() => {
    registerBuiltinShapes();
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
  });

  afterEach(() => {
    for (const d of instances.splice(0)) d.destroy();
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  test("they build a fresh envelope: a field given at load is not carried", () => {
    const canvas = document.createElement("canvas");
    const ctx = new Proxy({}, { get: () => () => ({ width: 0 }), set: () => true });
    canvas.getContext = (() => ctx) as unknown as typeof canvas.getContext;
    document.body.appendChild(canvas);
    const doodl = new Doodl(canvas, {
      initialState: {
        format: "doodl.state",
        version: 1,
        shapeVersion: 1,
        shapes: [],
        space: { kind: "x" },
      } as never,
    });
    instances.push(doodl);
    expect("space" in doodl.getState()).toBe(false);
    expect("space" in JSON.parse(doodl.exportJSON())).toBe(false);
  });
});
