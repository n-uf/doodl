/** The overlay's style sheet: `overlay.css` is the source, `overlay-css.ts` is made from it (`scripts/minify-css.mjs`) and checked in. */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { OVERLAY_CSS } from "../overlay-css";

const script = await import(pathToFileURL(join(__dirname, "..", "..", "scripts", "minify-css.mjs")).href);

describe("the overlay's style sheet", () => {
  it("is what overlay.css makes (after an edit there, run `node scripts/minify-css.mjs`)", async () => {
    expect(await readFile(script.MODULE, "utf8")).toBe(await script.cssModule(await readFile(script.SHEET, "utf8")));
  });

  it("has every token of overlay.css by its name, and no comment", async () => {
    const tokens = (css: string): string[] => [...new Set(css.replace(/\/\*[\s\S]*?\*\//g, "").match(/--doodl-notes-[\w-]+/g))].sort();
    expect(tokens(OVERLAY_CSS)).toEqual(tokens(await readFile(script.SHEET, "utf8")));
    expect(tokens(OVERLAY_CSS)).toContain("--doodl-notes-accent-fg");
    expect(OVERLAY_CSS).not.toContain("/*");
  });

  it("leaves values and the order of the rules alone", async () => {
    const css = `/* why */\n.a::after {\n  content: "a  b; /* c */";\n  --x: 0 0 4px rgba(128, 128, 128, .2);\n}\n\n.b,\n.c > .d {\n  color: red;\n}\n\n.a {\n  color: blue;\n}\n`;
    expect(await script.minifyCss(css)).toBe('.a::after{content:"a  b; /* c */";--x:0 0 4px rgba(128, 128, 128, .2)}.b,.c>.d{color:red}.a{color:blue}');
  });

  it("keeps the space that is all of a custom property's value: without it the declaration would have none", async () => {
    const css = `.a {\n  --x: ;\n  --y: 1px;\n  --z: ;\n}\n`;
    expect(await script.minifyCss(css)).toBe(".a{--x: ;--y:1px;--z: }");
  });

  it("does not take a sheet that a raw template cannot hold", async () => {
    await expect(script.cssModule('.a::after{content:"`"}')).rejects.toThrow("cannot be in the sheet");
  });
});
