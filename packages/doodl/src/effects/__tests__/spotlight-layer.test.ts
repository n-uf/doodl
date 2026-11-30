// @vitest-environment jsdom
/**
 * The spotlight's dim has its own lifetime in the driver: it starts with the
 * first run of its type, holds while any run is active, follows the latest
 * run's end, and fades out at the end. Its alpha never jumps when runs join or
 * shapes are removed.
 */

import { afterEach, describe, expect, test } from "vitest";
import type { PingEffect } from "../../drivers/render-driver";
import {
  extendLayer,
  layerLevel,
  layerMaxSlope,
  layerSettled,
  startLayer,
} from "../layer-lifetime";
import { createPingStage, type HarnessShape } from "./driver-harness";

const FRAME_MS = 16;
const DIM_ALPHA = 0.5;
const COLOR: [number, number, number] = [0, 107, 125];

const SHAPES: HarnessShape[] = [0, 1, 2, 3, 4, 5].map((i) => ({
  id: `s${i}`,
  x: 10 + (i % 3) * 120,
  y: 10 + Math.floor(i / 3) * 80,
  width: 80,
  height: 20,
}));

/** One spotlight effect of a run, as Doodl.ping makes it. */
function effectOf(
  shapeId: string,
  run: { id: number; startTime: number; duration: number },
  delay = 0,
  duration = run.duration - delay,
): PingEffect {
  return {
    shapeId,
    startTime: run.startTime + delay,
    duration,
    color: COLOR,
    type: "spotlight",
    run,
  };
}

describe("layer lifetime", () => {
  test("for one run it is the page's envelope: 15 % in, hold, 30 % out", () => {
    const layer = startLayer(0, 1000);
    for (let ms = 0; ms <= 1000; ms += 10) {
      const t = ms / 1000;
      const page = Math.min(1, t / 0.15) * Math.min(1, (1 - t) / 0.3);
      expect(layerLevel(layer, ms)).toBeCloseTo(page, 9);
    }
    expect(layerSettled(layer, 999)).toBe(false);
    expect(layerSettled(layer, 1000)).toBe(true);
  });

  test("a run joining mid fade-out re-anchors at the current level", () => {
    const layer = startLayer(0, 1000);
    const before = layerLevel(layer, 900); // 1 - 200/300
    extendLayer(layer, 900, 1900);
    expect(layerLevel(layer, 900)).toBeCloseTo(before, 12);
    // it rises again at the fade-in slope, holds, and falls to the new end
    expect(layerLevel(layer, 900 + 75)).toBeCloseTo(before + 75 / 150, 9);
    expect(layerLevel(layer, 1100)).toBe(1);
    expect(layerLevel(layer, 1600)).toBe(1);
    expect(layerLevel(layer, 1900)).toBe(0);
  });

  test("an end that is not later changes nothing", () => {
    const layer = startLayer(0, 1000);
    const copy = { ...layer };
    extendLayer(layer, 500, 800);
    expect(layer).toEqual(copy);
  });
});

