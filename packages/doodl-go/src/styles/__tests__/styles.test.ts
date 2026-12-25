/**
 * The rules the Folio stylesheets keep, read from the CSS text: no browser needed.
 * Overflow, control geometry and how it looks at the five sizes are for the Playwright suite.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// `pako` is a dev dependency of the workspace root, as in scripts/api-report.mjs: the same size on every machine.
const rootRequire = createRequire(new URL("../../../../../package.json", import.meta.url));
const { gzip } = rootRequire("pako") as { gzip: (data: Uint8Array, options: { level: number }) => Uint8Array };

const LAYERS =
  "@layer theme, base, doodl-go.tokens, doodl-go.base, doodl-go.blocks, doodl-go.pdf, components, utilities;";
/** The same steps as STUDIO_BREAKPOINTS in ./headless. */
const BREAKPOINTS = { width: [560, 860, 1180, 1320], height: [440, 680] };
const BUDGETS = { "tokens.css": 1400, "styles.css": 7500, "pdf.css": 1800 };
type FileName = keyof typeof BUDGETS;
const FILES = Object.keys(BUDGETS) as FileName[];

const read = (name: FileName) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const source = Object.fromEntries(FILES.map((name) => [name, read(name)])) as Record<FileName, string>;
/** Without comments: a rule named in a comment is not a rule. */
const css = Object.fromEntries(
  FILES.map((name) => [name, source[name].replace(/\/\*[\s\S]*?\*\//g, "")]),
) as Record<FileName, string>;

/** The text between the braces that follow `head`. */
function block(text: string, head: string): string {
  const at = text.indexOf(head);
  if (at < 0) throw new Error(`No "${head}" in the stylesheet`);
  const open = text.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(open + 1, i);
  }
  throw new Error(`"${head}" is not closed`);
}
const declarations = (text: string): Record<string, string> =>
  Object.fromEntries([...text.matchAll(/([\w-]+):\s*([^;{}]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));

// WCAG 2.1 contrast
type Rgb = [number, number, number];
function rgb(hex: string | undefined): Rgb {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? "");
  if (!m) throw new Error(`Not a six-digit hex colour: ${hex}`);
  return [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)];
}
function luminance(color: Rgb): number {
  const [r, g, b] = color.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** `color-mix(in srgb, tint share, transparent)` painted on a surface. */
const over = (tint: Rgb, share: number, under: Rgb) =>
  tint.map((v, i) => v * share + under[i]! * (1 - share)) as Rgb;

const light = declarations(block(css["tokens.css"], ":where(.dg-root)"));
const dark = declarations(block(css["tokens.css"], '.dg-root[data-dg-theme="dark"]'));
const system = declarations(block(css["tokens.css"], '.dg-root[data-dg-theme="system"]'));
const THEMES = { light, dark: { ...light, ...dark } };
const PAPER_INK = "#1e1d1b";
/** Folio's inks and tints, and the two ends of what a user can pick. */
const MARK_COLOURS = [
  "#1f2a38", "#2b5fa8", "#b3322b", "#176650", "#7a5230", "#6a4a9c",
  "#f5c82e", "#f08fa6", "#9ccb5a", "#7cc0ea", "#f6a65b", "#c4bfb2",
  "#000000", "#0000ff", "#ffffff",
];

describe.each(FILES)("%s", (name) => {
  it("declares the layer order on line 1, and keeps every rule in a layer", () => {
    expect(source[name].split("\n")[0]).toBe(LAYERS);
    const layers = css[name].slice(LAYERS.length).replace(/@layer doodl-go\.\w+ (?=\{)/g, "");
    let depth = 0;
    let loose = "";
    for (const char of layers) {
      if (char === "{") depth++;
      else if (char === "}") depth--;
      else if (depth === 0) loose += char;
      expect(depth).toBeGreaterThanOrEqual(0);
    }
    expect(depth).toBe(0);
    expect(loose.trim()).toBe("");
  });

  it("never measures the window, leaves the root or hides the focus ring", () => {
    expect(css[name]).not.toMatch(/\d(?:[dsl]?vh)\b/i);
    expect(css[name]).not.toMatch(/position:\s*fixed/i);
    expect(css[name]).not.toMatch(/outline(?:-style|-width)?:\s*(?:none|0)\b/i);
    expect(css[name]).not.toMatch(/@import/i);
  });

  it("uses only the steps of STUDIO_BREAKPOINTS", () => {
    for (const [, condition] of css[name].matchAll(/@container\s+([^{]+)\{/g)) {
      expect(condition).toMatch(/^dg-studio /);
      // Every feature is read, so one in another syntax (max-width: 859px) fails here too.
      for (const [feature] of condition!.matchAll(/\([^)]*\)/g)) {
        const m = /^\((width|height) (?:<|>=) (\d+)px\)$/.exec(feature);
        expect(m, feature).not.toBeNull();
        expect(BREAKPOINTS[m![1] as "width" | "height"]).toContain(Number(m![2]));
      }
    }
    expect(css[name]).not.toMatch(/@media[^{]*(?:width|height)/);
  });

  it("uses only custom properties that are declared, or set by the blocks", () => {
    const declared = new Set([...`${css["styles.css"]}${css[name]}`.matchAll(/(--dg-[\w-]+):/g)].map((m) => m[1]));
    const setInline = ["--dg-height", "--dg-min-height", "--dg-default-height", "--dg-margins-size", "--dg-tint", "--dg-swatch", "--dg-tool-ink"];
    const unknown = [...css[name].matchAll(/var\((--dg-[\w-]+)/g)].map((m) => m[1]!).filter((v) => !declared.has(v) && !setInline.includes(v));
    expect(unknown).toEqual([]);
  });

  it(`stays within ${BUDGETS[name]} bytes, gzipped`, () => {
    expect(gzip(new TextEncoder().encode(source[name]), { level: 9 }).length).toBeLessThanOrEqual(BUDGETS[name]);
  });
});

describe("tokens", () => {
  it("are the same in tokens.css and styles.css", () => {
    expect(block(css["styles.css"], "@layer doodl-go.tokens {")).toBe(block(css["tokens.css"], "@layer doodl-go.tokens {"));
  });

  it("give the system theme the dark values, in CSS alone", () => {
    expect(css["tokens.css"]).toMatch(/@media \(prefers-color-scheme: dark\) \{\s*\.dg-root\[data-dg-theme="system"\]/);
    expect(system).toEqual(dark);
  });

  it("stop the motion for prefers-reduced-motion", () => {
    const still = declarations(block(css["tokens.css"], "@media (prefers-reduced-motion: reduce)"));
    expect(still).toEqual({ "--dg-fast": "0ms", "--dg-mid": "0ms" });
  });
});

describe.each(["light", "dark"] as const)("contrast, %s theme", (theme) => {
  const t = THEMES[theme];
  const ratio = (fg: string, bg: string) => contrast(rgb(t[fg]), rgb(t[bg]));
  const surfaces = ["--dg-desk", "--dg-chrome", "--dg-panel", "--dg-field"];

  it.each([
    ...["--dg-ink", "--dg-ink2", "--dg-ink3"].flatMap((fg) => surfaces.map((bg) => [fg, bg])),
    ...["--dg-ink", "--dg-ink2", "--dg-accent", "--dg-danger"].map((fg) => [fg, "--dg-soft"]),
    ...["--dg-accent", "--dg-danger"].flatMap((fg) => ["--dg-chrome", "--dg-panel"].map((bg) => [fg, bg])),
    ["--dg-on-accent", "--dg-accent"],
    ["--dg-chrome", "--dg-ink"],
  ] as [string, string][])("text %s on %s is at least 4.5:1", (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ...surfaces.map((bg) => ["--dg-edge", bg]),
    ...surfaces.map((bg) => ["--dg-accent", bg]),
    ["--dg-ok", "--dg-chrome"],
  ] as [string, string][])("control edge or sign %s on %s is at least 3:1", (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(3);
  });

  it.each(["--dg-paper", "--dg-desk"])("the leader line, which crosses both, on %s is at least 3:1", (bg) => {
    const own = /^var\((--dg-[\w-]+)\)$/.exec(t["--dg-leader"]!)?.[1] ?? "--dg-leader";
    expect(ratio(own, bg)).toBeGreaterThanOrEqual(3);
    expect(declarations(block(css["styles.css"], "\n  .dg-leader {")).stroke).toBe("var(--dg-leader)");
    expect(declarations(block(css["styles.css"], "\n  .dg-leader-dot {")).fill).toBe("var(--dg-leader)");
  });

  it("keeps the paper's own ink and focus ring readable on the paper", () => {
    const paper = declarations(block(css["styles.css"], "\n  .dg-paper {"));
    expect(paper).toMatchObject({ background: "var(--dg-paper)", color: PAPER_INK, "color-scheme": "light", isolation: "isolate" });
    expect(contrast(rgb(paper.color), rgb(t["--dg-paper"]))).toBeGreaterThanOrEqual(7);
    expect(contrast(rgb(paper["--dg-accent"]), rgb(t["--dg-paper"]))).toBeGreaterThanOrEqual(3);
  });

  it("shows the inks of the tools on the rail, unpressed and pressed (3:1)", () => {
    expect(declarations(block(css["styles.css"], "\n  .dg-tool-ink {")).stroke).toBe("color-mix(in srgb, var(--dg-tool-ink, currentColor), #ffffff var(--dg-tool-lift))");
    expect(declarations(block(css["styles.css"], '\n  .dg-tool[aria-pressed="true"] {'))["--dg-tool-lift"]).toBe("var(--dg-tool-lift-on)");
    const lift = parseFloat(t["--dg-tool-lift"]!) / 100;
    const pressedLift = parseFloat(t["--dg-tool-lift-on"]!) / 100;
    expect(lift > 0).toBe(theme === "dark");
    expect(pressedLift > 0).toBe(theme === "light");
    for (const ink of MARK_COLOURS.slice(0, 6)) {
      expect(contrast(over([255, 255, 255], lift, rgb(ink)), rgb(t["--dg-chrome"])), `${ink} unpressed`).toBeGreaterThanOrEqual(3);
      expect(contrast(over([255, 255, 255], pressedLift, rgb(ink)), rgb(t["--dg-ink"])), `${ink} pressed`).toBeGreaterThanOrEqual(3);
    }
  });

  it("keeps Chalk tint visible on paper under multiply with AA text contrast", () => {
    const paper = rgb(t["--dg-paper"]);
    const chalk = rgb("#c4bfb2");
    const blended = paper.map((channel, i) => 0.75 * ((chalk[i]! / 255) * channel) + 0.25 * channel) as Rgb;
    const distance = Math.hypot(blended[0] - paper[0], blended[1] - paper[1], blended[2] - paper[2]);
    expect(distance).toBeGreaterThan(50);
    expect(contrast(rgb(PAPER_INK), blended)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps a quote readable under a highlight of any colour, on a card chosen or not", () => {
    const chip = declarations(block(css["styles.css"], ".dg-quote-chip {"));
    expect(chip).toMatchObject({ background: "var(--dg-quote-bg)", color: PAPER_INK });
    // Dark: a specimen of the paper. Light: clear, so the card shows through.
    expect(t["--dg-quote-bg"]).toBe(theme === "dark" ? "var(--dg-paper)" : "transparent");
    const under = theme === "dark" ? ["--dg-paper"] : ["--dg-panel", "--dg-soft"];
    const share = parseFloat(t["--dg-tint-mix"]!) / 100;
    for (const bg of under) for (const colour of MARK_COLOURS) {
      const got = contrast(rgb(chip.color), over(rgb(colour), share, rgb(t[bg])));
      expect(got, `${colour} on ${bg}`).toBeGreaterThanOrEqual(theme === "dark" ? 7 : 4.5);
    }
  });
});

describe("styles.css", () => {
  const styles = css["styles.css"];

  it("has every breakpoint", () => {
    const used = { width: new Set<number>(), height: new Set<number>() };
    for (const [, axis, value] of styles.matchAll(/\((width|height) (?:<|>=) (\d+)px\)/g)) used[axis as "width" | "height"].add(Number(value));
    expect([...used.width].sort((a, b) => a - b)).toEqual(BREAKPOINTS.width);
    expect([...used.height].sort((a, b) => a - b)).toEqual(BREAKPOINTS.height);
  });

  it("has the two boxes: a root with a height of its own unless it fills the host's, and a shell that is the container", () => {
    const base = block(styles, "@layer doodl-go.base");
    expect(declarations(block(base, ":where(.dg-root) {"))).toMatchObject({
      display: "flex", "flex-direction": "column", width: "100%", height: "var(--dg-height, var(--dg-default-height, 640px))",
      "min-height": "var(--dg-min-height, 360px)", position: "relative", overflow: "clip",
    });
    // (a phone's margins stand under the grid when they are closed: cut off, and nothing one could scroll to)
    expect(declarations(block(styles, ".dg-grid {")).overflow).toBe("clip");
    expect(declarations(block(base, '.dg-root[data-dg-fill="true"] {'))).toEqual({ height: "100%" });
    expect(declarations(block(base, ".dg-shell {"))).toMatchObject({
      flex: "1 1 auto", "min-height": "0", "min-width": "0", width: "100%",
      border: "0", padding: "0", container: "dg-studio / size", position: "relative",
    });
    expect(block(styles, ".dg-grid {")).toMatch(/minmax\(0, 1fr\) \/ var\(--dg-tools-w\) minmax\(0, 1fr\)/);
    expect(declarations(block(styles, ".dg-desk {"))["min-height"]).toBe("0");
  });

  it("keeps the end of the bar at the end, and More where a short studio hides the middle", () => {
    expect(declarations(block(styles, "\n  .dg-bar-end {"))["margin-left"]).toBe("auto");
    expect([...styles.matchAll(/@container dg-studio ([^{]+) \{ \.dg-only-lg \{ display: none !important; \} \}/g)].map(([, condition]) => condition)).toEqual(["(width >= 1180px) and (height >= 440px)"]);
  });

  it("shows the focus with a 2px accent ring", () => {
    expect(declarations(block(styles, ".dg-root :focus-visible"))).toMatchObject({ outline: "2px solid var(--dg-accent)" });
  });

  it("changes no size, weight, border width or padding when a control is pressed, chosen or off", () => {
    const states = [...styles.matchAll(/([^{};]*\[aria-(?:pressed|selected|expanded|disabled|current)="true"\][^{};]*)\{([^{}]*)\}/g)];
    expect(states.length).toBeGreaterThan(5);
    for (const [, selector, body] of states) {
      expect(Object.keys(declarations(body!)).filter((p) => /^(width|height|min-|max-|padding|margin|border(?!-color)|font|gap|inset)/.test(p)), selector).toEqual([]);
    }
  });

  it("gives a finger 44px targets and fields iOS does not zoom into", () => {
    const coarse = block(styles, "@media (pointer: coarse)");
    expect(declarations(block(coarse, ".dg-grid"))).toMatchObject({ "--dg-hit": "44px", "--dg-tool-h": "44px", "--dg-corner": "44px" });
    expect(coarse).toMatch(/:is\(\.dg-field, \.dg-code\) \{ font-size: 16px; \}/);
    for (const [, value] of coarse.matchAll(/--dg-hit: (\d+)px/g)) expect(Number(value)).toBeGreaterThanOrEqual(44);
  });

  it("lands at once for prefers-reduced-motion, with a still ring around a located mark", () => {
    const still = block(styles.slice(styles.lastIndexOf("@media (prefers-reduced-motion: reduce)")), "@media");
    expect(still).toContain("transition-duration: 0s !important");
    expect(still).toContain("animation-duration: 0s !important");
    expect(declarations(block(still, ".dg-locate"))).toEqual({ opacity: "1", animation: "none" });
  });
});

describe("pdf.css", () => {
  it("keeps the text layer clear, selectable and in step with the zoom", () => {
    const pdf = css["pdf.css"];
    expect(declarations(block(pdf, ".dg-root .textLayer :is(span, br)"))).toMatchObject({ position: "absolute", color: "transparent", "white-space": "pre" });
    const spans = declarations(block(pdf, ".dg-root .textLayer .markedContent span:not(.markedContent)"));
    for (const v of ["--total-scale-factor", "--min-font-size", "--font-height"]) expect(spans["font-size"]).toContain(v);
    // The two uses of the minimum font size cancel out; one alone puts the words beside the canvas.
    for (const v of ["--rotate", "--scale-x", "1 / var(--min-font-size"]) expect(spans.transform).toContain(v);
  });
});
