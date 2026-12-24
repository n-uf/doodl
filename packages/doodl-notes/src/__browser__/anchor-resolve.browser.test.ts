/**
 * resolveTarget against the fixture variants, in real Chromium.
 *
 * The design's table (section 3, "Resolving"):
 *   1. selector unique and fingerprint matches  -> exact
 *   2. text quote found                         -> text (nearest element of the range)
 *   3. selector unique, fingerprint differs     -> moved
 *   4. none of these                            -> lost
 */

import { afterEach, describe, expect, it } from "vitest";
import { createTarget, resolveTarget, resolveTargets } from "../anchor";
import { fingerprintOf } from "../generated";
import type { NoteTarget } from "../notes";
import { boxOf, insertBlockAbove, insetBoxOf, loadPage, type LoadedPage } from "./harness";
import baseHtml from "./fixtures/fixture.html?raw";
import duplicateHtml from "./fixtures/duplicate-classes.html?raw";
import generatedHtml from "./fixtures/generated-ids.html?raw";
import repeatedHtml from "./fixtures/repeated-cards.html?raw";

let page: LoadedPage | undefined;
afterEach(() => {
  page?.cleanup();
  page = undefined;
});

const cssOf = (target: NoteTarget) => target.selectors.find((s) => s.type === "CssSelector")?.type === "CssSelector"
  ? (target.selectors.find((s) => s.type === "CssSelector") as { value: string }).value
  : undefined;

describe("exact", () => {
  it("finds the same element again on an untouched page", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const target = createTarget(boxOf(cta), { document: page.doc });
    const result = resolveTarget(target, { document: page.doc });
    expect(result.status).toBe("exact");
    expect(result.status === "exact" && result.element).toBe(cta);
  });

  it("survives a reflow from 1440 to 390", async () => {
    page = await loadPage(baseHtml, 1440);
    const cta = page.get('[data-testid="pricing-cta"]');
    const panelLine = page.get("#panel p:nth-of-type(12)");
    const targets = [cta, panelLine, page.get("img.pic"), page.get(".grid")].map((el) =>
      createTarget(insetBoxOf(el, 2), { document: page!.doc }),
    );
    const before = targets.map((t) => t.box);

    await page.resize(390);
    // The layout really changed: the three-column grid is one column now.
    expect(page.get(".grid").getBoundingClientRect().width).toBeLessThan(390);
    expect(boxOf(cta).y).not.toBeCloseTo(before[0]!.y, 0);

    const expected = [cta, panelLine, page.get("img.pic"), page.get(".grid")];
    targets.forEach((target, i) => {
      const result = resolveTarget(target, { document: page!.doc });
      expect(result.status, `target ${i}`).toBe("exact");
      expect(result.status === "exact" && result.element).toBe(expected[i]);
    });
  });

  it("survives a block inserted above, for elements with their own hooks", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const para = page.get('p[data-i="7"]');
    const targets = [cta, para].map((el) => createTarget(boxOf(el), { document: page!.doc }));
    const startY = boxOf(cta).y;

    insertBlockAbove(page.doc);
    expect(boxOf(cta).y).toBeGreaterThan(startY + 20); // everything moved down

    for (const [i, el] of [cta, para].entries()) {
      const result = resolveTarget(targets[i] as NoteTarget, { document: page.doc });
      expect(result.status).toBe("exact");
      expect(result.status === "exact" && result.element).toBe(el);
    }
  });

  it("resolves a note after the page's script has re-rendered it (same text, new node)", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const target = createTarget(boxOf(cta), { document: page.doc });
    const fresh = cta.cloneNode(true) as HTMLElement;
    cta.replaceWith(fresh);
    const result = resolveTarget(target, { document: page.doc });
    expect(result.status).toBe("exact");
    expect(result.status === "exact" && result.element).toBe(fresh);
  });

  it("ignores white space changes in the text", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const target = createTarget(boxOf(cta), { document: page.doc });
    cta.textContent = "  Start\n     free   trial ";
    expect(resolveTarget(target, { document: page.doc }).status).toBe("exact");
  });
});

