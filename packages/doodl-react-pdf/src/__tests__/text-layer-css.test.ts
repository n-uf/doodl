/**
 * Which spans of a text layer `text-layer.css` sizes. A font size made of `--font-height` is only for a span
 * on which pdf.js set that variable: pdfjs-dist 5.4.296 (react-pdf 10) writes the size itself, and react-pdf's
 * own stylesheet gives every span a `--font-height` of 0. What a browser makes of it is in
 * `__browser__/text-layer-css.browser.test.tsx`.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const css = readFileSync(resolve(import.meta.dirname, "../styles/text-layer.css"), "utf8");

/** The selectors of every rule that sets a property. */
let selectorsOf: (property: string) => string[];

beforeAll(() => {
  const sheet = document.createElement("style");
  sheet.textContent = css;
  document.head.append(sheet);
  const rules = Array.from(sheet.sheet!.cssRules).filter((rule) => rule instanceof CSSStyleRule);
  selectorsOf = (property) =>
    rules.flatMap((rule) =>
      rule.style.getPropertyValue(property) ? rule.selectorText.split(",").map((part) => part.trim().replace(/\s+/g, " ")) : [],
    );
  sheet.remove();
});

/** Elements by what they are: a page with the spans of both pdf.js versions, tagged and not. */
function makePage(): Record<string, Element> {
  const page = document.createElement("div");
  page.innerHTML = `
    <div data-doodl-page><div class="textLayer">
      <span id="v5" style="font-size: calc(var(--total-scale-factor) * 24px); transform: scaleX(1.1)">a</span>
      <span id="v6" style="--font-height: 24px; --scale-x: 1.1">a</span>
      <span id="mark" class="markedContent">
        <span id="v5-tagged" style="font-size: calc(var(--total-scale-factor) * 24px)">a</span>
        <span id="v6-tagged" style="--font-height: 24px">a</span>
      </span>
    </div></div>
    <div class="textLayer"><span id="foreign" style="--font-height: 24px">a</span></div>`;
  return Object.fromEntries(Array.from(page.querySelectorAll("[id]"), (element) => [element.id, element]));
}

const matched = (property: string): string[] => {
  const selector = selectorsOf(property).join(",");
  return Object.entries(makePage()).flatMap(([id, element]) => (element.matches(selector) ? [id] : []));
};

describe("text-layer.css", () => {
  it("sets a font size only on spans whose own style has a font height", () => {
    expect(selectorsOf("font-size")).toEqual([
      '[data-doodl-page] .textLayer span[style*="--font-height"]',
      '[data-doodl-page] .textLayer .markedContent span[style*="--font-height"]:not(.markedContent)',
    ]);
    expect(matched("font-size")).toEqual(["v6", "v6-tagged"]);
  });

  it("sets the transform on every span of a doodl page, and with one class more in marked content", () => {
    for (const property of ["transform", "transform-origin"]) {
      expect(selectorsOf(property)).toEqual([
        "[data-doodl-page] .textLayer span",
        "[data-doodl-page] .textLayer .markedContent span:not(.markedContent)",
      ]);
    }
    expect(matched("transform")).toEqual(["v5", "v6", "mark", "v5-tagged", "v6-tagged"]);
  });

  it("the size is important and follows the zoom", () => {
    expect(css).toMatch(/font-size: calc\(var\(--font-height\) \* var\(--total-scale-factor, 1\)\) !important;/);
    expect(css.match(/^\s*font-size:/gm)).toHaveLength(1);
  });
});
