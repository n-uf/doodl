/**
 * Property 5 of the Wave 2 council: `createEffects` with all five animations is `effectsPlugin`, and `parseV2State` is
 * `parseState` for a file of version 2 and reads nothing of version 1.
 */
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bounds, EffectAnimation, EffectsOptions, PingOptions } from "../contracts";
import { createEffects, effectsPlugin, halo, locateFlash, ping, pulse, spotlight } from "../entries/effects";
import { standardModels } from "../entries/models";
import { standardShapes } from "../entries/shapes";
import { parseState, parseV2State } from "../entries/state";
import { box, createBoxes } from "../kernel/__tests__/harness";
import { createModelSchema } from "../kernel/model-schema";
import { createSchema } from "../kernel/schema";
import { anyShape, TYPES } from "../shapes/__tests__/harness";

const FIVE = { ping, locateFlash, pulse, halo, spotlight };

// =============================================================================
// EFFECTS
// =============================================================================

/** Writes down every call and every setting. */
function recorder(): { readonly ctx: CanvasRenderingContext2D; readonly log: unknown[] } {
  const log: unknown[] = [];
  const canvas = { width: 300, height: 200 };
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_, name: string) => (name === "canvas" ? canvas : (...values: unknown[]) => void log.push([name, ...values])),
    set(_, name: string, value) {
      log.push([`${name} =`, value]);
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, log };
}

const dot: NonNullable<EffectAnimation["render"]> = (ctx, { bounds, t, color }) => {
  ctx.fillStyle = `rgb(${color.join()})`;
  ctx.fillRect(bounds.x, bounds.y, t, 4);
};
const veil: EffectAnimation = { duration: 300, renderLayer: (ctx, { items, dt }) => (ctx.fillRect(0, 0, items.length, dt), items.length > 0) };

const pages = [{ id: "p1", shapes: [box("a", { x: 20, y: 30 }), box("b")] }, { id: "p2", shapes: [box("c")] }];

const anyColor = fc.tuple(fc.nat(255), fc.nat(255), fc.nat(255));
const anyPing: fc.Arbitrary<PingOptions> = fc.record(
  {
    type: fc.constantFrom("ping", "locateFlash", "pulse", "halo", "spotlight", "dot", "veil", "nope", "toString", ""),
    duration: fc.integer({ min: 0, max: 2000 }),
    color: anyColor,
    fill: anyColor,
    stagger: fc.integer({ min: 0, max: 400 }),
    order: fc.constantFrom("given" as const, "reading" as const),
    reducedMotion: fc.boolean(),
  },
  { requiredKeys: [] }
);
const anyPlace: fc.Arbitrary<Bounds> = fc.record({ x: fc.nat(100), y: fc.nat(100), width: fc.nat(50), height: fc.nat(50) });
// (mostly the page that is painted, and shapes that are on it)
const anyPageId = fc.constantFrom("p1", "p1", "p1", "p1", "p2", "gone");
const anyId = fc.constantFrom("a", "a", "b", "b", "c", "gone");
const anyStep = fc.oneof(
  fc.record({ do: fc.constant("ping" as const), ids: fc.oneof(anyId, fc.array(anyId, { maxLength: 4 })), pageId: anyPageId, options: fc.option(anyPing, { nil: undefined }) }),
  fc.record({ do: fc.constant("pingBounds" as const), places: fc.array(anyPlace, { maxLength: 3 }), pageId: anyPageId, options: fc.option(anyPing, { nil: undefined }) }),
  fc.record({ do: fc.constant("clear" as const), id: fc.option(anyId, { nil: undefined }) }),
  fc.record({ do: fc.constant("wait" as const), ms: fc.oneof(fc.integer({ min: 0, max: 300 }), fc.integer({ min: 0, max: 1500 })) }),
  fc.record({ do: fc.constant("paint" as const), pageId: anyPageId, scale: fc.constantFrom(0.5, 1, 2) }),
  fc.record({ do: fc.constant("paint" as const), pageId: fc.constant("p1"), scale: fc.constant(1) })
);