describe("text", () => {
  it("finds a note by its quote when a block inserted above shifts an nth-of-type path", async () => {
    page = await loadPage(baseHtml);
    const line = page.get("#panel p:nth-of-type(12)");
    const target = createTarget(boxOf(line), { document: page.doc });
    expect(cssOf(target)).toMatch(/nth-of-type\(12\)/); // a position-based selector, no hook of its own
    expect(resolveTarget(target, { document: page.doc }).status).toBe("exact");

    // A new first line in the panel: p:nth-of-type(12) is now what was line 11.
    const extra = page.doc.createElement("p");
    extra.textContent = "A line added above.";
    page.get("#panel").insertBefore(extra, page.get("#panel").firstChild);

    const result = resolveTarget(target, { document: page.doc });
    expect(result.status).toBe("text");
    if (result.status !== "text") throw new Error("expected text");
    expect(result.element).toBe(line);
    expect(result.range.toString()).toBe(line.textContent);
  });

  it("anchors to the range's nearest element, not to the element the note was drawn on", async () => {
    page = await loadPage(baseHtml);
    const card = page.get('[data-testid="pricing-cta"]').closest(".plan") as HTMLElement;
    const target = createTarget(boxOf(card, 0), { document: page.doc });
    expect(target.element?.classes).toContain("plan");
    const quote = target.selectors.find((s) => s.type === "TextQuoteSelector") as { exact: string };
    expect(quote.exact).toContain("Pro plan");
    expect(quote.exact.endsWith("Start free trial")).toBe(true);

    // Break the CSS selector, as a rewritten class name would.
    target.selectors = target.selectors.map((s) => (s.type === "CssSelector" ? { ...s, value: "#gone" } : s));
    const result = resolveTarget(target, { document: page.doc });
    expect(result.status).toBe("text");
    if (result.status !== "text") throw new Error("expected text");
    // The quote covers the whole card (its heading, price and button), so the nearest
    // element of the range is the card itself.
    expect(result.element).toBe(card);
    expect(result.range.toString()).toContain("Start free trial");
  });

  it("uses the prefix and suffix to pick one of several equal quotes", async () => {
    page = await loadPage(baseHtml);
    // The pricing plans each have a different button; make two buttons say the same.
    const free = page.get('[data-testid="free-cta"]');
    const team = page.get('[data-testid="team-cta"]');
    const target = createTarget(boxOf(team), { document: page.doc });
    expect(target.selectors.find((s) => s.type === "TextQuoteSelector")).toMatchObject({ exact: "Talk to us" });
    free.textContent = "Talk to us";
    team.removeAttribute("data-testid"); // the CSS selector no longer matches
    const result = resolveTarget(target, { document: page.doc });
    expect(result.status).toBe("text");
    expect(result.status === "text" && result.element).toBe(team);
  });

  it("takes the occurrence nearest the recorded box when equal quotes have equal context", async () => {
    page = await loadPage(duplicateHtml);
    const buttons = Array.from(page.doc.querySelectorAll(".cards a.btn")) as HTMLElement[];
    // Buttons 0 and 3 say the same ("Choose Starter") in the two groups.
    for (const index of [0, 3]) {
      const target = createTarget(boxOf(buttons[index]!), { document: page.doc });
      // Wipe every way to tell the two groups apart: the selector breaks, and no context is kept.
      target.selectors = target.selectors.map((s) => (s.type === "CssSelector" ? { ...s, value: "#nope" } : s));
      const quote = target.selectors.find((s) => s.type === "TextQuoteSelector") as { prefix?: string; suffix?: string };
      delete quote.prefix;
      delete quote.suffix;
      const result = resolveTarget(target, { document: page.doc });
      expect(result.status).toBe("text");
      expect(result.status === "text" && result.element).toBe(buttons[index]);
    }
  });

  it("is lost only when the quote occurs nowhere", async () => {
    page = await loadPage(duplicateHtml);
    const button = page.doc.querySelector("a.btn") as HTMLElement;
    const target = createTarget(boxOf(button), { document: page.doc });
    target.selectors = target.selectors.map((s) =>
      s.type === "CssSelector" ? { ...s, value: "#nope" } : { ...s, exact: "words that are not on the page" },
    );
    expect(resolveTarget(target, { document: page.doc }).status).toBe("lost");
  });

  it("climbs from the found range to the recorded element: the Pro plan card, not its button", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const card = cta.closest(".plan") as HTMLElement;
    // A note a little looser than the button: the card is the anchor, the quote is the button's text.
    const target = createTarget(boxOf(cta, 16), { document: page.doc });
    expect(target.element).toMatchObject({ tag: "div" });
    expect(target.selectors.find((s) => s.type === "TextQuoteSelector")).toMatchObject({ exact: "Start free trial" });
    target.selectors = target.selectors.map((s) => (s.type === "CssSelector" ? { ...s, value: "#gone" } : s));

    const result = resolveTarget(target, { document: page.doc });
    expect(result.status).toBe("text");
    if (result.status !== "text") throw new Error("expected text");
    expect(result.range.commonAncestorContainer.parentElement).toBe(cta); // the quote is the button's text
    expect(result.element).toBe(card); // but the note anchors to the card
  });

  it("keeps the nearest element when no ancestor has the recorded tag and size", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const target = createTarget(boxOf(cta, 16), { document: page.doc });
    target.selectors = target.selectors.map((s) => (s.type === "CssSelector" ? { ...s, value: "#gone" } : s));
    // The card shrinks to a tenth of its recorded width: outside the 0.5 to 2 clamp.
    (cta.closest(".plan") as HTMLElement).style.width = `${target.box.width / 10}px`;
    const result = resolveTarget(target, { document: page.doc });
    expect(result.status).toBe("text");
    expect(result.status === "text" && result.element).toBe(cta);
  });
});

