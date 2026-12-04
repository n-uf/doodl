/**
 * createTarget and the anchor element, in real Chromium.
 *
 * Each page is a fixture loaded into an iframe (see harness.ts), so layout,
 * scrolling and reflow are real. Fixture content is made up.
 */

import { afterEach, describe, expect, it } from "vitest";
import { createTarget, cssSelectorFor, findAnchorElement } from "../anchor";
import { countSelectorSteps, looksGenerated } from "../generated";
import type { NoteTarget } from "../notes";
import { boxOf, insetBoxOf, loadPage, type LoadedPage } from "./harness";
import baseHtml from "./fixtures/fixture.html?raw";
import duplicateHtml from "./fixtures/duplicate-classes.html?raw";
import generatedHtml from "./fixtures/generated-ids.html?raw";
import typedHtml from "./fixtures/typed-input.html?raw";
import bodyHtml from "./fixtures/body-children.html?raw";
import repeatedHtml from "./fixtures/repeated-cards.html?raw";

let page: LoadedPage | undefined;
afterEach(() => {
  page?.cleanup();
  page = undefined;
});

const css = (target: NoteTarget) =>
  target.selectors.find((s) => s.type === "CssSelector") as { type: "CssSelector"; value: string } | undefined;
const quote = (target: NoteTarget) =>
  target.selectors.find((s) => s.type === "TextQuoteSelector") as
    | { type: "TextQuoteSelector"; exact: string; prefix?: string; suffix?: string }
    | undefined;

describe("findAnchorElement: the smallest element that holds 80 % of the note", () => {
  it("picks the element itself when the note is drawn tightly on it", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    expect(findAnchorElement(boxOf(cta), { document: page.doc })).toBe(cta);
  });

  it("picks the card when the note is looser than the button", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const anchor = findAnchorElement(boxOf(cta, 16), { document: page.doc });
    expect(anchor.classList.contains("plan")).toBe(true);
    expect(anchor.contains(cta)).toBe(true);
  });

  it("picks the grid when the note spans several cards", async () => {
    page = await loadPage(baseHtml);
    const grid = page.get(".grid");
    expect(findAnchorElement(insetBoxOf(grid, 6), { document: page.doc })).toBe(grid);
  });

  it("uses 80 % as the line: 85 % inside is enough, 70 % is not", async () => {
    page = await loadPage(baseHtml);
    const p = page.get('p[data-i="3"]');
    const box = boxOf(p);
    const shifted = (share: number) => ({ ...box, y: box.y + box.height * (1 - share) });
    expect(findAnchorElement(shifted(0.85), { document: page.doc })).toBe(p);
    expect(findAnchorElement(shifted(0.7), { document: page.doc })).not.toBe(p);
  });

  it("works on a scrolled page: boxes are document px", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const box = boxOf(cta);
    await page.scrollTo(Math.max(0, box.y - 300));
    expect(page.win.scrollY).toBeGreaterThan(0);
    expect(findAnchorElement(box, { document: page.doc })).toBe(cta);
    // The same box, read after a scroll in the other direction, is unchanged.
    await page.scrollTo(0);
    expect(findAnchorElement(box, { document: page.doc })).toBe(cta);
  });

  it("uses body only as a last resort", async () => {
    page = await loadPage(baseHtml);
    // The left margin of a 1440 px page: nothing but body is there.
    const anchor = findAnchorElement({ x: 10, y: 600, width: 100, height: 100 }, { document: page.doc });
    expect(anchor).toBe(page.doc.body);
  });

  it("skips the overlay host, given as an element or as a predicate", async () => {
    page = await loadPage(baseHtml);
    const host = page.doc.createElement("div");
    host.id = "doodl-notes-host";
    host.style.cssText = "position:fixed;inset:0;z-index:99999";
    const inner = page.doc.createElement("div");
    inner.style.cssText = "position:absolute;inset:0";
    host.appendChild(inner);
    page.doc.body.appendChild(host);

    const viewportBox = { x: 0, y: 0, width: 1440, height: 900 };
    // Without `ignore` the host is the smallest thing that covers the note.
    expect(findAnchorElement(viewportBox, { document: page.doc })).toBe(inner);
    expect(findAnchorElement(viewportBox, { document: page.doc, ignore: host })).toBe(page.doc.body);
    expect(
      findAnchorElement(viewportBox, { document: page.doc, ignore: (el) => el.id === "doodl-notes-host" }),
    ).toBe(page.doc.body);
  });

  it("agrees with a brute-force scan of every element, for boxes of many sizes", async () => {
    page = await loadPage(baseHtml);
    const doc = page.doc;
    const brute = (box: ReturnType<typeof boxOf>): Element => {
      let best: Element = doc.body;
      let bestArea = Infinity;
      doc.body.querySelectorAll("*").forEach((el) => {
        if (["SCRIPT", "STYLE"].includes(el.tagName)) return;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        const x = r.left + page!.win.scrollX;
        const y = r.top + page!.win.scrollY;
        const shared =
          Math.max(0, Math.min(x + r.width, box.x + box.width) - Math.max(x, box.x)) *
          Math.max(0, Math.min(y + r.height, box.y + box.height) - Math.max(y, box.y));
        if (shared / (box.width * box.height) >= 0.8 && r.width * r.height <= bestArea) {
          best = el;
          bestArea = r.width * r.height;
        }
      });
      return best;
    };
    const subjects = [
      '[data-testid="pricing-cta"]',
      ".plan",
      ".grid",
      'p[data-i="5"]',
      "#panel p:nth-of-type(3)",
      "img.pic",
      "h2#pricing",
      "#faq",
    ];
    for (const selector of subjects) {
      const el = page.get(selector);
      await page.scrollTo(Math.max(0, boxOf(el).y - 200)); // on screen, so the shortcut is the path taken
      for (const pad of [-3, 0, 8, 24]) {
        const box = boxOf(el, pad);
        expect(findAnchorElement(box, { document: doc }), `${selector} pad ${pad}`).toBe(brute(box));
      }
    }
  });

  it("does not anchor to a hidden element", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const ghost = page.doc.createElement("span");
    ghost.textContent = "ghost";
    ghost.style.cssText = "visibility:hidden;position:absolute;display:block";
    cta.appendChild(ghost);
    const box = boxOf(cta);
    Object.assign(ghost.style, {
      left: `${box.x}px`,
      top: `${box.y}px`,
      width: `${box.width / 2}px`,
      height: `${box.height}px`,
    });
    // The ghost is smaller than the button but invisible, so the button wins
    // for a note that the ghost alone would hold (it holds 50 %, so use its box).
    expect(findAnchorElement(boxOf(ghost), { document: page.doc })).not.toBe(ghost);
  });
});

