/**
 * The text-highlight marker painter caches Path2D objects. The cache key carries the
 * settings that shape a path, as resolved for the draw: the page-wide default as it is
 * now, with the fields a document sets itself (the render context) over it. A change of
 * the page-wide settings also drops the cache, and the same highlight is drawn with the
 * new look; two looks share a path only within the key's 0.5 px rounding of each layer's
 * rect (glowExpand, or the inset from centerInset (a fraction of the height), less than
 * 0.25 px apart; each edge is off by under 0.25 px).
 *
 * Node has no Path2D, so a recording stand-in logs every path call, and a
 * recording context logs each fill with the ops of the path it filled.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { runWithShapeRenderContext } from "../shapes/common/utils/render-context";
import {
  clearPathCache,
  DEFAULT_MARKER_SETTINGS,
  getPathCacheSize,
  markerSettings,
  renderTextHighlight,
  resetMarkerSettings,
  setMarkerSettings,
} from "../shapes/text-highlight/render";
import type { TextHighlightShape } from "../shapes/text-highlight/types";

class RecordingPath2D {
  readonly ops: string[] = [];
  moveTo(x: number, y: number): void {
    this.ops.push(`M${x},${y}`);
  }
  lineTo(x: number, y: number): void {
    this.ops.push(`L${x},${y}`);
  }
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void {
    this.ops.push(`Q${cx},${cy},${x},${y}`);
  }
  closePath(): void {
    this.ops.push("Z");
  }
}

/** Each fill, as the ops of the path it filled joined to one string. */
function recordingContext(): { ctx: CanvasRenderingContext2D; fills: string[] } {
  const fills: string[] = [];
  const target: Record<string, unknown> = {
    save() {},
    restore() {},
    fill(path: RecordingPath2D) {
      fills.push(path.ops.join(" "));
    },
  };
  return { ctx: target as unknown as CanvasRenderingContext2D, fills };
}

function highlight(x: number, y = 10): TextHighlightShape {
  return {
    id: `h-${x}-${y}`,
    type: "text-highlight",
    rects: [{ x, y, width: 120, height: 18 }],
    text: "marked",
    style: { fill: "#ffe600" },
  } as unknown as TextHighlightShape;
}

const globalWithPath = globalThis as unknown as { Path2D?: unknown };
let savedPath2D: unknown;

beforeAll(() => {
  savedPath2D = globalWithPath.Path2D;
  globalWithPath.Path2D = RecordingPath2D;
  return () => {
    globalWithPath.Path2D = savedPath2D;
  };
});

beforeEach(() => {
  resetMarkerSettings();
  clearPathCache();
});

afterEach(() => {
  resetMarkerSettings();
  clearPathCache();
});

describe("marker path cache and marker settings", () => {
  test("the same highlight is drawn with the new look after setMarkerSettings", () => {
    const shape = highlight(40);

    const before = recordingContext();
    renderTextHighlight(before.ctx, shape);
    expect(before.fills).toHaveLength(3);
    expect(getPathCacheSize()).toBe(3);

    // A second draw with the same settings is served by the cache: same paths.
    const again = recordingContext();
    renderTextHighlight(again.ctx, shape);
    expect(again.fills).toEqual(before.fills);

    setMarkerSettings({ waveAmplitude: 4.5, endTaper: 0.6 });
    expect(getPathCacheSize()).toBe(0);

    const after = recordingContext();
    renderTextHighlight(after.ctx, shape);
    expect(after.fills).toHaveLength(3);
    for (let i = 0; i < 3; i++) {
      expect(after.fills[i]).not.toEqual(before.fills[i]);
    }
  });

  test("resetMarkerSettings brings the default look back", () => {
    const shape = highlight(40);
    const original = recordingContext();
    renderTextHighlight(original.ctx, shape);

    setMarkerSettings({ edgeSegments: 14 });
    const changed = recordingContext();
    renderTextHighlight(changed.ctx, shape);
    expect(changed.fills).not.toEqual(original.fills);

    resetMarkerSettings();
    expect(getPathCacheSize()).toBe(0);
    const restored = recordingContext();
    renderTextHighlight(restored.ctx, shape);
    expect(restored.fills).toEqual(original.fills);
  });

  test("the cache stays at or below 500 paths", () => {
    const { ctx } = recordingContext();
    // 3 paths per rect: 300 distinct highlights ask for 900 paths.
    for (let i = 0; i < 300; i++) {
      renderTextHighlight(ctx, highlight(i * 7, 10 + i));
      expect(getPathCacheSize()).toBeLessThanOrEqual(500);
    }
    expect(getPathCacheSize()).toBe(500);

    setMarkerSettings({ glowExpand: 3 });
    expect(getPathCacheSize()).toBe(0);
    renderTextHighlight(ctx, highlight(5));
    expect(getPathCacheSize()).toBe(3);
  });
});