describe("a position-based selector on repeated content (the wrong exact)", () => {
  it("drops to text when three look-alike buttons shift by one: the context says which is which", async () => {
    page = await loadPage(repeatedHtml);
    const buttons = Array.from(page.doc.querySelectorAll("a.buy")) as HTMLElement[];
    expect(buttons).toHaveLength(3);
    const target = createTarget(boxOf(buttons[2]!), { document: page.doc });
    expect(cssOf(target)).toContain(":nth-of-type("); // nothing but position tells the buttons apart
    expect(target.selectors.find((s) => s.type === "TextQuoteSelector")).toMatchObject({ exact: "Buy" });
    expect(target.selectors.find((s) => s.type === "TextQuoteSelector")).toMatchObject({
      prefix: expect.stringMatching(/Plan C $/),
    });
    expect(resolveTarget(target, { document: page.doc }).status).toBe("exact");

    // A fourth card, first in the list: `:nth-of-type(3)` now points at the old second card,
    // whose button has the same text and the same fingerprint.
    const first = page.doc.querySelector(".cards .card") as HTMLElement;
    const extra = first.cloneNode(true) as HTMLElement;
    extra.querySelector("h3")!.textContent = "Plan Z";
    first.before(extra);
    const stale = page.doc.querySelector(cssOf(target)!) as HTMLElement;
    expect(stale).toBe(buttons[1]); // the positional selector is now wrong

    const result = resolveTarget(target, { document: page.doc });
    expect(result.status).toBe("text");
    expect(result.status === "text" && result.element).toBe(buttons[2]);
  });

  it("keeps exact when nothing was inserted", async () => {
    page = await loadPage(repeatedHtml);
    const buttons = Array.from(page.doc.querySelectorAll("a.buy")) as HTMLElement[];
    for (const button of buttons) {
      const target = createTarget(boxOf(button), { document: page.doc });
      const result = resolveTarget(target, { document: page.doc });
      expect(result.status).toBe("exact");
      expect(result.status === "exact" && result.element).toBe(button);
    }
  });
});

