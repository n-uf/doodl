// @vitest-environment jsdom
/** What can be seen of an element someone else's browser named, by the rules of the overlay (`visibility.test.ts` of doodl-notes), and which words of it are told. */

import { afterEach, describe, expect, it, vi } from "vitest";
import { isSeen, wordsIn } from "../elements";

const computed = window.getComputedStyle.bind(window);
/** A page with a layout by hand (jsdom has none): `data-box="x y width height"`, and `data-style`, which the computed style has as it is (jsdom does not know all of it). */
function page(html: string): void {
  document.body.innerHTML = html;
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
    const { overflowX, overflowY, position, transform, display, clipPath } = computed(element);
    const given = JSON.parse((element as HTMLElement).dataset.style ?? "{}") as { overflow?: string };
    return { overflowX: given.overflow ?? overflowX, overflowY: given.overflow ?? overflowY, position, transform, display, clipPath, ...given } as unknown as CSSStyleDeclaration;
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const [x = 0, y = 0, width = 0, height = 0] = ((this as HTMLElement).dataset.box ?? "").split(" ").map(Number);
    return { x, y, left: x, top: y, right: x + width, bottom: y + height, width, height } as DOMRect;
  });
}
const seen = (selector: string): boolean => isSeen(document.querySelector(selector)!);
/** `#in`, 400 by 100, in a box of this style and place. */
const inside = (style: object, box: string, own: object = {}): boolean => {
  page(`<div data-style='${JSON.stringify(style)}' data-box="${box}"><p id="in" data-style='${JSON.stringify(own)}' data-box="0 0 400 100">A</p></div>`);
  return seen("#in");
};

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
  Reflect.deleteProperty(document, "designMode");
  Reflect.deleteProperty(Element.prototype, "checkVisibility");
});

describe("isSeen", () => {
  it("not without a size, and not in a closed <details> but for its summary", () => {
    page(`<p id="none">A</p><details data-box="0 0 400 40"><summary data-box="0 0 400 40"><b id="b" data-box="0 0 50 20">Q</b></summary><p id="p" data-box="0 40 400 100">A</p></details>`);
    expect([seen("#none"), seen("#b"), seen("#p")]).toEqual([false, true, false]);
  });

  it.each([
    ["with a tenth of it left", "0 0 400 10", true],
    ["with less", "0 0 400 9", false],
    ["beside what is shown", "400 0 400 100", false],
  ])("cut by what hides its overflow: %s", (_what, box, is) => {
    expect(inside({ overflow: "hidden" }, box)).toBe(is);
    expect(inside({ overflow: "clip" }, box)).toBe(is);
    expect(inside({ overflow: "visible" }, box)).toBe(true);
  });

  it.each([
    ["inset(50%)", false],
    ["inset(0px 0px 40px round 8px)", true],
    ["inset(0 95% 0 0)", false],
    ["circle(0px at 50% 50%)", false],
    ["ellipse(0 0)", false],
    ["circle(50%)", true],
    ["none", true],
  ])("cut by clip-path: %s", (clipPath, is) => {
    expect(inside({ clipPath }, "0 0 400 100")).toBe(is);
  });

  it.each(["auto", "scroll"])("what is scrolled away in a panel (%s) can be seen, but not in one that is folded, or cut away itself", (overflow) => {
    expect(inside({ overflow }, "0 900 400 200")).toBe(true);
    expect(inside({ overflow }, "0 0 400 4")).toBe(false);
    expect(inside({ overflow }, "0 0 400 5")).toBe(true);
    page(`<div data-style='{"overflow":"hidden"}' data-box="0 0 400 2"><div data-style='{"overflow":"${overflow}"}' data-box="0 0 400 200"><p id="in" data-box="0 900 400 100">A</p></div></div>`);
    expect(seen("#in")).toBe(false);
  });

  it("not cut by one it is positioned out of, unless a transform holds it there", () => {
    const [small, away] = ["500 500 10 10", { overflow: "hidden" }];
    expect(inside(away, small, { position: "absolute" })).toBe(true);
    expect(inside({ ...away, position: "relative" }, small, { position: "absolute" })).toBe(false);
    expect(inside({ ...away, position: "relative" }, small, { position: "fixed" })).toBe(true);
    for (const position of ["absolute", "fixed"]) expect(inside({ ...away, transform: "matrix(1, 0, 0, 1, 0, 0)" }, small, { position }), position).toBe(false);
  });

  it.each(["inline", "contents"])("not cut by one that has no box (display: %s)", (display) => {
    expect(inside({ overflow: "hidden", clipPath: "inset(50%)", display }, "0 0 0 0")).toBe(true);
  });
});

describe("wordsIn", () => {
  it("has the first words, without code and what someone typed", () => {
    page(`<section><script>code()</script><p>First <b>words</b></p><div contenteditable="true">Dear diary</div><p>and more</p></section>`);
    expect(wordsIn(document.querySelector("section")!, 80)).toBe("First words and more");
    expect(wordsIn(document.querySelector("section")!, 8)).toBe("First wo");
    expect(wordsIn(document.body, 80)).toBeUndefined();
  });

  it("has nothing of a page that is all a field to type in", () => {
    page("<section>Dear diary</section>");
    Object.defineProperty(document, "designMode", { configurable: true, value: "on" });
    expect(wordsIn(document.querySelector("section")!, 80)).toBeUndefined();
    Object.defineProperty(document, "designMode", { configurable: true, value: "off" });
    expect(wordsIn(document.querySelector("section")!, 80)).toBe("Dear diary");
  });

  it("leaves out what is in the page but not to be seen, also with no opacity or visibility", () => {
    page(`<section><p>Shown</p><p id="clear">Secret</p></section>`);
    // (As a browser: it says so only when it is asked for these.)
    const asked = vi.fn(function (this: Element, options: Record<string, boolean> = {}) {
      return !(this.id === "clear" && options.opacityProperty && options.visibilityProperty && options.checkOpacity && options.checkVisibilityCSS);
    });
    Object.defineProperty(Element.prototype, "checkVisibility", { configurable: true, value: asked });
    expect(wordsIn(document.querySelector("section")!, 80)).toBe("Shown");
    expect(asked).toHaveBeenCalled();
  });
});
