/**
 * A text highlight's `text` follows its rects: erase, split, move and merge
 * re-derive it (or flag it stale when there is no text layer), and merging
 * keeps the first shape's metadata.
 *
 * Runs in node: the text layer is replaced by fake character boxes, one
 * 8px-wide, 20px-high box per character of one line starting at x=10.
 */

import { describe, expect, test } from "vitest";
import type { Bounds } from "../../../types/geometry";
import { shapeWantsCapturedText } from "../../common/dispatch";
import { TEXT_HIGHLIGHT_MODULE } from "../module";
import {
  canMergeHighlightShapes,
  mergeHighlightShapes,
  mergeWithExistingHighlights,
} from "../merge";
import { subtractFromExistingHighlights } from "../subtract";
import {
  deriveTextFromRects,
  refreshHighlightText,
  sortRectsInReadingOrder,
  type HighlightTextContext,
} from "../text-derive";
import { transformTextHighlight } from "../transform";
import type { TextHighlightShape } from "../types";

const CHAR_W = 8;
const LINE_H = 20;
const LINE_X = 10;
const LINE_Y = 100;
const FULL = "John Smith Jr";

/** Fake text layer: characters of `line` at known boxes; a rect reads the characters whose center it covers */
function fakeLayer(line: string, top = LINE_Y): HighlightTextContext {
  return {
    textLayer: null,
    scale: 1,
    extractRectText: (rect) => {
      let out = "";
      for (let i = 0; i < line.length; i++) {
        const cx = LINE_X + i * CHAR_W + CHAR_W / 2;
        const cy = top + LINE_H / 2;
        if (
          cx >= rect.x &&
          cx <= rect.x + rect.width &&
          cy >= rect.y &&
          cy <= rect.y + rect.height
        ) {
          out += line[i];
        }
      }
      return out;
    },
  };
}

/** Rect covering characters [from, to) of the line */
function charsRect(from: number, to: number): Bounds {
  return {
    x: LINE_X + from * CHAR_W,
    y: LINE_Y,
    width: (to - from) * CHAR_W,
    height: LINE_H,
  };
}

function highlight(
  rects: Bounds[],
  text: string,
  extra: Record<string, unknown> = {}
): TextHighlightShape {
  return {
    id: "h1",
    type: "text-highlight",
    rects,
    text,
    style: { fill: "#FFEB3B" },
    ...extra,
  } as TextHighlightShape;
}

// =============================================================================
// SUBTRACT
// =============================================================================