describe("a quote stored beside the anchor (the marks reached past the button onto the price)", () => {
  const priceCards = (cards: string[][]) =>
    `<!doctype html><html><head><meta charset="utf-8"><style>
      *{box-sizing:border-box} body{margin:0;font:16px/1.5 system-ui,sans-serif}
      main{width:520px;padding:24px}
      .card{border:1px solid #ddd;padding:12px 16px;margin-bottom:12px}
      .card h3{margin:0}
      .price{margin:0;line-height:24px}
      a.buy{display:inline-block;padding:6px 12px;background:#2b5cff;color:#fff;text-decoration:none}
    </style></head><body><main><div class="cards">${cards
      .map(([name, price]) => `<div class="card"><h3>${name}</h3><p class="price">${price}</p><a class="buy" href="#">Buy</a></div>`)
      .join("")}</div></main></body></html>`;
  const CARDS = [["Plan A", "$10 a month"], ["Plan B", "$20 a month"], ["Plan C", "$30 a month"]];

  /** A note on the third button: the box reaches a fifth of the button's height up onto the price, whose words are the quote. */
  async function noteOnThirdButton() {
    page = await loadPage(priceCards(CARDS));
    const buttons = Array.from(page.doc.querySelectorAll("a.buy")) as HTMLElement[];
    const box = boxOf(buttons[2]!);
    const lift = box.height * 0.2;
    const marks = { x: box.x, y: box.y - lift, width: box.width, height: box.height + lift };
    const target = createTarget(marks, { document: page.doc, words: "$30 a month" });
    const reach = { x: 0, y: -lift, width: box.width, height: box.height + lift };
    return { buttons, target, reach };
  }

  it("is exact on a pristine page, because the quote is still where the marks are", async () => {
    const { buttons, target, reach } = await noteOnThirdButton();
    expect(cssOf(target)).toContain(":nth-of-type(");
    expect(target.selectors.find((s) => s.type === "TextQuoteSelector")).toMatchObject({ exact: "$30 a month", prefix: expect.stringMatching(/Plan C $/) });
    const result = resolveTarget(target, { document: page!.doc, reach: [reach] });
    expect(result.status).toBe("exact");
    expect(result.status === "exact" && result.element).toBe(buttons[2]);
  });

  it("never resolves exact on the wrong card after a card is inserted above (the positional selector now hits another button)", async () => {
    const { buttons, target, reach } = await noteOnThirdButton();
    const first = page!.doc.querySelector(".card") as HTMLElement;
    const extra = first.cloneNode(true) as HTMLElement;
    extra.querySelector("h3")!.textContent = "Plan Z";
    extra.querySelector(".price")!.textContent = "$99 a month";
    first.before(extra);
    expect(page!.doc.querySelector(cssOf(target)!)).toBe(buttons[1]); // the stale selector: the second card's button, same text
    for (const options of [{ reach: [reach] }, {}]) {
      const result = resolveTarget(target, { document: page!.doc, ...options });
      expect(result.status).toBe("text");
      expect(result.status === "text" && (page!.doc.querySelectorAll(".card")[3] as HTMLElement).contains(result.element)).toBe(true);
    }
  });

  it("never resolves exact on the wrong card after a copy of the same card is inserted above", async () => {
    const { buttons, target, reach } = await noteOnThirdButton();
    const first = page!.doc.querySelector(".card") as HTMLElement;
    first.before(buttons[2]!.parentElement!.cloneNode(true)); // the same name, the same price
    expect(page!.doc.querySelector(cssOf(target)!)).toBe(buttons[1]);
    const result = resolveTarget(target, { document: page!.doc, reach: [reach] });
    expect(result.status).toBe("text");
    expect(result.status === "text" && result.element === buttons[1]).toBe(false);
    expect(result.status === "text" && (page!.doc.querySelectorAll(".card")[3] as HTMLElement).contains(result.element)).toBe(true);
  });
});

describe("climbing to the recorded element", () => {
  it("picks the card, not the slightly narrower element inside it", async () => {
    page = await loadPage(
      `<!doctype html><html><body style="margin:0"><div class="card" style="width:440px;padding:20px;box-sizing:border-box">` +
        `<div class="inner" style="width:400px"><p>Words that live inside the inner box.</p></div></div></body></html>`,
    );
    const card = page.get(".card");
    const inner = page.get(".inner");
    expect(inner.getBoundingClientRect().width).toBeCloseTo(400, 0);
    expect(card.getBoundingClientRect().width).toBeCloseTo(440, 0);

    const target = createTarget(boxOf(card), { document: page.doc });
    expect(target.element).toMatchObject({ tag: "div", classes: ["card"] });
    target.selectors = target.selectors.map((s) => (s.type === "CssSelector" ? { ...s, value: "#gone" } : s));

    const result = resolveTarget(target, { document: page.doc });
    expect(result.status).toBe("text");
    expect(result.status === "text" && result.element).toBe(card);
  });

  it("stops climbing once an ancestor is wider than twice the recorded box", async () => {
    page = await loadPage(
      `<!doctype html><html><body style="margin:0"><div class="wide" style="width:900px"><div class="card" style="width:200px">` +
        `<p>Some words that stay put.</p></div></div></body></html>`,
    );
    const card = page.get(".card");
    const target = createTarget(boxOf(card), { document: page.doc });
    target.selectors = target.selectors.map((s) => (s.type === "CssSelector" ? { ...s, value: "#gone" } : s));
    // The card shrinks out of the clamp; the 900 px ancestor is out of range the other way.
    card.style.width = "20px";
    const result = resolveTarget(target, { document: page.doc });
    expect(result.status).toBe("text");
    expect(result.status === "text" && result.element.localName).toBe("p");
  });
});