/** All that a host and a view see of a document's effects over a timeline that begins now. */
function play(plugin: ReturnType<typeof createEffects>, steps: readonly (typeof anyStep extends fc.Arbitrary<infer T> ? T : never)[]): unknown[] {
  const doc = createBoxes({ pages, plugins: [plugin] });
  const effects = doc.effects!;
  const seen: unknown[] = [];
  for (const step of steps) {
    if (step.do === "ping") effects.ping(step.ids, step.pageId, step.options);
    else if (step.do === "pingBounds") effects.pingBounds(step.places, step.pageId, step.options);
    else if (step.do === "clear") effects.clear(step.id);
    else if (step.do === "wait") vi.advanceTimersByTime(step.ms);
    else {
      const { ctx, log } = recorder();
      seen.push(effects.paint(ctx, step.pageId, performance.now(), step.scale), log);
    }
    seen.push(["p1", "p2"].map((pageId) => effects.getActive(pageId)));
  }
  doc.destroy();
  return seen;
}

describe("property 5: createEffects", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["performance", "Date"], now: 5000 }));
  afterEach(() => void vi.useRealTimers());

  it("with all five animations it is `effectsPlugin`, over any timeline", { timeout: 60_000 }, () => {
    let painted = 0;
    const anyOwn: fc.Arbitrary<EffectsOptions | undefined> = fc.option(
      fc.record({ defaultType: fc.constantFrom("ping", "halo", "dot", "nope"), animations: fc.constantFrom<NonNullable<EffectsOptions["animations"]>[]>({}, { dot }, { dot, veil }, { ping: dot }) }, { requiredKeys: [] }),
      { nil: undefined }
    );
    fc.assert(
      fc.property(fc.array(anyStep, { maxLength: 20, size: "max" }), anyOwn, (steps, own) => {
        const run = (plugin: ReturnType<typeof createEffects>): unknown[] => {
          vi.useFakeTimers({ toFake: ["performance", "Date"], now: 5000 });
          return play(plugin, steps);
        };
        const wanted = run(effectsPlugin(own));
        expect(run(createEffects({ ...own, animations: { ...FIVE, ...own?.animations } }))).toStrictEqual(wanted);
        painted += Number(JSON.stringify(wanted).includes("fillStyle ="));
      }),
      { numRuns: 600 }
    );
    // (about 220 paint something: two that do nothing would be the same)
    expect(painted).toBeGreaterThan(100);
  });

  const typesPlayed = (options: EffectsOptions | undefined, asked: readonly (string | undefined)[], make = createEffects): (string | undefined)[] => {
    const doc = createBoxes({ pages, plugins: [make(options)] });
    return asked.map((type) => {
      doc.effects!.clear();
      doc.effects!.ping("a", "p1", type === undefined ? undefined : { type });
      return doc.effects!.getActive("p1")[0]?.type;
    });
  };

  it("has the given animations alone; an unknown type plays the default one, else the first", () => {
    const asked = [undefined, "dot", "veil", "halo", "nope", "toString"];
    expect(typesPlayed({ animations: { dot, veil } }, asked)).toEqual(["dot", "dot", "veil", "dot", "dot", "dot"]);
    expect(typesPlayed({ animations: { dot, veil }, defaultType: "veil" }, asked)).toEqual(["veil", "dot", "veil", "veil", "veil", "veil"]);
    expect(typesPlayed({ animations: { dot, veil }, defaultType: "nope" }, asked)).toEqual(["dot", "dot", "veil", "dot", "dot", "dot"]);
    // `ping` is what it plays when nobody says otherwise, wherever it stands
    expect(typesPlayed({ animations: { dot, ping } }, [undefined, "nope"])).toEqual(["ping", "ping"]);
  });

  it("does nothing without an animation, whatever it is asked for", () => {
    for (const options of [undefined, {}, { animations: {} }, { animations: {}, defaultType: "halo" }]) {
      expect(typesPlayed(options, [undefined, "ping", "nope"])).toEqual([undefined, undefined, undefined]);
      const doc = createBoxes({ pages, plugins: [createEffects(options)] });
      const { ctx, log } = recorder();
      doc.effects!.pingBounds({ x: 1, y: 2, width: 3, height: 4 }, "p1", { type: "ping" });
      expect(doc.locate("a", { ping: true })).toMatchObject({ pageId: "p1" });
      expect([doc.effects!.paint(ctx, "p1", performance.now(), 1), log]).toEqual([false, []]);
    }
  });

  it("gives an animation that names none the length and the colour of `ping`", () => {
    const doc = createBoxes({ pages, plugins: [createEffects({ animations: { dot } })] });
    doc.effects!.ping("a", "p1");
    expect(doc.effects!.getActive("p1")).toMatchObject([{ type: "dot", duration: ping.duration, color: ping.color }]);
  });

  // (JavaScript puts a name like "1" before all others, whatever the order it was written in.)
  it("`effectsPlugin` still plays `ping` where neither type is known, also beside an animation with a number for a name", () => {
    expect(typesPlayed({ animations: { 1: dot }, defaultType: "nope" }, [undefined, "nope", "1"], effectsPlugin)).toEqual(["ping", "ping", "1"]);
    expect(typesPlayed({ animations: { 1: dot }, defaultType: "1" }, [undefined, "nope", "halo"], effectsPlugin)).toEqual(["1", "1", "halo"]);
  });
});

