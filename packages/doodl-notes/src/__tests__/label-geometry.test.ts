import { describe, expect, it } from "vitest";
import { LABEL_ZONE, defaultSpot, factorFor, keepIn, keepRoom, keepScale, onScreen, resizedFrom, wrapWidth, zone } from "../label-geometry";

const mark = { width: 100, height: 60 };

describe("where a note's text goes", () => {
  it("sits right of the mark, level with its top, when the page has room for its widest line, else below it", () => {
    expect(defaultSpot(mark, 1, 1000)).toEqual({ x: 108, y: 0 });
    expect(defaultSpot(mark, 1, 100 + 8 + 220)).toEqual({ x: 108, y: 0 });
    expect(defaultSpot(mark, 1, 100 + 8 + 219)).toEqual({ x: 0, y: 66 });
    // A bigger text needs more room: the widest line grows with the font.
    expect(defaultSpot(mark, 2, 100 + 8 + 440 - 1)).toEqual({ x: 0, y: 66 });
    expect(wrapWidth(0.5)).toBe(110);
  });

  it("is lined up with the end of the room when it goes below a mark near the edge, and never past the zone's left limit", () => {
    const text = { width: 220, height: 20 };
    // Below the mark (no room on the right), 100 px of room: the text (220 wide) would run 120 px past it.
    const below = defaultSpot(mark, 1, 100);
    expect(below).toEqual({ x: 0, y: 66 });
    expect(keepRoom(below, mark, text, 100)).toEqual({ x: -120, y: 66 });
    // Room enough for it: left as it was (the default place, or the person's own).
    expect(keepRoom(below, mark, text, 220)).toEqual({ x: 0, y: 66 });
    expect(keepRoom({ x: 30, y: 66 }, mark, text, 400)).toEqual({ x: 30, y: 66 });
    // The person's offset is still from the default place: moved right of it, it is stopped at the end too.
    expect(keepRoom({ x: 40, y: 66 }, mark, text, 100)).toEqual({ x: -120, y: 66 });
    // Never further left than the zone allows (48 px past the mark's left edge, by the text's width).
    expect(keepRoom({ x: 0, y: 66 }, mark, text, -500).x).toBe(-LABEL_ZONE - 220);
    // A mark that begins 10 px left of a small screen: the text begins on the screen, also when it does not fit.
    expect(keepRoom({ x: 0, y: 66 }, mark, text, 400, 12).x).toBe(12);
    expect(keepRoom({ x: 0, y: 66 }, mark, text, 200, 12).x).toBe(12);
    // A mark (100 px wide) that has gone off to the left takes its text along: it does not stay at the edge.
    expect(keepRoom({ x: 0, y: 66 }, mark, text, 900, 500).x).toBe(100);
  });

  it("is kept within 48 px of the mark's box on every side, whatever its size", () => {
    const text = { width: 120, height: 20 };
    const z = zone(mark, text);
    expect(LABEL_ZONE).toBe(48);
    expect(z).toEqual({ x: [-168, 148], y: [-68, 108] });
    expect(keepIn({ x: 5000, y: 5000 }, z)).toEqual({ x: 148, y: 108 });
    expect(keepIn({ x: -5000, y: -5000 }, z)).toEqual({ x: -168, y: -68 });
    expect(keepIn({ x: 10, y: 10 }, z)).toEqual({ x: 10, y: 10 });
  });

  it("is narrowed to the window, and left to the zone alone when the mark is out of it", () => {
    // A mark 30 px from the window's left edge: the text (120 wide) may go back 30 px, and forward up to the window's right edge.
    expect(onScreen([-168, 148], 30, 120, 0, 1000)).toEqual([-30, 148]);
    expect(onScreen([-168, 900], 30, 120, 0, 1000)).toEqual([-30, 850]);
    // A scroller shows only 100 to 400 of the window: the text stays inside that.
    expect(onScreen([-168, 900], 150, 120, 100, 400)).toEqual([-50, 130]);
    // The mark is scrolled far off to the left: no place is on screen and in the zone, so the zone holds.
    expect(onScreen([-168, 148], -2000, 120, 0, 1000)).toEqual([-168, 148]);
  });

  it("keeps the opposite corner where it is when it is resized from a corner", () => {
    const box = { x: 200, y: 100, width: 120, height: 40 };
    // From the bottom-right handle: the top-left stays.
    expect(resizedFrom(box, { x: 1, y: 1 }, 2)).toEqual({ x: 200, y: 100 });
    // From the top-left handle: the bottom-right (320, 140) stays, the box doubles toward the top-left.
    expect(resizedFrom(box, { x: 0, y: 0 }, 2)).toEqual({ x: 80, y: 60 });
    // From the top-right: the bottom-left (200, 140) stays.
    expect(resizedFrom(box, { x: 1, y: 0 }, 0.5)).toEqual({ x: 200, y: 120 });
    // From the bottom-left: the top-right (320, 100) stays.
    expect(resizedFrom(box, { x: 0, y: 1 }, 0.5)).toEqual({ x: 260, y: 100 });
  });

  it("grows as the pointer moves away from the opposite corner, along the diagonal", () => {
    const box = { width: 100, height: 50 };
    expect(factorFor(box, { x: 1, y: 1 }, 0, 0)).toBe(1);
    expect(factorFor(box, { x: 1, y: 1 }, 100, 50)).toBe(2);
    expect(factorFor(box, { x: 0, y: 0 }, -100, -50)).toBe(2);
    expect(factorFor(box, { x: 1, y: 1 }, -50, -25)).toBe(0.5);
    // Never to nothing or less.
    expect(factorFor(box, { x: 1, y: 1 }, -5000, -5000)).toBeGreaterThan(0);
  });

  it("keeps a size factor within what a note may have, to two decimals", () => {
    expect(keepScale(0.1)).toBe(0.5);
    expect(keepScale(50)).toBe(8);
    expect(keepScale(1.23456)).toBe(1.23);
  });
});
