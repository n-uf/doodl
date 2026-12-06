import { describe, expect, it } from "vitest";
import { DARK_CANVAS, LIGHT_CANVAS, backdropColor, schemeOf, seesThrough } from "../label-halo";

const CLEAR = "rgba(0, 0, 0, 0)";

describe("the colour behind a note's mark, for its text's halo", () => {
  it("is the first background on the way up from the anchor that is not clear", () => {
    expect(backdropColor(["rgb(10, 20, 30)", "rgb(255, 255, 255)"], "light")).toBe("rgb(10, 20, 30)");
    expect(backdropColor([CLEAR, "rgb(250, 250, 247)", CLEAR], "light")).toBe("rgb(250, 250, 247)");
  });

  it("is the root's when every one before it is clear (anchor, its parents, the body)", () => {
    expect(backdropColor([CLEAR, CLEAR, "transparent", "rgb(240, 240, 240)"], "light")).toBe("rgb(240, 240, 240)");
  });

  it("is the dark section's colour when the mark sits in one, whatever the page behind it", () => {
    expect(backdropColor([CLEAR, "rgb(17, 24, 39)", CLEAR, "rgb(255, 255, 255)"], "light")).toBe("rgb(17, 24, 39)");
  });

  it("skips a colour with alpha 0 in any notation, and takes one with some alpha", () => {
    expect(backdropColor(["rgba(255, 0, 0, 0)", "rgb(255 0 0 / 0)", "color(srgb 1 0 0 / 0)", "oklch(0.5 0.1 20 / 0%)", "rgb(9, 9, 9)"], "light")).toBe("rgb(9, 9, 9)");
    expect(backdropColor(["rgba(0, 0, 0, 0.5)", "rgb(255, 255, 255)"], "light")).toBe("rgba(0, 0, 0, 0.5)");
    expect(backdropColor(["rgb(0 0 0 / 50%)"], "light")).toBe("rgb(0 0 0 / 50%)");
  });

  it("falls back to the page's colour scheme when nothing has a colour: white for light, near-black for dark", () => {
    expect(backdropColor([CLEAR, CLEAR], "light")).toBe(LIGHT_CANVAS);
    expect(backdropColor([], "light")).toBe("#fff");
    expect(backdropColor([CLEAR, "transparent"], "dark")).toBe(DARK_CANVAS);
    expect(DARK_CANVAS).toBe("#111");
  });

  it("knows a clear colour: transparent, alpha 0, but not a solid one or one it cannot read", () => {
    expect(seesThrough("transparent")).toBe(true);
    expect(seesThrough(CLEAR)).toBe(true);
    expect(seesThrough("rgba(1, 2, 3, 0.0)")).toBe(true);
    expect(seesThrough("")).toBe(true);
    expect(seesThrough("rgb(0, 0, 0)")).toBe(false);
    expect(seesThrough("rgba(0, 0, 0, 0.01)")).toBe(false);
    expect(seesThrough("lab(50 10 10)")).toBe(false);
  });

  it("reads a page's colour scheme: dark alone, or both with a dark preference; anything else is light", () => {
    expect(schemeOf("dark", false)).toBe("dark");
    expect(schemeOf("light", true)).toBe("light");
    expect(schemeOf("normal", true)).toBe("light");
    expect(schemeOf("light dark", true)).toBe("dark");
    expect(schemeOf("light dark", false)).toBe("light");
    expect(schemeOf("dark light", false)).toBe("light");
  });
});