// =============================================================================
// SAVED STATE
// =============================================================================

const schemas = [createSchema(standardShapes), createModelSchema(standardModels)] as const;

/** What it gives, or how it fails. */
const outcomeOf = (read: () => unknown): unknown => {
  try {
    return { result: read() };
  } catch (error) {
    return { message: (error as Error).message, cause: String((error as Error).cause) };
  }
};
const messageOf = (outcome: unknown): string | undefined => (outcome as { readonly message?: string }).message;

const anyValid = fc.tuple(fc.constantFrom(...TYPES).chain(anyShape), fc.constantFrom("a", "b", "c", "d", "e", "f")).map(([shape, id]): unknown => ({ ...shape, id }));
const anyBroken = fc.oneof(fc.anything(), fc.constantFrom<unknown>(null, 5, {}, { id: "a", type: "rect" }, { id: "b", type: "stamp", style: {} }, { id: "", type: "rect", style: {}, x: 0, y: 0, width: 1, height: 1 }));
const anyShapes = fc.array(fc.oneof({ weight: 4, arbitrary: anyValid }, { weight: 1, arbitrary: anyBroken }), { maxLength: 6 });
const anySize = fc.oneof({ weight: 4, arbitrary: fc.constantFrom(undefined, { width: 100, height: 200 }) }, { weight: 1, arbitrary: fc.constantFrom<unknown>(null, 5, { width: "1", height: 2 }, []) });
const anyPageOf = (id: string): fc.Arbitrary<unknown> => fc.record({ id: fc.constant(id), size: anySize, shapes: anyShapes }, { requiredKeys: ["id", "shapes"] });
const anyPages = fc.oneof(
  { weight: 6, arbitrary: fc.tuple(anyPageOf("p1"), anyPageOf("p2")).map((both): unknown => both) },
  { weight: 1, arbitrary: fc.tuple(anyPageOf("p1"), anyPageOf("p1")).map((both): unknown => both) },
  { weight: 1, arbitrary: fc.tuple(anyPageOf("p1"), fc.anything()).map((both): unknown => both) },
  { weight: 1, arbitrary: fc.anything() }
);
const anyMetadata = fc.oneof(fc.constant({ source: "test" }), fc.anything());

