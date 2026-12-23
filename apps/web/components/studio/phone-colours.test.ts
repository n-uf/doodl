import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * The teaser's words lie on the document area with nothing behind them: the sky (three glows on a ground, darkened in the
 * dark theme) under the area's own veil. This draws that background point by point from the numbers in the CSS, and
 * measures every text on it (WCAG contrast) where it is worst.
 */
const read = (file: string) => readFileSync(join(__dirname, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const studio = read("studio.css");
const view = read("phone-view.css");
const stage = readFileSync(join(__dirname, "../../../phone-pocket/src/stage.css"), "utf8");

type Rgb = [number, number, number];
type Rgba = [...Rgb, number];
const colour = (text: string): Rgba => {
  if (text.startsWith("#")) {
    const hex = text.length === 4 ? text.replace(/[^#]/g, "$&$&") : text;
    return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 1];
  }
  const [r = 0, g = 0, b = 0, a = 1] = text.match(/[\d.]+/g)!.map(Number);
  return [r, g, b, a];
};
/** The value of a custom property in the last rule whose selector is this one. */
const value = (css: string, selector: string, name: string): string => {
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.split(",").some((s) => s.trim() === selector));
  const found = rules.map((m) => new RegExp(`${name}:([^;}]+)`).exec(m[2]!)?.[1]).filter(Boolean);
  if (!found.length) throw new Error(`${selector} has no ${name}`);
  return found.at(-1)!.trim();
};
const over = ([r, g, b, a]: Rgba, under: Rgb): Rgb => [r * a + under[0] * (1 - a), g * a + under[1] * (1 - a), b * a + under[2] * (1 - a)];
const light = (c: Rgb) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

/** The glows of `--pv-sky`, the topmost first: radii, centre and end in parts of the area, and their colour. */
const glows = [...value(view, ".dl", "--pv-sky").matchAll(/radial-gradient\(([\d.]+)% ([\d.]+)% at ([\d.]+)% ([\d.]+)%,var\((--g\d)\) 0,transparent ([\d.]+)%\)/g)].map((m) => ({
  at: [1, 2, 3, 4, 6].map((i) => Number(m[i]) / 100) as [number, number, number, number, number],
  name: m[5]!,
}));

const grid = (from: number, to: number, steps: number) => Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps);
const within = (v: number) => Math.min(1, Math.max(0, v));
/**
 * Where it is measured, in parts of the area: a grid over all of it with its edges (the glows are smooth), the middle of
 * each glow, or the edge nearest to it, and a closer grid where the teaser stands beside or under the phone.
 */
const spots: [number, number][] = [
  ...grid(0, 1, 16).flatMap((x) => grid(0, 1, 16).map((y): [number, number] => [x, y])),
  ...glows.map(({ at: [, , cx, cy] }): [number, number] => [within(cx), within(cy)]),
  ...grid(0.02, 0.4, 10).flatMap((x) => grid(0.25, 0.95, 10).map((y): [number, number] => [x, y])),
];

/** The colour behind the words at each spot. Every colour is read from the CSS once. */
function background(theme: string, space: string): Rgb[] {
  const g = (name: string) => colour(value(studio, `.dl[data-space=${space}]`, name));
  const shade = colour(value(studio, `.dl[data-theme=${theme}]`, "--shade"));
  const veil = colour(value(studio, `.dl[data-theme=${theme}]`, "--pdfbg"));
  const ground = over(g("--g0"), [0, 0, 0]);
  const layers = [...glows].reverse().map(({ at, name }) => ({ at, colour: g(name) }));
  return spots.map(([x, y]) => {
    let c = ground;
    for (const { at: [rx, ry, cx, cy, end], colour: [r, gr, b] } of layers) {
      const strength = Math.max(0, 1 - Math.hypot((x - cx) / rx, (y - cy) / ry) / end);
      c = over([r, gr, b, strength], c);
    }
    return over(veil, over(shade, c));
  });
}

/** The least contrast of each text over all spots, with the quiet line in this strength. */
function worstOf(theme: string, space: string, quiet = 0.84) {
  const root = theme === "dark" ? ".dl[data-theme=dark] .pv-stage" : ".dl .pv-stage";
  const [r, g, b] = colour(value(view, root, "--pp-text"));
  const text = (a: number): Rgba => [r, g, b, a];
  const [or, og, ob] = colour(value(view, root, "--pp-on-text"));
  const worst = { headline: 99, quiet: 99, button: 99, "button under the pointer": 99, "command under the pointer": 99 };
  for (const under of background(theme, space)) {
    const least = (name: keyof typeof worst, fore: Rgb, back: Rgb) => (worst[name] = Math.min(worst[name], contrast(fore, back)));
    least("headline", [r, g, b], under);
    least("quiet", over(text(quiet), under), under);
    least("button", [or, og, ob], [r, g, b]);
    least("button under the pointer", [or, og, ob], over(text(0.86), under));
    least("command under the pointer", [r, g, b], over(text(0.08), under));
  }
  return worst;
}

describe("the teaser's words on the sky", () => {
  it("reads the sky and the texts' strengths from the CSS", () => {
    expect(glows.map((g) => g.name)).toEqual(["--g1", "--g2", "--g3"]);
    expect(stage).toContain(".pp-teaser p{color:color-mix(in srgb,var(--pp-text,currentColor) 84%,transparent)}");
    expect(stage).toContain(".pp-get:hover{background:color-mix(in srgb,var(--pp-text,#1c1a1e) 86%,transparent)}");
    expect(stage).toContain(".pp-install:hover{background:color-mix(in srgb,var(--pp-text,currentColor) 8%,transparent)}");
  });

  it.each(["light", "dark"].flatMap((t) => ["dusk", "ocean", "sage"].map((s) => [t, s] as const)))("%s, %s: at least 4.5 to 1 everywhere, at rest and under the pointer", (theme, space) => {
    for (const [name, v] of Object.entries(worstOf(theme, space))) expect(v, `${name} ${v.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
  });

  // 4.65 was measured on a closer grid, a point every 2.5 % of the area: the spots above find the same worst place
  it("finds the worst place, and there a quiet line that is too faint", () => {
    expect(worstOf("light", "dusk", 0.78).quiet).toBeCloseTo(4.65, 1);
    expect(worstOf("light", "dusk", 0.75).quiet).toBeLessThan(4.5);
  });
});
