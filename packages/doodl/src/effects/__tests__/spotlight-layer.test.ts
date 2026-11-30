// @vitest-environment jsdom
/**
 * The spotlight's dim is a slew-limited level per type in the driver: each
 * frame the target is 1 while the type has an active shape (its run started and
 * not ended, its shape still there) and 0 otherwise, and the level moves toward
 * it at fixed rates (180 ms in, 360 ms out), whatever the runs' lengths. While
 * the target is 1 the cut-outs are exactly the active shapes; during a fade-out
 * they are the last active set minus removed shapes.
 */

import { afterEach, describe, expect, test } from "vitest";
import type { PingEffect } from "../../drivers/render-driver";
import {
  LAYER_FADE_IN_MS,
  LAYER_FADE_OUT_MS,
  startLayer,
  stepLayer,
} from "../layer-lifetime";
import { createPingStage, type HarnessShape } from "./driver-harness";

const FRAME_MS = 16;
const DIM_ALPHA = 0.5;
const RISE_STEP = FRAME_MS / LAYER_FADE_IN_MS; // 16/180 of the level per frame
const FALL_STEP = FRAME_MS / LAYER_FADE_OUT_MS; // 16/360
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

describe("layer level", () => {
  test("rises over 180 ms and falls over 360 ms, linearly", () => {
    const layer = startLayer(0);
    expect(stepLayer(layer, 90, 1)).toBeCloseTo(0.5, 12);
    expect(stepLayer(layer, 180, 1)).toBe(1);
    expect(stepLayer(layer, 500, 1)).toBe(1); // holds at 1
    expect(stepLayer(layer, 680, 0)).toBeCloseTo(0.5, 12);
    expect(stepLayer(layer, 860, 0)).toBe(0);
    expect(stepLayer(layer, 900, 0)).toBe(0);
  });

  test("turning around mid-fade continues from the current level", () => {
    const layer = startLayer(0);
    stepLayer(layer, 180, 1);
    stepLayer(layer, 360, 0); // half way down
    expect(layer.level).toBeCloseTo(0.5, 12);
    expect(stepLayer(layer, 450, 1)).toBeCloseTo(1, 12); // 0.5 + 90/180
  });

  test("time going backwards changes nothing", () => {
    const layer = startLayer(100);
    stepLayer(layer, 190, 1);
    const copy = { ...layer };
    stepLayer(layer, 150, 1);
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

    // never more than one dim, and every step within the fixed fade rates
    expectSmooth(frames);
    const at = (ms: number) => frames.find((f) => f.now >= ms)!;
    expect(at(0).alpha).toBe(0);
    expect(at(480).alpha).toBeCloseTo(DIM_ALPHA, 6); // holding
    // A ends at 1000 but B is active from 900: the target stays 1, so there is
    // no dip at all and no new fade-in: the dim holds at full the whole time
    for (const f of frames.filter((f) => f.now >= 300 && f.now <= 1850)) {
      expect(f.alpha, `alpha at ${f.now} ms`).toBeCloseTo(DIM_ALPHA, 6);
    }
    // after B ends (1900) it fades out over 360 ms from the full level; the
    // last frame with B active is 1888 ms, the fall counts from there
    expect(at(1920).alpha).toBeCloseTo(DIM_ALPHA * (1 - (at(1920).now - 1888) / 360), 6);
    expect(at(2300).alpha).toBe(0);
    // both shapes are cut out while both runs are active, B's alone after A ends
    expect(at(950).cutouts).toBe(2);
    expect(at(1300).cutouts).toBe(1);
  });

  test("(1) every shape removed: the dim fades out at once, with no cut-outs", () => {
    const run = { id: 1, startTime: 0, duration: 5000 };
    const two = SHAPES.slice(0, 2);
    const effects = [effectOf("s0", run), effectOf("s1", run)];
    const frames = sample(
      (now) => (now < 5000 ? effects : []),
      (now) => (now < 1000 ? two : []),
      1600,
    );
    expectSmooth(frames);
    expect(frames.find((f) => f.now >= 800)!.alpha).toBeCloseTo(DIM_ALPHA, 6);
    expect(frames.find((f) => f.now >= 800)!.cutouts).toBe(2);
    // gone 360 ms (+ a frame) after the last shape went at 1000 ms, not at 5000
    for (const f of frames.filter((f) => f.now >= 1000 + 360 + FRAME_MS)) {
      expect(f.alpha, `alpha at ${f.now} ms`).toBe(0);
    }
    // while it fades there is nothing to cut out
    for (const f of frames.filter((f) => f.now >= 1000 && f.alpha > 0)) {
      expect(f.cutouts).toBe(0);
    }
  });

  test("(2) effects cleared mid-run (ping disabled): the dim fades out at once", () => {
    const run = { id: 1, startTime: 0, duration: 5000 };
    const effects = [effectOf("s0", run), effectOf("s1", run)];
    const frames = sample(
      (now) => (now < 1000 ? effects : []),
      () => SHAPES.slice(0, 2),
      1600,
    );
    expectSmooth(frames);
    for (const f of frames.filter((f) => f.now >= 1000 + 360 + FRAME_MS)) {
      expect(f.alpha, `alpha at ${f.now} ms`).toBe(0);
    }
    // the shapes are still there, so they stay cut out while the dim fades
    for (const f of frames.filter((f) => f.now >= 1000 && f.alpha > 0)) {
      expect(f.cutouts, `cut-outs at ${f.now} ms`).toBe(2);
    }
  });

  test("a shape whose run just ended stays cut out through the fade-out; a removed one drops at once", () => {
    const run = { id: 1, startTime: 0, duration: 1000 };
    const two = SHAPES.slice(0, 2);
    const effects = [effectOf("s0", run), effectOf("s1", run)];
    const frames = sample(
      (now) => (now < 1000 ? effects : []),
      // s1 is removed half way through the fade-out
      (now) => (now < 1180 ? two : two.slice(0, 1)),
      1500,
    );
    expectSmooth(frames);
    const fading = frames.filter((f) => f.now >= 1000 && f.alpha > 0);
    expect(fading.length).toBeGreaterThan(10);
    for (const f of fading) {
      expect(f.cutouts, `cut-outs at ${f.now} ms`).toBe(f.now < 1180 ? 2 : 1);
    }
    // while the target is 1 the cut-outs are exactly the active shapes
    for (const f of frames.filter((f) => f.now >= 300 && f.now < 1000)) {
      expect(f.cutouts).toBe(2);
    }
  });

  test("(4) a shape coming back or arriving late fades the dim in from 0, it does not jump", () => {
    // run 0-5000 on s0 and s1; both removed at 1000 and brought back by undo at 2000
    const run = { id: 1, startTime: 0, duration: 5000 };
    const two = SHAPES.slice(0, 2);
    const effects = [effectOf("s0", run), effectOf("s1", run)];
    const undo = sample(
      (now) => effects.filter(() => now < 5000),
      (now) => (now >= 1000 && now < 2000 ? [] : two),
      3000,
    );
    expectSmooth(undo);
    expect(undo.find((f) => f.now >= 900 && f.now < 1000)!.alpha).toBeCloseTo(DIM_ALPHA, 6);
    // faded out and gone while the shapes are away
    expect(undo.find((f) => f.now >= 1000 + LAYER_FADE_OUT_MS + FRAME_MS)!.alpha).toBe(0);
    // back at 2000: starts from 0 at the fixed rate, full again 180 ms later
    const back = undo.filter((f) => f.now >= 2000);
    expect(back[0]!.alpha).toBe(0);
    expect(back.find((f) => f.now >= 2000 + LAYER_FADE_IN_MS + FRAME_MS)!.alpha).toBeCloseTo(
      DIM_ALPHA,
      6,
    );
    expect(back.find((f) => f.now >= 2100)!.cutouts).toBe(2);

    // the shape is not on the canvas until 1500 though the run began at 0
    const lateShape = sample(
      (now) => (now < 5000 ? [effectOf("s0", run)] : []),
      (now) => (now < 1500 ? [] : SHAPES.slice(0, 1)),
      2200,
    );
    expectSmooth(lateShape);
    expect(lateShape.filter((f) => f.now < 1500).every((f) => f.alpha === 0)).toBe(true);
    expect(lateShape.find((f) => f.now >= 1500 + LAYER_FADE_IN_MS + FRAME_MS)!.alpha).toBeCloseTo(
      DIM_ALPHA,
      6,
    );
  });

  test("(3) the fades do not depend on the runs' lengths", () => {
    // a 100 ms run joined by a 5 s run: no 30 ms fade-out, the dim holds
    const short = { id: 1, startTime: 0, duration: 100 };
    const long = { id: 2, startTime: 50, duration: 5000 };
    const a = sample(
      (now) =>
        [
          now < 100 ? effectOf("s0", short) : null,
          now >= 50 && now < 5050 ? effectOf("s1", long) : null,
        ].filter((e): e is PingEffect => e !== null),
      () => SHAPES.slice(0, 2),
      5600,
    );
    expectSmooth(a);
    expect(a.find((f) => f.now >= 200)!.alpha).toBeCloseTo(DIM_ALPHA, 6);
    for (const f of a.filter((f) => f.now >= 200 && f.now <= 5000)) {
      expect(f.alpha, `alpha at ${f.now} ms`).toBeCloseTo(DIM_ALPHA, 6);
    }
    expect(a.find((f) => f.now >= 5050 + 360 + FRAME_MS)!.alpha).toBe(0);

    // a 5 s first run with a 200 ms join at 4 s: the dim never leaves full
    const first = { id: 3, startTime: 0, duration: 5000 };
    const join = { id: 4, startTime: 4000, duration: 200 };
    const b = sample(
      (now) =>
        [
          now < 5000 ? effectOf("s0", first) : null,
          now >= 4000 && now < 4200 ? effectOf("s1", join) : null,
        ].filter((e): e is PingEffect => e !== null),
      () => SHAPES.slice(0, 2),
      5600,
    );
    expectSmooth(b);
    for (const f of b.filter((f) => f.now >= 300 && f.now <= 4990)) {
      expect(f.alpha, `alpha at ${f.now} ms`).toBeCloseTo(DIM_ALPHA, 6);
    }
    expect(b.find((f) => f.now >= 5000 + 360 + FRAME_MS)!.alpha).toBe(0);

    // a lone 100 ms run only gets as far as its time allows: the fade-in is
    // 180 ms whatever the run, so the level peaks near 100/180
    const lone = sample(
      (now) => (now < 100 ? [effectOf("s0", { id: 5, startTime: 0, duration: 100 })] : []),
      () => SHAPES.slice(0, 1),
      800,
    );
    expectSmooth(lone);
    const peak = Math.max(...lone.map((f) => f.alpha));
    expect(peak).toBeLessThan(DIM_ALPHA * (100 / LAYER_FADE_IN_MS) + 1e-6);
    expect(peak).toBeGreaterThan(0.1);
  });

  test("random runs of 50 to 5000 ms, joins, removals and clears: smooth, exact cut-outs, gone in time", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const random = mulberry32(seed);
      const int = (lo: number, hi: number) => lo + Math.floor(random() * (hi - lo + 1));

      // 2 to 8 pings of 1 to 4 shapes at random times, 50 to 5000 ms each
      type Ping = { at: number; ids: string[]; duration: number; stagger: number };
      const pings: Ping[] = Array.from({ length: int(2, 8) }, () => ({
        at: int(0, 4000),
        ids: shuffled(SHAPES.map((s) => s.id), random).slice(0, int(1, 4)),
        duration: int(50, 5000),
        stagger: random() < 0.5 ? 0 : int(50, 200),
      }));
      // 0 to 3 shapes removed, half of them re-added (undo) 1 to 3 s later while
      // the run may still be going; 0 to 2 shapes not on the canvas until a
      // while in (a ping before the shape exists); and the effects cleared once
      // in a third of the runs
      const removals = Array.from({ length: int(0, 3) }, () => {
        const at = int(0, 6000);
        return {
          at,
          readdAt: random() < 0.5 ? at + int(1, 3000) : Infinity,
          id: SHAPES[int(0, SHAPES.length - 1)]!.id,
        };
      });
      const late = Array.from({ length: int(0, 2) }, () => ({
        until: int(100, 3000),
        id: SHAPES[int(0, SHAPES.length - 1)]!.id,
      }));
      const clearAt = random() < 0.33 ? int(500, 6000) : Infinity;
      const horizon =
        Math.max(...pings.map((p) => p.at + p.duration + (p.ids.length - 1) * p.stagger)) +
        LAYER_FADE_OUT_MS +
        4 * FRAME_MS;

      // The effects map as Doodl keeps it: a later ping of a shape replaces its
      // effect; an effect goes when its run is over, or when ping is disabled.
      const live = new Map<string, PingEffect>();
      const pending = [...pings].sort((a, b) => a.at - b.at);
      let runId = 0;
      let cleared = false;
      const effectsAt = (now: number): PingEffect[] => {
        if (!cleared && now >= clearAt) {
          cleared = true;
          live.clear();
        }
        while (pending.length && pending[0]!.at <= now) {
          const p = pending.shift()!;
          if (cleared) continue; // a ping while ping is disabled does nothing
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
        SHAPES.filter(
          (s) =>
            !removals.some((r) => r.id === s.id && r.at <= now && now < r.readdAt) &&
            !late.some((l) => l.id === s.id && now < l.until),
        );

      // An active shape: its effect is live, its run has started and not ended,
      // and the shape is still on the canvas.
      stage = createPingStage();
      const frames: Frame[] = [];
      let lastActiveAt = -Infinity;
      let held: string[] = []; // the last active set, minus removed shapes
      for (let now = 0; now <= horizon; now += FRAME_MS) {
        const shapes = shapesAt(now);
        const effects = effectsAt(now);
        const activeIds = effects
          .filter(
            (e) =>
              shapes.some((s) => s.id === e.shapeId) &&
              now >= e.run!.startTime &&
              now < e.run!.startTime + e.run!.duration,
          )
          .map((e) => e.shapeId);
        if (activeIds.length > 0) {
          lastActiveAt = now;
          held = activeIds;
        } else {
          held = held.filter((id) => shapes.some((s) => s.id === id));
        }
        // with an active shape: exactly the active shapes; otherwise (fading
        // out): the last active set minus removed shapes
        const expectedCutouts = activeIds.length > 0 ? activeIds.length : held.length;
        const f = stage.frame({ now, shapes, effects });
        frames.push({
          now,
          alpha: f.alphas.length ? f.alphas[0]! : 0,
          dims: f.alphas.length,
          cutouts: f.cutouts,
        });
        if (f.alphas.length) {
          expect(f.cutouts, `seed ${seed}: cut-outs at ${now} ms`).toBe(expectedCutouts);
        }
      }
      stage.destroy();
      stage = null;

      expectSmooth(frames, `seed ${seed}: `);
      // gone within 360 ms and a frame of the last active shape ending, being
      // removed or being cleared (the first frame it is no longer active)
      for (const f of frames.filter(
        (f) => f.now >= lastActiveAt + FRAME_MS + LAYER_FADE_OUT_MS + FRAME_MS,
      )) {
        expect(f.alpha, `seed ${seed}: alpha at ${f.now} ms`).toBe(0);
      }
    }
  }, 60_000);
});

interface Frame {
  now: number;
  alpha: number;
  dims: number;
  cutouts: number;
}

/**
 * At most one dim per frame, and no step faster than the fade rates: up by at
 * most 16/180 of the level (alpha 0.5 x that) per 16 ms frame, down by at most
 * 16/360. A dim below alpha 0.01 is not drawn, so a frame may read 0.01 low.
 */
function expectSmooth(frames: Frame[], label = ""): void {
  const tolerance = 0.01 + 1e-6;
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i]!;
    expect(f.dims, `${label}dims at ${f.now} ms`).toBeLessThanOrEqual(1);
    const step = f.alpha - frames[i - 1]!.alpha;
    const limit = (step > 0 ? DIM_ALPHA * RISE_STEP : DIM_ALPHA * FALL_STEP) + tolerance;
    expect(Math.abs(step), `${label}alpha step at ${f.now} ms`).toBeLessThanOrEqual(limit);
  }
}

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