describe("createTarget on the Pro plan button", () => {
  it("writes selectors, a fingerprint, the box and the element facts", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const target = createTarget(boxOf(cta), { document: page.doc });

    // The CSS selector is the test attribute, found on its own.
    expect(css(target)?.value).toBe('[data-testid="pricing-cta"]');

    // The text under the note, with context.
    const q = quote(target);
    expect(q?.exact).toBe("Start free trial");
    expect(q?.prefix).toContain("Pro plan");
    expect((q?.prefix ?? "").length).toBeLessThanOrEqual(32);
    expect((q?.suffix ?? "").length).toBeLessThanOrEqual(32);

    expect(target.fingerprint).toMatch(/^t:[0-9a-f]{6}$/);
    // The anchor's rectangle in document px, to 0.01 px.
    const expected = boxOf(cta);
    expect(target.box.x).toBeCloseTo(expected.x, 1);
    expect(target.box.y).toBeCloseTo(expected.y, 1);
    expect(target.box.width).toBeCloseTo(expected.width, 1);
    expect(target.box.height).toBeCloseTo(expected.height, 1);

    expect(target.element).toMatchObject({
      tag: "a",
      role: "link",
      name: "Start free trial",
      attributes: { "data-testid": "pricing-cta" },
      classes: ["cta"],
    });
    expect(target.element?.nearbyText).toContain("Pro plan");
    expect((target.element?.nearbyText ?? "").length).toBeLessThanOrEqual(80);
    expect(target.element?.path).toMatch(/a\.cta$/);
  });

  it("is the same on a scrolled page", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const before = createTarget(boxOf(cta), { document: page.doc });
    await page.scrollTo(boxOf(cta).y - 200);
    const after = createTarget(boxOf(cta), { document: page.doc });
    expect(after).toEqual(before);
  });

  it("anchors to the card and reads its text when the note is looser", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const target = createTarget(boxOf(cta, 16), { document: page.doc });
    expect(target.element?.classes).toContain("plan");
    // The button's text still lies under the loose note; the card's other text does not.
    expect(quote(target)?.exact).toBe("Start free trial");
    expect(target.element?.nearbyText).toContain("Pro");
  });

  it("takes the words under the marks when the caller has them", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const target = createTarget(boxOf(cta, 16), { document: page.doc, words: "  Start   free\ntrial " });
    expect(quote(target)?.exact).toBe("Start free trial");
    expect(quote(target)?.prefix).toContain("Pro plan");
  });

  it("writes no quote when the words are not in the page's text", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const target = createTarget(boxOf(cta), { document: page.doc, words: "words that are nowhere on this page" });
    expect(quote(target)).toBeUndefined();
    expect(css(target)).toBeDefined();
  });

  it("quotes only the text under a note drawn on part of a paragraph", async () => {
    page = await loadPage(baseHtml);
    const p = page.get('p[data-i="3"]');
    const text = p.firstChild as Text;
    const range = page.doc.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 10);
    const rect = range.getBoundingClientRect();
    const box = { x: rect.left + page.win.scrollX, y: rect.top + page.win.scrollY, width: rect.width, height: rect.height };
    const target = createTarget(box, { document: page.doc });
    expect(quote(target)?.exact).toBe(text.data.slice(0, 10).trim());
    // The context comes from the page's text flow, so it reaches into the paragraph before.
    expect(quote(target)?.prefix).toContain("Paragraph 3.");
    expect(quote(target)?.suffix).toBe(text.data.slice(10, 10 + 32).trimEnd());
  });

  it("gives the facts of a note drawn on an image: no quote, an accessible name", async () => {
    page = await loadPage(baseHtml);
    const img = page.get("img.pic");
    const target = createTarget(boxOf(img), { document: page.doc });
    expect(quote(target)).toBeUndefined();
    expect(target.element).toMatchObject({ tag: "img", role: "img", name: "Banner", classes: ["pic"] });
    expect(css(target)?.value).toBeDefined();
  });

  it("falls back to body for a note on nothing, with the selector `body`", async () => {
    page = await loadPage(baseHtml);
    const target = createTarget({ x: 10, y: 600, width: 100, height: 100 }, { document: page.doc });
    expect(css(target)?.value).toBe("body");
    expect(target.element?.tag).toBe("body");
  });
});

