import { describe, expect, it } from "vitest";
import { COLORS, DEFAULT_COLOR, YELLOW, defaultColor, inkOn } from "../palette";

/** WCAG contrast of two `#rrggbb` colours. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string): number => {
    const [r, g, bl] = [1, 3, 5].map((at) => {
      const c = parseInt(hex.slice(at, at + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe("the note colours", () => {
  it("are the six of the design, in the order of the keys 1 to 6", () => {
    expect(COLORS.map(({ name, value }) => `${name} ${value}`)).toEqual([
      "Red #e5484d",
      "Orange #f76b15",
      "Yellow #ffc53d",
      "Green #30a46c",
      "Blue #3e63dd",
      "Purple #8e4ec6",
    ]);
  });

  it("default to red for a drawing and yellow for a highlight", () => {
    expect(defaultColor("drawing")).toBe(DEFAULT_COLOR);
    expect(defaultColor("highlight")).toBe(YELLOW);
  });

  it("carry digits that read on them: black or white, at least 4.5:1", () => {
    for (const { name, value } of COLORS) {
      const ink = inkOn(value) === "#000" ? "#000000" : "#ffffff";
      expect(contrast(ink, value), name).toBeGreaterThanOrEqual(4.5);
    }
  });
});