describe("known limits: a wrong exact the checks cannot see", () => {
  it("identical cards with identical surroundings resolve exact on the wrong card after an insert above", async () => {
    page = await loadPage(
      `<!doctype html><html><body><div class="cards">` +
        `<div class="card"><a class="buy" href="#a">Buy</a></div>`.repeat(4) +
        `</div></body></html>`,
    );
    const buttons = Array.from(page.doc.querySelectorAll("a.buy")) as HTMLElement[];
    const target = createTarget(boxOf(buttons[1]!), { document: page.doc });
    expect(cssOf(target)).toContain(":nth-of-type(");
    expect(resolveTarget(target, { document: page.doc }).status).toBe("exact");

    const first = page.doc.querySelector(".card") as HTMLElement;
    first.before(first.cloneNode(true));

    // The fingerprint, the prefix and the suffix are the same for the card now in that place.
    const result = resolveTarget(target, { document: page.doc });
    expect(result.status).toBe("exact");
    expect(result.status === "exact" && result.element).toBe(buttons[0]); // not buttons[1]: documented in docs/behaviour.md, "Known limits of anchoring"
  });

  it("a text-less image gallery does the same with img:nth-of-type", async () => {
    const pixel = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
    page = await loadPage(
      `<!doctype html><html><body><div class="gallery">` +
        `<img class="photo" alt="" width="80" height="80" src="${pixel}">`.repeat(4) +
        `</div></body></html>`,
    );
    const photos = Array.from(page.doc.querySelectorAll("img.photo")) as HTMLElement[];
    const target = createTarget(boxOf(photos[2]!), { document: page.doc });
    expect(cssOf(target)).toContain("nth-of-type");
    expect(target.selectors.some((s) => s.type === "TextQuoteSelector")).toBe(false);
    expect(resolveTarget(target, { document: page.doc }).status).toBe("exact");

    photos[0]!.before(photos[0]!.cloneNode(true));

    const result = resolveTarget(target, { document: page.doc });
    expect(result.status).toBe("exact");
    expect(result.status === "exact" && result.element).toBe(photos[1]); // not photos[2]
  });

  it("a removed link can resolve as text on a neighbour that has the same quote", async () => {
    page = await loadPage(
      `<!doctype html><html><body><p><a id="one" href="#1">Read more</a></p><p><a id="two" href="#2">Read more</a></p></body></html>`,
    );
    const one = page.get("#one");
    const two = page.get("#two");
    const target = createTarget(boxOf(two), { document: page.doc });
    two.parentElement!.remove(); // the second link is gone
    const result = resolveTarget(target, { document: page.doc });
    // The quote "Read more" is still on the page, at the first link.
    expect(result.status).toBe("text");
    expect(result.status === "text" && result.element).toBe(one);
  });
});

describe("resolveTargets: many notes in one pass", () => {
  it("gives what resolveTarget gives, in order, for every status", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const line = page.get("#panel p:nth-of-type(12)");
    const img = page.get("img.pic");
    const exact = createTarget(boxOf(cta), { document: page.doc });
    const text = createTarget(boxOf(line), { document: page.doc });
    const lost = createTarget(boxOf(img), { document: page.doc });
    // Shift the panel lines (text), remove the image (lost).
    page.get("#panel").insertBefore(page.doc.createElement("p"), page.get("#panel").firstChild);
    img.remove();

    const batch = resolveTargets([exact, text, lost], { document: page.doc });
    expect(batch.map((r) => r.status)).toEqual(["exact", "text", "lost"]);
    const singles = [exact, text, lost].map((t) => resolveTarget(t, { document: page!.doc }));
    expect(batch.map((r) => r.status)).toEqual(singles.map((r) => r.status));
    expect(batch[0]!.status === "exact" && batch[0]!.element).toBe(cta);
    expect(batch[1]!.status === "text" && batch[1]!.element).toBe(line);
  });

  it("returns an empty list for no targets", async () => {
    page = await loadPage(baseHtml);
    expect(resolveTargets([], { document: page.doc })).toEqual([]);
  });
});

