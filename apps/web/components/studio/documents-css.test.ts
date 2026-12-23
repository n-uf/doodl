import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MOVE } from "./documents";
import { DRAWER_ROW } from "./documents-rows";
import { NARROW_QUERY, SIDEWAYS_QUERY } from "./use-media-query";

const read = (file: string) => readFileSync(join(__dirname, file), "utf8");
const studio = read("studio.css");
const documents = read("documents.css");

type Rgb = [number, number, number];
const WHITE: Rgb = [255, 255, 255];
const hex = (text: string): Rgb => [1, 3, 5].map((i) => parseInt(text.slice(i, i + 2), 16)) as Rgb;
/** `top` at an opacity over `under`. */
const over = (top: Rgb, alpha: number, under: Rgb): Rgb => top.map((v, i) => v * alpha + under[i]! * (1 - alpha)) as Rgb;
const luminance = (rgb: Rgb) =>
  rgb
    .map((v) => v / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
const contrast = (a: Rgb, b: Rgb) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
};
/** The first group of a pattern; the test fails when the rule is gone. */
const find = (css: string, pattern: RegExp): string => {
  const found = css.match(pattern)?.[1];
  if (found === undefined) throw new Error(`no ${pattern}`);
  return found;
};

describe("white words on the sidebar have a contrast of 4.5:1", () => {
  const sky = (space: string, colour: string) => hex(find(studio, new RegExp(`\\.dl\\[data-space=${space}\\]\\{[^}]*--${colour}:(#[0-9a-f]{6})`)));
  /** the mark of the open row, the lightest thing under words */
  const MARK = Number(find(documents, /\.hl\{[^}]*background:rgba\(255,255,255,([\d.]+)\)/));
  /** the headings are not quite white */
  const HEADING = Number(find(studio, /\.dl \.sh\{[^}]*color:rgba\(255,255,255,([\d.]+)\)/));

  // what the sky can be behind a wide sidebar: its colour at the top left, at the bottom, and between (studio.css .dl.app)
  it.each(["dusk", "ocean", "sage"])("%s, wide", (space) => {
    const [r, g, b, alpha] = find(documents, new RegExp(`data-space=${space}\\]\\{--sbv:rgba\\(([^)]*)\\)`)).split(",").map(Number) as [number, number, number, number];
    for (const colour of ["g0", "g1", "g3"]) {
      const ground = over([r, g, b], alpha, sky(space, colour));
      expect(contrast(WHITE, over(WHITE, MARK, ground)), `${colour}, the open row`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(over(WHITE, HEADING, ground), ground), `${colour}, a heading`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(["dusk", "ocean", "sage"])("%s, in the drawer, even over a white page", (space) => {
    const drawer = find(studio, /\.dl \.sb\{position:absolute;[^}]*background:(linear-gradient\(.*?\));backdrop-filter/);
    const stops = [...drawer.matchAll(/color-mix\(in srgb,color-mix\(in srgb,var\(--g0\) (\d+)%,(#[0-9a-f]{6})\) (\d+)%,transparent\)/g)];
    expect(stops).toHaveLength(2);
    for (const [, share, dark, opacity] of stops) {
      const ground = over(over(sky(space, "g0"), Number(share) / 100, hex(dark!)), Number(opacity) / 100, WHITE);
      expect(contrast(WHITE, over(WHITE, MARK, ground))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(over(WHITE, HEADING, ground), ground)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("documents.css", () => {
  it("asks for the drawer and the sideways phone as the studio does", () => {
    const queries = [...documents.matchAll(/@media ([^{]+)\{/g)].map((m) => m[1]!.trim()).filter((q) => q.includes("width"));
    expect(queries.filter((q) => ![NARROW_QUERY, SIDEWAYS_QUERY].includes(q))).toEqual([expect.stringContaining("900.02px")]);
    expect(queries).toHaveLength(3);
  });

  it("has everything in the drawer at least 36 px high, inside its row", () => {
    const drawer = documents.slice(documents.indexOf(`@media ${NARROW_QUERY}`));
    const place = (name: string) => {
      const rule = find(drawer, new RegExp(`\\.dl \\.docs ${name}\\{([^}]*)\\}`));
      return { top: Number(rule.match(/top:(\d+)px/)?.[1] ?? 0), height: Number(rule.match(/height:(\d+)px/)?.[1] ?? 0) };
    };
    for (const [name, row] of [["\\.tw", DRAWER_ROW.document], ["\\.dx", DRAWER_ROW.document], ["\\.dw \\.sq", DRAWER_ROW.drawing], ["\\.un", DRAWER_ROW.drawing]] as const) {
      const { top, height } = place(name);
      expect(height, name).toBeGreaterThanOrEqual(36);
      expect(top + height, name).toBeLessThanOrEqual(row);
    }
    expect(place("\\.ni").height).toBeGreaterThanOrEqual(32);
    expect(drawer).toMatch(/\.ni\{[^}]*font-size:16px/); // or a phone zooms in on the field
  });

  it("moves in the time and curve of the script", () => {
    expect(documents).toContain(`transition:height ${MOVE / 1000}s var(--ease)`.replace("0.", "."));
    expect(documents).toContain(`translate ${MOVE / 1000}s var(--ease)`.replace("0.", "."));
  });

  it("leaves nothing of the dialog and of the list before it", () => {
    for (const gone of ["modal", "dprow", ".docs button.on"]) expect(studio).not.toContain(gone);
  });
});