describe("element facts: limits", () => {
  it("keeps at most 5 test attributes (values cut to 100) and 8 classes, and skips generated and empty ones", async () => {
    page = await loadPage(baseHtml);
    const host = page.doc.createElement("div");
    host.setAttribute("data-testid", "t".repeat(150));
    host.setAttribute("data-test", "two");
    host.setAttribute("data-qa", "three");
    host.setAttribute("data-cy", "four");
    host.setAttribute("data-component", "five");
    host.className = "one two three four five six seven eight nine ten css-1a2b3c sc-bdfBwQ";
    host.style.cssText = "width:200px;height:60px;background:#eee";
    host.textContent = "A block with many hooks.";
    page.doc.querySelector("main")?.appendChild(host);

    const target = createTarget(boxOf(host), { document: page.doc });
    const attributes = target.element?.attributes ?? {};
    expect(Object.keys(attributes)).toEqual(["data-testid", "data-test", "data-qa", "data-cy", "data-component"]);
    expect(attributes["data-testid"]).toHaveLength(100);
    expect(target.element?.classes).toHaveLength(8);
    expect(target.element?.classes).not.toContain("css-1a2b3c");
    expect(target.element?.classes).not.toContain("sc-bdfBwQ");
  });
});

describe("selectors: unique, at most 5 steps, no generated names", () => {
  const fixtures: [string, string][] = [
    ["the base fixture", baseHtml],
    ["duplicate class names", duplicateHtml],
    ["generated ids and classes", generatedHtml],
    ["a form", typedHtml],
    ["blocks straight under body", bodyHtml],
    ["look-alike buttons", repeatedHtml],
  ];

  for (const [label, html] of fixtures) {
    it(`holds for every element in ${label}`, async () => {
      page = await loadPage(html);
      const all = Array.from(page.doc.body.getElementsByTagName("*")).filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && el.localName !== "script" && el.localName !== "style";
      });
      expect(all.length).toBeGreaterThan(5);

      let without = 0;
      for (const el of all) {
        const selector = cssSelectorFor(el);
        if (selector === undefined) {
          without++;
          continue;
        }
        const matches = page.doc.querySelectorAll(selector);
        expect(matches.length, `${selector} matches ${matches.length}`).toBe(1);
        expect(matches[0], selector).toBe(el);
        expect(countSelectorSteps(selector), selector).toBeLessThanOrEqual(5);

        for (const [, id] of selector.matchAll(/#((?:\\.|[\w-])+)/g)) {
          expect(looksGenerated(unescapeIdent(id as string)), `id in ${selector}`).toBe(false);
        }
        for (const [, cls] of selector.matchAll(/\.((?:\\.|[\w-])+)/g)) {
          expect(looksGenerated(unescapeIdent(cls as string)), `class in ${selector}`).toBe(false);
        }
        // Attribute selectors only ever use the hooks the design lists.
        for (const [, name] of selector.matchAll(/\[([\w-]+)=/g)) {
          expect(name, selector).toMatch(/^(data-.+|role|aria-label)$/);
        }
      }
      // A selector that is unique within five steps exists for nearly everything.
      expect(without / all.length).toBeLessThan(0.05);
    });
  }

  it("starts a path at body for blocks directly under it", async () => {
    page = await loadPage(bodyHtml);
    const tops = Array.from(page.doc.body.children).filter((el) => el.localName === "div");
    expect(tops).toHaveLength(3);
    tops.forEach((el, i) => {
      const selector = cssSelectorFor(el);
      expect(selector, `block ${i}`).toBe(`body > div:nth-of-type(${i + 1})`);
      expect(page!.doc.querySelector(selector!)).toBe(el);
    });
    // Deeper elements get a path too, still within 5 steps.
    for (const p of Array.from(page.doc.querySelectorAll("p"))) {
      const selector = cssSelectorFor(p) as string;
      expect(selector).toBeDefined();
      expect(countSelectorSteps(selector)).toBeLessThanOrEqual(5);
      expect(page.doc.querySelector(selector)).toBe(p);
    }
  });

  it("uses the id, then the test attribute, then another data-* hook, then aria-label", async () => {
    page = await loadPage(baseHtml);
    const el = page.doc.createElement("div");
    el.id = "badge";
    el.setAttribute("data-testid", "badge-test");
    el.setAttribute("data-extra", "badge-extra");
    el.setAttribute("aria-label", "Badge");
    el.textContent = "Badge";
    el.style.cssText = "width:60px;height:20px";
    page.doc.querySelector("main")?.appendChild(el);

    expect(cssSelectorFor(el)).toBe("#badge");
    el.removeAttribute("id");
    expect(cssSelectorFor(el)).toBe('[data-testid="badge-test"]');
    el.removeAttribute("data-testid");
    expect(cssSelectorFor(el)).toBe('[data-extra="badge-extra"]');
    el.removeAttribute("data-extra");
    expect(cssSelectorFor(el)).toBe('div[aria-label="Badge"]');
    el.setAttribute("role", "status");
    expect(cssSelectorFor(el)).toBe('div[role="status"][aria-label="Badge"]');
    el.removeAttribute("aria-label");
    el.removeAttribute("role");
    expect(cssSelectorFor(el)).toMatch(/^[^[#]*div/); // a tag path
  });

  it("skips a generated id and uses the next best thing", async () => {
    page = await loadPage(generatedHtml);
    const button = page.get("#a1b2c3d4e5f6");
    const selector = cssSelectorFor(button) as string;
    expect(selector).toBeDefined();
    expect(selector).not.toContain("a1b2c3d4e5f6");
    expect(selector).not.toContain("Button_root__abXkQ");
    expect(selector).not.toContain("css-9fz1qa");
    expect(page.doc.querySelector(selector)).toBe(button);
  });

  it("uses a stable class, and never a state class, in a path", async () => {
    page = await loadPage(generatedHtml);
    const lede = page.get("p.lede");
    const selector = cssSelectorFor(lede) as string;
    expect(page.doc.querySelector(selector)).toBe(lede);
    expect(selector).not.toContain("sc-hKwDye");
    const compare = page.get("#react-aria-12345");
    const compareSelector = cssSelectorFor(compare) as string;
    expect(compareSelector).not.toMatch(/\.open\b/);
    expect(page.doc.querySelector(compareSelector)).toBe(compare);
  });

  it("tells apart elements that share every class name", async () => {
    page = await loadPage(duplicateHtml);
    const buttons = Array.from(page.doc.querySelectorAll("a.btn"));
    expect(buttons).toHaveLength(6);
    const selectors = buttons.map((b) => cssSelectorFor(b) as string);
    expect(new Set(selectors).size).toBe(6);
    selectors.forEach((selector, i) => {
      expect(page!.doc.querySelectorAll(selector)).toHaveLength(1);
      expect(page!.doc.querySelector(selector)).toBe(buttons[i]);
      expect(countSelectorSteps(selector)).toBeLessThanOrEqual(5);
    });
  });
});

describe("identifiers in selectors", () => {
  it("escapes an id that holds characters a selector cannot (the browser's CSS.escape), and the selector finds the element", async () => {
    page = await loadPage(
      `<!doctype html><html><body><main><div id="plan.pro" style="padding:20px">Pro</div><div id="1st" style="padding:20px">One</div></main></body></html>`,
    );
    for (const [id, selector] of [
      ["plan.pro", "#plan\\.pro"],
      ["1st", "#\\31 st"],
    ] as const) {
      const element = page.doc.getElementById(id) as HTMLElement;
      const target = createTarget(boxOf(element), { document: page.doc });
      expect(css(target)?.value).toBe(selector);
      expect(page.doc.querySelector(selector)).toBe(element);
    }
  });
});

/** Undo `cssEscape` for the plain cases that appear in the fixtures' selectors. */
function unescapeIdent(value: string): string {
  return value.replace(/\\([0-9a-f]{1,6}) ?/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16))).replace(/\\(.)/g, "$1");
}