describe("lost", () => {
  it("is lost when the element and its text are gone", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const target = createTarget(boxOf(cta), { document: page.doc });
    cta.remove();
    expect(resolveTarget(target, { document: page.doc })).toEqual({ status: "lost" });
  });

  it("is lost when the selector is ambiguous and there is no quote", async () => {
    page = await loadPage(baseHtml);
    const img = page.get("img.pic");
    const target = createTarget(boxOf(img), { document: page.doc });
    // Clone the image: the selector now matches two elements.
    img.after(img.cloneNode(true));
    expect(resolveTarget(target, { document: page.doc }).status).toBe("lost");
  });

  it("does not throw on a selector that is not valid CSS", async () => {
    page = await loadPage(baseHtml);
    const target: NoteTarget = {
      selectors: [{ type: "CssSelector", value: "div[[[" }],
      fingerprint: "t:000000",
      box: { x: 0, y: 0, width: 10, height: 10 },
    };
    expect(resolveTarget(target, { document: page.doc })).toEqual({ status: "lost" });
  });

  it("is lost for a target whose selectors are all of a type this library does not know", async () => {
    page = await loadPage(baseHtml);
    const target: NoteTarget = {
      selectors: [{ type: "XPathSelector", value: "//a" }, { type: "TextPositionSelector", start: 3, end: 9 }],
      fingerprint: "t:000000",
      box: { x: 0, y: 0, width: 1, height: 1 },
    };
    expect(resolveTarget(target, { document: page.doc })).toEqual({ status: "lost" });
  });

  it("uses the known selectors of a target and leaves the unknown ones alone", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const made = createTarget(boxOf(cta), { document: page.doc });
    const mixed: NoteTarget = { ...made, selectors: [{ type: "XPathSelector", value: "//a" }, ...made.selectors] };
    const result = resolveTarget(mixed, { document: page.doc });
    expect(result.status).toBe("exact");
    expect(result.status === "exact" && result.element).toBe(cta);
  });

  it("is lost for a target with no selectors", async () => {
    page = await loadPage(baseHtml);
    const target: NoteTarget = { selectors: [], fingerprint: "t:000000", box: { x: 0, y: 0, width: 1, height: 1 } };
    expect(resolveTarget(target, { document: page.doc }).status).toBe("lost");
  });
});

describe("moved", () => {
  it("is moved when the selector matches but the content changed and the quote is gone", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const target = createTarget(boxOf(cta), { document: page.doc });
    cta.textContent = "Begin now";
    expect(fingerprintOf(cta.textContent)).not.toBe(target.fingerprint);
    const result = resolveTarget(target, { document: page.doc });
    expect(result.status).toBe("moved");
    expect(result.status === "moved" && result.element).toBe(cta);
  });

  it("is text, not moved, when the edited element still holds the quote elsewhere", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const target = createTarget(boxOf(cta), { document: page.doc });
    cta.textContent = "Start free trial today";
    expect(resolveTarget(target, { document: page.doc }).status).toBe("text");
  });

  it("is moved, not exact, when the quoted second sentence was rewritten and the first 64 characters (the fingerprint) are the same", async () => {
    page = await loadPage(baseHtml);
    const intro = page.get("#intro");
    const target = createTarget(boxOf(intro), { document: page.doc });
    const quoted = (target.selectors.find((s) => s.type === "TextQuoteSelector") as { exact: string }).exact;
    expect(quoted).toContain("It remembers where you stopped and never asks you to sign in.");
    expect(resolveTarget(target, { document: page.doc }).status).toBe("exact");

    const first = page.get('#intro p[data-i="0"]');
    first.textContent = (first.textContent as string).replace("It remembers where you stopped and never asks you to sign in.", "Your place is saved for you.");
    // The rewrite lies beyond the first 64 characters: the selector and the fingerprint alone would still say exact.
    const result = resolveTarget(target, { document: page.doc });
    expect(result.status).toBe("moved");
    expect(result.status === "moved" && result.element).toBe(intro);
  });

  it("applies the quote check to every selector: this note is selected by an id, not by position", async () => {
    page = await loadPage(baseHtml);
    const target = createTarget(boxOf(page.get("#intro")), { document: page.doc });
    expect(cssOf(target)).toBe("#intro");
  });
});

