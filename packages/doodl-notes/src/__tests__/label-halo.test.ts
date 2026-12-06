import { describe, expect, it } from "vitest";
import { DARK_CANVAS, LIGHT_CANVAS, alphaOf, backdropLayers, schemeOf } from "../label-halo";

const CLEAR = "rgba(0, 0, 0, 0)";
const light = () => "light" as const;
const dark = () => "dark" as const;

describe("the colour behind a note's text, for its halo", () => {
  it("is the first solid background from the top down", () => {
    expect(backdropLayers(["rgb(10, 20, 30)", "rgb(255, 255, 255)"], light)).toEqual(["rgb(10, 20, 30)"]);
    expect(backdropLayers([CLEAR, "rgb(250, 250, 247)", CLEAR], light)).toEqual(["rgb(250, 250, 247)"]);
  });

  it("is the root's when every one before it is clear (the elements, the body)", () => {
    expect(backdropLayers([CLEAR, CLEAR, "transparent", "rgb(240, 240, 240)"], light)).toEqual(["rgb(240, 240, 240)"]);
  });

  it("is the dark section's colour when the text is over one, whatever the page behind it", () => {
    expect(backdropLayers([CLEAR, "rgb(17, 24, 39)", CLEAR, "rgb(255, 255, 255)"], light)).toEqual(["rgb(17, 24, 39)"]);
  });

  it("keeps the translucent layers down to the first solid one, bottom first, to be blended", () => {
    // A card tinted 4% black on a white page: both layers, white first.
    expect(backdropLayers(["rgba(0, 0, 0, 0.04)", CLEAR, "rgb(255, 255, 255)"], light)).toEqual(["rgb(255, 255, 255)", "rgba(0, 0, 0, 0.04)"]);
    // Two tints and a solid under them; what is under the solid does not count.
    expect(backdropLayers(["rgba(255, 0, 0, 0.1)", "rgb(0 0 255 / 50%)", "rgb(9, 9, 9)", "rgba(0, 0, 0, 0.5)"], light)).toEqual(["rgb(9, 9, 9)", "rgb(0 0 255 / 50%)", "rgba(255, 0, 0, 0.1)"]);
    // Nothing solid: the canvas of the page's scheme is the base.
    expect(backdropLayers(["rgba(0, 0, 0, 0.04)", CLEAR], light)).toEqual([LIGHT_CANVAS, "rgba(0, 0, 0, 0.04)"]);
    expect(backdropLayers(["rgba(255, 255, 255, 0.1)"], dark)).toEqual([DARK_CANVAS, "rgba(255, 255, 255, 0.1)"]);
  });

  it("skips a colour with alpha 0 in any notation, and counts an alpha of none as clear", () => {
    expect(backdropLayers(["rgba(255, 0, 0, 0)", "rgb(255 0 0 / 0)", "color(srgb 1 0 0 / 0)", "oklch(0.5 0.1 20 / 0%)", "rgb(255 0 0 / none)", "rgb(9, 9, 9)"], light)).toEqual(["rgb(9, 9, 9)"]);
  });

  it("falls back to the page's colour scheme when nothing has a colour: white for light, near-black for dark; asked only then", () => {
    expect(backdropLayers([CLEAR, CLEAR], light)).toEqual([LIGHT_CANVAS]);
    expect(backdropLayers([], light)).toEqual(["#fff"]);
    expect(backdropLayers([CLEAR, "transparent"], dark)).toEqual([DARK_CANVAS]);
    expect(DARK_CANVAS).toBe("#111");
    let asked = 0;
    backdropLayers(["rgb(1, 2, 3)"], () => (asked++, "light"));
    expect(asked).toBe(0);
  });

  it("reads how much of a colour shows: transparent, alpha 0 or none are clear, a solid one or one it cannot read is solid", () => {
    expect(alphaOf("transparent")).toBe(0);
    expect(alphaOf(CLEAR)).toBe(0);
    expect(alphaOf("rgba(1, 2, 3, 0.0)")).toBe(0);
    expect(alphaOf("")).toBe(0);
    expect(alphaOf("rgb(0 0 0 / none)")).toBe(0);
    expect(alphaOf("rgb(0, 0, 0)")).toBe(1);
    expect(alphaOf("rgba(0, 0, 0, 1)")).toBe(1);
    expect(alphaOf("rgba(0, 0, 0, 0.04)")).toBe(0.04);
    expect(alphaOf("rgb(0 0 0 / 50%)")).toBe(0.5);
    expect(alphaOf("color(srgb 0 0 0 / 0.25)")).toBe(0.25);
    expect(alphaOf("lab(50 10 10)")).toBe(1);
  });

  it("reads a page's colour scheme: dark alone, or both with a dark preference; anything else is light", () => {
    expect(schemeOf("dark", false)).toBe("dark");
    expect(schemeOf("light", true)).toBe("light");
    expect(schemeOf("normal", true)).toBe("light");
    expect(schemeOf("light dark", true)).toBe("dark");
    expect(schemeOf("light dark", false)).toBe("light");
    expect(schemeOf("dark light", false)).toBe("light");
  });

  it("reads the <meta name=color-scheme> tag when the root says nothing (normal), and not otherwise", () => {
    expect(schemeOf("normal", false, "dark")).toBe("dark");
    expect(schemeOf("normal", true, "light dark")).toBe("dark");
    expect(schemeOf("normal", false, "light dark")).toBe("light");
    expect(schemeOf("", false, "dark")).toBe("dark");
    // The root's own value wins.
    expect(schemeOf("light", true, "dark")).toBe("light");
  });
});