const anyV2 = fc.record({ format: fc.constant("doodl.state"), version: fc.constant(2), pages: anyPages, metadata: anyMetadata, shapes: anyShapes }, { requiredKeys: ["version", "pages"] });
/** Of version 1 by any sign: it says so, says nothing, or is a bare list. */
const anyV1 = fc.oneof(
  fc.record({ format: fc.constant("doodl.state"), version: fc.constant(1), shapeVersion: fc.constant(1), shapes: anyShapes, pages: anyPages, metadata: anyMetadata }, { requiredKeys: ["version"] }),
  fc.record({ format: fc.constant("doodl.state"), shapes: anyShapes, pages: anyPages }, { requiredKeys: [] }),
  anyShapes
);
const anyOther = fc.oneof(
  fc.anything(),
  fc.string(),
  fc.record({ format: fc.constantFrom("doodl.state", "excalidraw"), version: fc.constantFrom<unknown>(0, 1.5, 3, "2", null, 2), shapeVersion: fc.constantFrom(1, 2), pages: anyPages, shapes: anyShapes }, { requiredKeys: [] })
);

describe("property 5: parseV2State", () => {
  it("reads and refuses a file of version 2 as `parseState` does, whole or damaged, as an object or as text", { timeout: 60_000 }, () => {
    let read = 0;
    let refused = 0;
    let dropped = 0;
    fc.assert(
      fc.property(anyV2, fc.boolean(), fc.constantFrom(...schemas), (file, isText, schema) => {
        // (a value that JSON has no word for is another file as text)
        const input = isText ? (JSON.stringify(file, (_, value: unknown) => (typeof value === "bigint" ? null : value)) as unknown) : file;
        const before = isText ? input : { ...file };
        const wanted = outcomeOf(() => parseState(input, schema));
        expect(outcomeOf(() => parseV2State(input, schema))).toStrictEqual(wanted);
        expect(input).toEqual(before);
        const message = messageOf(wanted);
        if (message === undefined) {
          read++;
          const { result } = wanted as { readonly result: ReturnType<typeof parseState> };
          expect(result.sourceVersion).toBe(2);
          dropped += Number(result.dropped.length > 0);
        } else {
          refused++;
          expect(message).toMatch(/^doodl: /);
        }
      }),
      { numRuns: 1500 }
    );
    expect(Math.min(read, refused, dropped)).toBeGreaterThan(50);
  });

  it("refuses version 1, a file that names no version, and a bare list", () => {
    fc.assert(
      fc.property(anyV1, fc.boolean(), (file, isText) => {
        const input = isText ? (JSON.stringify(file, (_, value: unknown) => (typeof value === "bigint" ? null : value)) as unknown) : file;
        expect(() => parseV2State(input, schemas[0])).toThrow("doodl: the saved drawing is of version 1, or names no version; parseState reads it");
      }),
      { numRuns: 500 }
    );
  });

  it("refuses what is no saved drawing, or a newer one, in the words of `parseState`", () => {
    fc.assert(
      fc.property(anyOther, (input) => {
        const wanted = outcomeOf(() => parseState(input, schemas[0]));
        const said = outcomeOf(() => parseV2State(input, schemas[0]));
        if (messageOf(said)?.includes("parseState reads it")) {
          // (then `parseState` took it for version 1)
          expect(messageOf(wanted) ?? "of version 1").toMatch(/no list of shapes|of version 1/);
          if (messageOf(wanted) === undefined) expect((wanted as { readonly result: { readonly sourceVersion: number } }).result.sourceVersion).toBe(1);
        } else expect(said).toStrictEqual(wanted);
      }),
      { numRuns: 1500 }
    );
    expect(() => parseV2State("{", schemas[0])).toThrow("the text is not JSON");
    expect(() => parseV2State({ version: 3, pages: [] }, schemas[0])).toThrow("saved by a newer version (3)");
    expect(() => parseV2State({ version: 2 }, schemas[0])).toThrow("no list of pages");
  });
});