describe("duplicate class names", () => {
  it("resolves each of six look-alike buttons to itself", async () => {
    page = await loadPage(duplicateHtml);
    const buttons = Array.from(page.doc.querySelectorAll("a.btn"));
    const targets = buttons.map((b) => createTarget(boxOf(b), { document: page!.doc }));
    targets.forEach((target, i) => {
      const result = resolveTarget(target, { document: page!.doc });
      expect(result.status).toBe("exact");
      expect(result.status === "exact" && result.element).toBe(buttons[i]);
    });
  });

  it("still resolves them after a reflow and a block inserted above that keeps the element types", async () => {
    page = await loadPage(duplicateHtml);
    const buttons = Array.from(page.doc.querySelectorAll("a.btn"));
    const targets = buttons.map((b) => createTarget(boxOf(b), { document: page!.doc }));
    await page.resize(390);
    insertBlockAbove(page.doc, "aside"); // an element type nothing in the page's paths uses
    targets.forEach((target, i) => {
      const result = resolveTarget(target, { document: page!.doc });
      expect(result.status, `button ${i}`).toBe("exact");
      expect(result.status === "exact" && result.element).toBe(buttons[i]);
    });
  });
});

describe("generated ids", () => {
  it("never puts a generated name in a selector, and still resolves exactly", async () => {
    page = await loadPage(generatedHtml);
    const open = page.get("#a1b2c3d4e5f6");
    const compare = page.get("#react-aria-12345");
    const generatedNames = [
      "radix-:r4:",
      ":r1:",
      "headlessui-heading-:r7:",
      "a1b2c3d4e5f6",
      "f47ac10b-58cc-4372-a567-0e02b2c3d479",
      "react-aria-12345",
      "ember1234",
      "css-1a2b3c",
      "sc-bdfBwQ",
      "jsx-3456789",
      "Card_body__x3F2a",
      "Button_root__abXkQ",
      "css-9fz1qa",
      "css-xyz987",
      "sc-hKwDye",
      "jss42",
      "emotion-0",
      "css-k008qs",
    ];
    for (const el of [open, compare, page.get("#real-panel"), page.get("h1"), page.get("section")]) {
      const target = createTarget(boxOf(el), { document: page.doc });
      const json = JSON.stringify(target.selectors);
      for (const name of generatedNames) expect(json, `${name} in ${json}`).not.toContain(name);
      const result = resolveTarget(target, { document: page.doc });
      expect(result.status).toBe("exact");
      expect(result.status === "exact" && result.element).toBe(el);
    }
  });

  it("uses a stable id when there is one", async () => {
    page = await loadPage(generatedHtml);
    const target = createTarget(boxOf(page.get("#real-panel")), { document: page.doc });
    expect(cssOf(target)).toBe("#real-panel");
  });

  it("keeps the facts to non-generated classes", async () => {
    page = await loadPage(generatedHtml);
    const target = createTarget(boxOf(page.get("#a1b2c3d4e5f6")), { document: page.doc });
    // `Button_root__abXkQ` and `css-9fz1qa` are generated; `is-active` is a state, but a real class name.
    expect(target.element?.classes).toEqual(["is-active"]);
  });
});

describe("the overlay host stays out of the way", () => {
  it("does not count the host's text when resolving or when taking the fingerprint", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    const target = createTarget(boxOf(cta), { document: page.doc });

    // A host in the light DOM that repeats the button's text and sits inside it.
    const host = page.doc.createElement("span");
    host.id = "host";
    host.textContent = "overlay words";
    cta.appendChild(host);
    // Counted, the host's words change the button's text: the fingerprint differs, and the quote finds it.
    expect(resolveTarget(target, { document: page.doc }).status).toBe("text");
    expect(resolveTarget(target, { document: page.doc, ignore: host }).status).toBe("exact");
    expect(resolveTarget(target, { document: page.doc, ignore: (el) => el.id === "host" }).status).toBe("exact");
  });
});
