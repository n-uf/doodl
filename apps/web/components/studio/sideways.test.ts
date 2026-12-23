import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { safeBounds } from "./safe-area";
import { HANDHELD_QUERY, NARROW_QUERY, PHONE_QUERY, SIDEWAYS_QUERY } from "./use-media-query";

/** Whether a window of that size matches a list of min / max width and height queries. */
const matches = (query: string, width: number, height: number) =>
  query.split(",").some((one) =>
    [...one.matchAll(/\((min|max)-(width|height):([\d.]+)px\)/g)].every(([, end, side, px]) => {
      const size = side === "width" ? width : height;
      return end === "min" ? size >= Number(px) : size <= Number(px);
    }),
  );

describe("which windows are a phone held sideways", () => {
  it.each([
    ["the small iPhone, with the browser's bars", 667, 331],
    ["its whole screen", 667, 375],
    ["a common Android", 740, 360],
    ["the framed iphone, lying (its screen less the chrome)", 791, 352],
    ["the framed android, lying", 877, 356],
    ["an iPhone", 844, 390],
    ["a large iPhone", 932, 430],
    ["the largest iPhone", 956, 440],
    ["a small desktop window", 760, 500],
  ])("%s: %i x %i", (_name, w, h) => {
    expect(matches(SIDEWAYS_QUERY, w, h)).toBe(true);
    expect(matches(PHONE_QUERY, w, h)).toBe(false);
    expect(matches(HANDHELD_QUERY, w, h)).toBe(true);
    expect(matches(NARROW_QUERY, w, h)).toBe(true);
  });

  it.each([
    ["an upright phone", 390, 844],
    ["a very small one, lying", 568, 320],
    ["a tablet", 768, 1024],
    ["a low and wide desktop window", 1280, 480],
    ["a desktop window that is not low", 900, 520],
  ])("not %s: %i x %i", (_name, w, h) => expect(matches(SIDEWAYS_QUERY, w, h)).toBe(false));

  it("studio.css asks the same, and no width falls between the drawer's rules and the wide sidebar's", () => {
    const css = readFileSync(join(__dirname, "studio.css"), "utf8");
    const queries = [...css.matchAll(/@media ([^{]+)\{/g)].map((m) => m[1]!.trim());
    expect(queries).toContain(SIDEWAYS_QUERY);
    expect(queries).toContain(HANDHELD_QUERY);
    expect(queries.filter((q) => q === NARROW_QUERY).length).toBeGreaterThan(3);
    // a list with another low limit would be a second opinion of what sideways is
    for (const q of queries.filter((one) => /max-height:500/.test(one))) expect([SIDEWAYS_QUERY, HANDHELD_QUERY, NARROW_QUERY]).toContain(q);
    const wide = queries.find((q) => q.includes("900.02px"))!;
    for (const [w, h] of [[900, 400], [901, 400], [960, 500], [961, 400], [901, 501], [900, 900], [1280, 480]] as const) {
      expect(matches(NARROW_QUERY, w, h), `${w}x${h}`).toBe(!matches(wide, w, h));
    }
  });
});

describe("the notch and the home bar", () => {
  it("are read in one place of the CSS", () => {
    for (const file of ["studio.css", "documents.css", "phone-view.css"]) {
      const rules = readFileSync(join(__dirname, file), "utf8").split("\n").filter((line) => line.includes("env(safe-area-inset"));
      expect(rules.filter((line) => !line.startsWith(".dl{--safe-t:"))).toEqual([]);
    }
  });
  it("leave a popup the rest of the window, or its margin where they take less", () => {
    expect(safeBounds(844, 390, { top: 0, right: 59, bottom: 21, left: 59 }, 8)).toEqual({ x: 59, y: 8, w: 726, h: 361 });
    expect(safeBounds(390, 844, { top: 0, right: 0, bottom: 0, left: 0 }, 8)).toEqual({ x: 8, y: 8, w: 374, h: 828 });
  });
});