describe("subtract re-derives the text from the remaining rects", () => {
  const layer = fakeLayer(FULL);

  test("erasing one character in the middle splits at the gap: no text that skips the erased glyph", () => {
    const shape = highlight([charsRect(0, 13)], FULL);
    // erase the "S": the gap is only 8px, but the erase opened it
    const result = subtractFromExistingHighlights([charsRect(5, 6)], [shape], {
      textContext: layer,
    });

    expect(result.modifiedShapes).toHaveLength(1);
    expect(result.splitShapes).toHaveLength(1);
    const texts = [result.modifiedShapes[0]!, result.splitShapes[0]!].map(
      (s) => s.text
    );
    expect(texts).toEqual(["John", "mith Jr"]);
    // every piece is a real substring of the layer
    for (const t of texts) expect(FULL).toContain(t);
    expect(result.modifiedShapes[0]!.rects).toHaveLength(1);
    expect(result.splitShapes[0]!.rects).toHaveLength(1);
  });

  test("a gap that existed before the erase stays connected (10px rule)", () => {
    // two rects 8px apart, as drawn: "John" and "Smith "
    const shape = highlight([charsRect(0, 4), charsRect(5, 11)], "John Smith");
    // erase the trailing "h " of "Smith ": nothing opens between the two rects
    const result = subtractFromExistingHighlights([charsRect(9, 11)], [shape], {
      textContext: layer,
    });

    expect(result.splitShapes).toEqual([]);
    expect(result.modifiedShapes[0]!.rects).toHaveLength(2);
    expect(result.modifiedShapes[0]!.text).toBe("John Smit");
  });

  test("erasing the tail of a highlight", () => {
    const shape = highlight([charsRect(0, 13)], FULL);
    const result = subtractFromExistingHighlights([charsRect(10, 13)], [shape], {
      textContext: layer,
    });

    expect(result.modifiedShapes[0]!.text).toBe("John Smith");
  });

  test("the anchor is dropped from the modified shape whenever its rects changed", () => {
    const shape = highlight([charsRect(0, 13)], FULL, {
      anchor: { startOffset: 0, endOffset: 13 },
    });
    const result = subtractFromExistingHighlights([charsRect(10, 13)], [shape], {
      textContext: layer,
    });
    expect(result.modifiedShapes[0]!.anchor).toBeUndefined();
    expect("anchor" in result.modifiedShapes[0]!).toBe(false);
  });

  test("splitting into two groups gives each piece its own text, no placeholders", () => {
    const shape = highlight([charsRect(0, 13)], FULL, {
      metadata: { linkId: "L1" },
      behavior: "interactive",
      anchor: { startOffset: 0, endOffset: 13 },
    });
    // erase "Smith": the pieces are further apart than the connection gap
    const result = subtractFromExistingHighlights([charsRect(5, 10)], [shape], {
      textContext: layer,
    });

    expect(result.removedIds).toEqual([]);
    expect(result.modifiedShapes).toHaveLength(1);
    expect(result.splitShapes).toHaveLength(1);

    const [main] = result.modifiedShapes;
    const [split] = result.splitShapes;
    expect(main!.text).toBe("John");
    expect(split!.text).toBe("Jr");
    expect(`${main!.text}${split!.text}`).not.toMatch(/\[|\.\.\./);
    expect(main!.textStale).toBeUndefined();
    expect(split!.textStale).toBeUndefined();

    // the split piece is a new shape that keeps the consumer's data
    expect(split!.id).not.toBe(main!.id);
    expect((split as TextHighlightShape & { metadata?: unknown }).metadata).toEqual({
      linkId: "L1",
    });
    expect(split!.behavior).toBe("interactive");
    expect(split!.anchor).toBeUndefined();
    expect(main!.anchor).toBeUndefined();
  });

  test("without a text layer the stored text is kept and marked stale", () => {
    const shape = highlight([charsRect(0, 13)], FULL);

    const single = subtractFromExistingHighlights([charsRect(10, 13)], [shape]);
    expect(single.modifiedShapes[0]!.text).toBe(FULL);
    expect(single.modifiedShapes[0]!.textStale).toBe(true);

    const split = subtractFromExistingHighlights([charsRect(5, 10)], [shape]);
    expect(split.modifiedShapes[0]!.text).toBe(FULL);
    expect(split.modifiedShapes[0]!.textStale).toBe(true);
    expect(split.splitShapes[0]!.text).toBe(FULL);
    expect(split.splitShapes[0]!.textStale).toBe(true);
  });

  test("a text layer that finds nothing under the rects marks the text stale", () => {
    const shape = highlight([charsRect(0, 13)], FULL);
    const empty: HighlightTextContext = {
      textLayer: null,
      scale: 1,
      extractRectText: () => "",
    };
    const result = subtractFromExistingHighlights([charsRect(10, 13)], [shape], {
      textContext: empty,
    });
    expect(result.modifiedShapes[0]!.text).toBe(FULL);
    expect(result.modifiedShapes[0]!.textStale).toBe(true);
  });
});

// =============================================================================
// TRANSFORM
// =============================================================================

describe("transform", () => {
  test("re-derives the text from the moved rects", () => {
    const shape = highlight([charsRect(0, 4)], "John");
    // move six characters to the right: the rect now covers "mith"
    const moved = transformTextHighlight(
      shape,
      { x: 6 * CHAR_W, y: 0 },
      fakeLayer(FULL)
    );
    expect(moved.rects[0]!.x).toBe(LINE_X + 6 * CHAR_W);
    expect(moved.text).toBe("mith");
    expect(moved.textStale).toBeUndefined();
  });

  test("without a text layer the moved shape is marked stale", () => {
    const shape = highlight([charsRect(0, 4)], "John");
    const moved = transformTextHighlight(shape, { x: 48, y: 0 });
    expect(moved.text).toBe("John");
    expect(moved.textStale).toBe(true);
  });

  test("a zero move changes nothing", () => {
    const shape = highlight([charsRect(0, 4)], "John");
    const moved = transformTextHighlight(shape, { x: 0, y: 0 });
    expect(moved.textStale).toBeUndefined();
  });

  test("a host-added highlight keeps its text on addShape and a style-only updateShape", () => {
    // Doodl's addShape/updateShape/drag-frame paths re-extract and overwrite
    // `text` only for shapes whose module sets capturesTextOnTransform (the
    // gate is shapeWantsCapturedText). Host search terms must not be rewritten.
    expect(TEXT_HIGHLIGHT_MODULE.capturesTextOnTransform).not.toBe(true);
    const hostShape = highlight([charsRect(0, 5)], "Hello");
    expect(shapeWantsCapturedText(hostShape)).toBe(false);
    // style-only update: the shape's text is untouched by the module
    const restyled = { ...hostShape, style: { fill: "#f00" } };
    expect(shapeWantsCapturedText(restyled)).toBe(false);
    expect(restyled.text).toBe("Hello");
  });
});

// =============================================================================
// MERGE
// =============================================================================

describe("merge", () => {
  test("keeps both texts when their lengths differ by more than 2x", () => {
    const a = highlight([charsRect(0, 1)], "J");
    const b = { ...highlight([charsRect(1, 13)], "ohn Smith Jr"), id: "h2" };

    // with a text layer: derived from the merged rect
    const derived = mergeHighlightShapes(a, b, { textContext: fakeLayer(FULL) });
    expect(derived.rects).toHaveLength(1);
    expect(derived.text).toBe(FULL);
    expect(derived.textStale).toBeUndefined();

    // without one: neither text is dropped, and the result is flagged
    const fallback = mergeHighlightShapes(a, b);
    expect(fallback.text).toContain("J");
    expect(fallback.text).toContain("ohn Smith Jr");
    expect(fallback.textStale).toBe(true);
  });

  test("without a text layer, texts are combined in reading order", () => {
    const first = highlight([charsRect(0, 4)], "John");
    const second = { ...highlight([charsRect(5, 10)], "Smith"), id: "h2" };
    // the second shape is passed first: the text still reads left to right
    const merged = mergeHighlightShapes(second, first);
    expect(merged.text).toBe("John Smith");
  });

  test("a highlight inside another keeps the text exact (not stale)", () => {
    const outer = highlight([charsRect(0, 13)], FULL);
    const inner = { ...highlight([charsRect(5, 10)], "Smith"), id: "h2" };
    const merged = mergeHighlightShapes(outer, inner);
    expect(merged.text).toBe(FULL);
    expect(merged.textStale).toBeUndefined();
  });

  test("equal texts over different rects are stale, never an invented repeat", () => {
    const a = highlight([charsRect(0, 2)], "ha");
    const b = { ...highlight([charsRect(2, 4)], "ha"), id: "h2" };

    // text layer: the union covers "haha"
    const derived = mergeHighlightShapes(a, b, { textContext: fakeLayer("haha") });
    expect(derived.text).toBe("haha");
    expect(derived.textStale).toBeUndefined();

    // no text layer: one copy (matches the layer), flagged stale
    const fallback = mergeHighlightShapes(a, b);
    expect(fallback.text).toBe("ha");
    expect(fallback.textStale).toBe(true);

    // same for a single letter ("aa" must not become "a a")
    const aa = mergeHighlightShapes(
      highlight([charsRect(0, 1)], "a"),
      { ...highlight([charsRect(1, 2)], "a"), id: "h2" }
    );
    expect(aa.text).toBe("a");
    expect(aa.textStale).toBe(true);

    // the very same rect twice is exact
    const same = mergeHighlightShapes(a, { ...a, id: "h3" });
    expect(same.text).toBe("ha");
    expect(same.textStale).toBeUndefined();
  });

  test("a missing behavior equals the default preset", () => {
    const implicit = highlight([charsRect(0, 5)], "John ");
    const explicit = {
      ...highlight([charsRect(4, 10)], " Smith", { behavior: "interactive" }),
      id: "h2",
    } as TextHighlightShape;
    expect(canMergeHighlightShapes(implicit, explicit)).toBe(true);
    expect(canMergeHighlightShapes(explicit, implicit)).toBe(true);

    const backdrop = {
      ...explicit,
      behavior: "backdrop",
    } as TextHighlightShape;
    expect(canMergeHighlightShapes(implicit, backdrop)).toBe(false);
  });

  test("keeps every field of the first shape", () => {
    const a = highlight([charsRect(0, 4)], "John", {
      metadata: { linkId: "L1" },
      behavior: "interactive",
      anchor: { startOffset: 0, endOffset: 4 },
      extra: 42,
    });
    const b = {
      ...highlight([charsRect(4, 10)], " Smith", {
        metadata: { linkId: "L1" },
        behavior: "interactive",
        anchor: { startOffset: 0, endOffset: 4 },
      }),
      id: "h2",
    };

    const merged = mergeHighlightShapes(a, b, { textContext: fakeLayer(FULL) });
    expect(merged.id).toBe("h1");
    expect(merged.style).toEqual(a.style);
    expect(merged.behavior).toBe("interactive");
    expect(merged.anchor).toEqual({ startOffset: 0, endOffset: 4 });
    expect((merged as unknown as Record<string, unknown>).metadata).toEqual({
      linkId: "L1",
    });
    expect((merged as unknown as Record<string, unknown>).extra).toBe(42);
    expect(merged.text).toBe("John Smith");
  });

  test("mergeWithExistingHighlights merges highlights with equal metadata (key order aside)", () => {
    const existing = {
      ...highlight([charsRect(4, 10)], " Smith", {
        metadata: { linkId: "L1", tags: ["a", "b"] },
      }),
      id: "h2",
    };
    const incoming = highlight([charsRect(0, 5)], "John ", {
      metadata: { tags: ["a", "b"], linkId: "L1" },
    });

    const result = mergeWithExistingHighlights(incoming, [existing], {
      textContext: fakeLayer(FULL),
    });
    expect(result.mergedIds).toEqual(["h2"]);
    expect(result.shape.text).toBe("John Smith");
    expect(
      (result.shape as unknown as Record<string, unknown>).metadata
    ).toEqual({ linkId: "L1", tags: ["a", "b"] });
  });

  test("highlights with different metadata, behavior or anchor are not merged", () => {
    const base = highlight([charsRect(0, 5)], "John ", {
      metadata: { linkId: "L1" },
    });
    const existing = (extra: Record<string, unknown>) =>
      ({
        ...highlight([charsRect(4, 10)], " Smith", extra),
        id: "h2",
      }) as TextHighlightShape;

    const differentMetadata = existing({ metadata: { linkId: "L2" } });
    const noMetadata = existing({});
    const differentBehavior = existing({
      metadata: { linkId: "L1" },
      behavior: "backdrop",
    });
    const differentAnchor = existing({
      metadata: { linkId: "L1" },
      anchor: { startOffset: 1, endOffset: 2 },
    });

    for (const other of [
      differentMetadata,
      noMetadata,
      differentBehavior,
      differentAnchor,
    ]) {
      expect(canMergeHighlightShapes(base, other)).toBe(false);
      const result = mergeWithExistingHighlights(base, [other]);
      expect(result.mergedIds).toEqual([]);
      expect(result.shape).toBe(base);
    }
  });
});

// =============================================================================
// DERIVATION
// =============================================================================

describe("deriveTextFromRects / refreshHighlightText", () => {
  const layer = fakeLayer(FULL);

  test("reads rects in reading order and joins pieces", () => {
    const text = deriveTextFromRects([charsRect(11, 13), charsRect(0, 4)], layer);
    expect(text).toBe("John Jr");
  });

  test("touching rects on a row join without a space", () => {
    expect(deriveTextFromRects([charsRect(0, 2), charsRect(2, 4)], layer)).toBe(
      "John"
    );
  });

  test("the separator between touching rects is decided from the untrimmed text", () => {
    // "John " + "Smith": the space stays, never "JohnSmith"
    expect(deriveTextFromRects([charsRect(0, 5), charsRect(5, 10)], layer)).toBe(
      "John Smith"
    );
    // "Jo" + "hn": no space invented
    expect(deriveTextFromRects([charsRect(0, 2), charsRect(2, 4)], layer)).toBe(
      "John"
    );
    // "John" + " " + "Smith": a whitespace-only piece still separates
    expect(
      deriveTextFromRects(
        [charsRect(0, 4), charsRect(4, 5), charsRect(5, 10)],
        layer
      )
    ).toBe("John Smith");
  });

  test("rows are grouped by the larger of the two rect heights", () => {
    const small: Bounds = { x: 50, y: 100, width: 10, height: 4 };
    const tall: Bounds = { x: 10, y: 100, width: 10, height: 20 };
    expect(sortRectsInReadingOrder([small, tall])).toEqual([tall, small]);
  });

  test("a rect covered by another adds no repeated text", () => {
    expect(
      deriveTextFromRects([charsRect(0, 13), charsRect(5, 10)], layer)
    ).toBe(FULL);
  });

  test("returns null without a text layer, with no rects, or when extraction throws", () => {
    expect(deriveTextFromRects([charsRect(0, 4)], null)).toBeNull();
    expect(
      deriveTextFromRects([charsRect(0, 4)], { textLayer: null, scale: 1 })
    ).toBeNull();
    expect(deriveTextFromRects([], layer)).toBeNull();
    expect(
      deriveTextFromRects([charsRect(0, 4)], {
        textLayer: null,
        scale: 1,
        extractRectText: () => {
          throw new Error("no layout");
        },
      })
    ).toBeNull();
  });

  test("stale flag: set without a text layer, cleared once the text is derived", () => {
    const shape = highlight([charsRect(0, 4)], "old text");

    const stale = refreshHighlightText(shape, null);
    expect(stale.text).toBe("old text");
    expect(stale.textStale).toBe(true);

    const fresh = refreshHighlightText(stale, layer);
    expect(fresh.text).toBe("John");
    expect("textStale" in fresh).toBe(false);
  });
});