describe("the cache key carries the marker settings in effect", () => {
  const other = { ...DEFAULT_MARKER_SETTINGS, waveAmplitude: 4.5, endTaper: 0.6 };

  function draw(shape: TextHighlightShape, settings?: Partial<typeof other>): string[] {
    const { ctx, fills } = recordingContext();
    if (settings) {
      runWithShapeRenderContext(
        { enablePixelSnapping: true, scale: 1, markerSettings: settings },
        () => renderTextHighlight(ctx, shape)
      );
    } else {
      renderTextHighlight(ctx, shape);
    }
    return fills;
  }

  test("the settings of the render context draw the mark, not the page-wide default", () => {
    const shape = highlight(40);
    const byDefault = draw(shape);
    const own = draw(shape, other);
    expect(own).toHaveLength(3);
    for (let i = 0; i < 3; i++) expect(own[i]).not.toEqual(byDefault[i]);
    // and outside that render the default is back
    expect(draw(shape)).toEqual(byDefault);
  });

  // one test per field in the key: changing only that field never reuses a path
  for (const [field, value] of [
    ["edgeSegments", 12],
    ["waveAmplitude", 4.5],
    ["endTaper", 0.6],
    ["capsuleRatio", 0.2],
  ] as const) {
    test(`two settings that differ only in ${field} never share a path`, () => {
      const shape = highlight(40);
      const byDefault = draw(shape);
      expect(getPathCacheSize()).toBe(3);
      draw(shape, { [field]: value });
      expect(getPathCacheSize()).toBe(6);
      // each look is stable when drawn again, from the cache
      expect(draw(shape, { [field]: value })).toEqual(draw(shape, { [field]: value }));
      expect(draw(shape)).toEqual(byDefault);
      expect(getPathCacheSize()).toBe(6);
    });
  }

  test("a field that is present but undefined is not set: the default is used, never NaN", () => {
    const shape = highlight(40);
    const byDefault = draw(shape);
    expect(draw(shape, { waveAmplitude: undefined, endTaper: undefined })).toEqual(byDefault);
    expect(getPathCacheSize()).toBe(3);
  });

  test("two settings never share a path: neither one's cached paths serve the other", () => {
    const shape = highlight(40);
    const byDefault = draw(shape);
    expect(getPathCacheSize()).toBe(3);
    const own = draw(shape, other);
    // three new paths beside the three of the default, not three reused
    expect(getPathCacheSize()).toBe(6);
    // each look is stable when drawn again, from the cache
    expect(draw(shape, other)).toEqual(own);
    expect(draw(shape)).toEqual(byDefault);
    expect(getPathCacheSize()).toBe(6);
  });

  test("two documents drawing in turn keep their own looks", () => {
    const shape = highlight(60, 30);
    const wavy = { ...DEFAULT_MARKER_SETTINGS, waveAmplitude: 5 };
    const flat = { ...DEFAULT_MARKER_SETTINGS, waveAmplitude: 0 };
    const a1 = draw(shape, wavy);
    const b1 = draw(shape, flat);
    expect(a1).not.toEqual(b1);
    expect(draw(shape, wavy)).toEqual(a1);
    expect(draw(shape, flat)).toEqual(b1);
  });

  test("only the fields a document sets are its own: the others follow the page-wide default as it is when drawing", () => {
    const shape = highlight(40);
    const own = { waveAmplitude: 4.5 };
    const withDefault = draw(shape, own);
    // the default moves: a document that does not set endTaper draws with the new one
    markerSettings.endTaper = 0.6;
    const moved = draw(shape, own);
    expect(moved).not.toEqual(withDefault);
    // and the same as one that sets both
    expect(moved).toEqual(draw(shape, { waveAmplitude: 4.5, endTaper: 0.6 }));
    // a field the document sets wins over the default
    markerSettings.waveAmplitude = 0;
    expect(draw(shape, own)).toEqual(moved);
  });

  test("an empty set of own fields draws the page-wide default", () => {
    const shape = highlight(40);
    expect(draw(shape, {})).toEqual(draw(shape));
  });

  // glowExpand and centerInset are not key fields: buildMarkerPath does not read them, they
  // move the rect of one layer, and the rect is in the key. So only that layer gets a new path
  // and the look still changes.
  test("glowExpand moves only the glow layer: one new path, a different drawing", () => {
    const shape = highlight(40);
    const byDefault = draw(shape);
    expect(getPathCacheSize()).toBe(3);
    const wider = draw(shape, { glowExpand: 4 });
    expect(getPathCacheSize()).toBe(4);
    expect(wider).not.toEqual(byDefault);
    expect(draw(shape)).toEqual(byDefault);
    expect(draw(shape, { glowExpand: 4 })).toEqual(wider);
    expect(getPathCacheSize()).toBe(4);
  });

  test("centerInset moves only the center layer: one new path, a different drawing", () => {
    const shape = highlight(40);
    const byDefault = draw(shape);
    // the inset is capped at 2 px, so a smaller value than the default is the one that differs
    const deeper = draw(shape, { centerInset: 0.02 });
    expect(getPathCacheSize()).toBe(4);
    expect(deeper).not.toEqual(byDefault);
    expect(draw(shape)).toEqual(byDefault);
    expect(draw(shape, { centerInset: 0.02 })).toEqual(deeper);
    expect(getPathCacheSize()).toBe(4);
  });

  test("settings that do not shape a path (opacities, glow) share the cached paths", () => {
    const shape = highlight(40);
    draw(shape);
    draw(shape, { ...DEFAULT_MARKER_SETTINGS, mainOpacity: 0.2, glowOpacity: 0.1 });
    expect(getPathCacheSize()).toBe(3);
  });

  test("a change made straight on the exported object no longer reads stale paths", () => {
    const shape = highlight(40);
    const before = draw(shape);
    // no setMarkerSettings, so nothing clears the cache
    markerSettings.waveAmplitude = 4.5;
    markerSettings.endTaper = 0.6;
    const after = draw(shape);
    for (let i = 0; i < 3; i++) expect(after[i]).not.toEqual(before[i]);
  });
});