describe("the dim across runs, drawn", () => {
  let stage: ReturnType<typeof createPingStage> | null = null;
  afterEach(() => {
    stage?.destroy();
    stage = null;
  });

  /** Alpha of the dim at each sample; 0 where no dim was drawn. */
  function sample(
    effectsAt: (now: number) => PingEffect[],
    shapesAt: (now: number) => HarnessShape[],
    to: number,
  ) {
    stage = createPingStage();
    const out: { now: number; alpha: number; dims: number; cutouts: number }[] = [];
    for (let now = 0; now <= to; now += FRAME_MS) {
      const f = stage.frame({ now, shapes: shapesAt(now), effects: effectsAt(now) });
      out.push({
        now,
        alpha: f.alphas.length ? f.alphas[0]! : 0,
        dims: f.alphas.length,
        cutouts: f.cutouts,
      });
    }
    return out;
  }

  test("hand-off: A 0-1000 ms, B pinged at 900 ms for 1000 ms, no jump", () => {
    const runA = { id: 1, startTime: 0, duration: 1000 };
    const runB = { id: 2, startTime: 900, duration: 1000 };
    const shapes = SHAPES.slice(0, 2);
    const effectsAt = (now: number) =>
      [
        now < 1000 ? effectOf("s0", runA) : null,
        now >= 900 && now < 1900 ? effectOf("s1", runB) : null,
      ].filter((e): e is PingEffect => e !== null);
    const frames = sample(effectsAt, () => shapes, 2400);

    // never more than one dim, and never a jump bigger than the fade-in slope allows
    const maxStep = DIM_ALPHA * (1 / (0.15 * 1000)) * FRAME_MS + 1e-6;
    for (let i = 1; i < frames.length; i++) {
      expect(frames[i]!.dims).toBeLessThanOrEqual(1);
      expect(
        Math.abs(frames[i]!.alpha - frames[i - 1]!.alpha),
        `alpha step at ${frames[i]!.now} ms`,
      ).toBeLessThanOrEqual(maxStep);
    }
    const at = (ms: number) => frames.find((f) => f.now >= ms)!;
    expect(at(0).alpha).toBe(0);
    expect(at(480).alpha).toBeCloseTo(DIM_ALPHA, 6); // holding
    // through the hand-off the dim only dips to where A's fade had got to when
    // B's run was first drawn (frame 912 ms: 1 - 212/300 of the way, alpha
    // 0.147), then rises again: it never drops to 0.5 and back
    for (const f of frames.filter((f) => f.now >= 900 && f.now <= 1200)) {
      expect(f.alpha).toBeGreaterThanOrEqual(0.14);
    }
    expect(at(912).alpha).toBeCloseTo(0.5 * (1 - 212 / 300), 4);
    expect(at(928).alpha).toBeGreaterThan(at(912).alpha);
    expect(at(1100).alpha).toBeCloseTo(DIM_ALPHA, 6);
    expect(at(1500).alpha).toBeCloseTo(DIM_ALPHA, 6); // holding for B
    // B's fade-out: 300 ms (30 % of A's 1000 ms) ending at B's end, 1900 ms
    expect(at(1750).alpha).toBeCloseTo((DIM_ALPHA * (1900 - at(1750).now)) / 300, 6);
    expect(at(1920).alpha).toBe(0);
    // both shapes are cut out while both runs are active, B's alone after A ends
    expect(at(950).cutouts).toBe(2);
    expect(at(1300).cutouts).toBe(1);
  });

  test("a removed shape leaves the cut-outs but does not move the layer's timing", () => {
    const run = { id: 1, startTime: 0, duration: 1000 };
    const both = SHAPES.slice(0, 2);
    const effects = [effectOf("s0", run), effectOf("s1", run)];
    const effectsAt = (now: number) => (now < 1000 ? effects : []);
    const shapesAt = (now: number) => (now < 500 ? both : both.slice(1));
    const withRemoval = sample(effectsAt, shapesAt, 1100);
    const without = sample(effectsAt, () => both, 1100);
    expect(withRemoval.map((f) => f.alpha)).toEqual(without.map((f) => f.alpha));
    expect(withRemoval.find((f) => f.now >= 400)!.cutouts).toBe(2);
    expect(withRemoval.find((f) => f.now >= 600)!.cutouts).toBe(1);
  });

  test("no dim at all once every run has ended", () => {
    const run = { id: 1, startTime: 0, duration: 800 };
    const frames = sample(
      (now) => (now < 800 ? [effectOf("s0", run)] : []),
      () => SHAPES.slice(0, 1),
      1200,
    );
    expect(frames.filter((f) => f.now >= 800).every((f) => f.dims === 0)).toBe(true);
  });

  test("random overlapping runs, joins and removals: the alpha never jumps", () => {
    const MIN_LENGTH = 600;
    const maxStep = DIM_ALPHA * (1 / (0.15 * MIN_LENGTH)) * FRAME_MS + 1e-6;

    for (let seed = 1; seed <= 60; seed++) {
      const random = mulberry32(seed);
      const int = (lo: number, hi: number) => lo + Math.floor(random() * (hi - lo + 1));

      // 2 to 8 pings of 1 to 4 shapes at random times, 600 to 2000 ms each
      type Ping = { at: number; ids: string[]; duration: number; stagger: number };
      const pings: Ping[] = Array.from({ length: int(2, 8) }, () => ({
        at: int(0, 3000),
        ids: shuffled(SHAPES.map((s) => s.id), random).slice(0, int(1, 4)),
        duration: int(MIN_LENGTH, 2000),
        stagger: random() < 0.5 ? 0 : int(50, 200),
      }));
      // 0 to 3 shapes removed at random times
      const removals = Array.from({ length: int(0, 3) }, () => ({
        at: int(0, 4000),
        id: SHAPES[int(0, SHAPES.length - 1)]!.id,
      }));
      const lastEnd = Math.max(
        ...pings.map((p) => p.at + p.duration + (p.ids.length - 1) * p.stagger),
      );
      const longest = Math.max(...pings.map((p) => p.duration + (p.ids.length - 1) * p.stagger));

      // The effects map as Doodl keeps it: a later ping of a shape replaces its
      // effect; an effect goes when its run is over.
      const live = new Map<string, PingEffect>();
      const pending = [...pings].sort((a, b) => a.at - b.at);
      let runId = 0;
      const effectsAt = (now: number): PingEffect[] => {
        while (pending.length && pending[0]!.at <= now) {
          const p = pending.shift()!;
          const run = {
            id: ++runId,
            startTime: p.at,
            duration: p.duration + (p.ids.length - 1) * p.stagger,
          };
          p.ids.forEach((id, i) => live.set(id, effectOf(id, run, i * p.stagger, p.duration)));
        }
        for (const [id, e] of live) {
          const run = e.run!;
          if (now >= run.startTime + run.duration) live.delete(id);
        }
        return [...live.values()];
      };
      const shapesAt = (now: number) =>
        SHAPES.filter((s) => !removals.some((r) => r.id === s.id && r.at <= now));

      const frames = sample(effectsAt, shapesAt, lastEnd + longest);
      for (let i = 1; i < frames.length; i++) {
        const f = frames[i]!;
        expect(f.dims, `seed ${seed}: dims at ${f.now} ms`).toBeLessThanOrEqual(1);
        expect(
          Math.abs(f.alpha - frames[i - 1]!.alpha),
          `seed ${seed}: alpha step at ${f.now} ms`,
        ).toBeLessThanOrEqual(maxStep);
      }
      // gone once all runs have ended plus the fade
      for (const f of frames.filter((f) => f.now >= lastEnd + 0.3 * longest + FRAME_MS * 2)) {
        expect(f.alpha, `seed ${seed}: alpha at ${f.now} ms`).toBe(0);
      }
    }
  });

  test("the bound used above is the layer's own steepest fade", () => {
    expect(DIM_ALPHA * layerMaxSlope(startLayer(0, 1000)) * 1000).toBeCloseTo(DIM_ALPHA / 0.15, 9);
  });
});

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
