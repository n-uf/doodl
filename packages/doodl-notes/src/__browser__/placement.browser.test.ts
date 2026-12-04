/**
 * The placement mode of an anchor (`pinOf`), the scrollers under a point, and the target of a highlight (a range).
 * A highlight's quote is read from the page's text flow, so text in a field or an editable region, which is not in the
 * flow, never reaches it, even when the selection runs across them.
 */

import { afterEach, describe, expect, it } from "vitest";
import { createTarget, nearestElement, resolveTarget } from "../anchor";
import type { Note, TextQuoteSelector } from "../notes";
import { pinOf, resolvable, scrollersAt } from "../scroll";
import { loadPage, type LoadedPage } from "./harness";

const HTML = `<!doctype html><html><head><style>
  body{margin:0;font:16px/1.5 system-ui,sans-serif}
  #head{position:sticky;top:0;height:40px;background:#fff}
  #bar{position:fixed;right:0;top:0;width:200px;height:60px;overflow:auto}
  #bar div{height:200px}
  #panel{height:120px;overflow:auto;margin:20px}
  #panel .inner{height:80px;overflow:scroll;margin:8px}
  #panel .row{height:60px}
  #hid{height:30px;overflow:hidden}
  .tall{height:1500px}
</style></head><body>
<div id="head"><button id="in-head">Sign in</button></div>
<div id="bar"><div><button id="in-bar">Fixed bar</button></div></div>
<p id="plain"><button id="in-plain">Plain</button></p>
<div id="panel"><div class="row"><button id="in-panel">Row</button></div><div class="inner"><div style="height:200px"><button id="in-inner">Nested</button></div></div></div>
<div id="hid"><button id="in-hidden">Hidden overflow</button></div>
<p id="para">Highlights stay on the words you choose, even when the page <b id="bold">reflows</b> between a laptop and a phone.</p>
<textarea id="area">Private draft words here</textarea>
<div id="edit" contenteditable="true">Typed secret words</div>
<p id="after">Closing paragraph after the fields.</p>
<div class="tall"></div>
</body></html>`;

let page: LoadedPage;
afterEach(() => page?.cleanup());

async function load(): Promise<LoadedPage> {
  page = await loadPage(HTML, 900, 700);
  return page;
}

describe("pinOf", () => {
  it("gives a plain element the document mode, with no scrollers", async () => {
    await load();
    expect(pinOf(page.get("#in-plain"))).toEqual({ mode: "document", scrollers: [], sticky: false });
    expect(pinOf(page.get("#in-hidden")).mode).toBe("document"); // overflow: hidden is not a scroller
  });

  it("gives an element in a scrolling panel the scroller mode, innermost scroller first", async () => {
    await load();
    expect(pinOf(page.get("#in-panel"))).toMatchObject({ mode: "scroller", scrollers: [page.get("#panel")] });
    expect(pinOf(page.get("#in-inner")).scrollers).toEqual([page.get(".inner"), page.get("#panel")]);
    // The scroller itself is not in itself, unless asked.
    expect(pinOf(page.get("#panel")).mode).toBe("document");
    expect(pinOf(page.get("#panel"), true).scrollers).toEqual([page.get("#panel")]);
    // A highlight across a panel's paragraphs has the panel as its anchor, and counts it as its scroller.
    expect(pinOf(page.get("#panel"), true).mode).toBe("scroller");
  });

  it("gives an element on a sticky or fixed ancestor the fixed mode, and stops at the fixed one", async () => {
    await load();
    expect(pinOf(page.get("#in-head")).mode).toBe("fixed");
    expect(pinOf(page.get("#head")).mode).toBe("fixed");
    // The fixed bar scrolls inside itself: that scroller is kept, and nothing above it.
    expect(pinOf(page.get("#in-bar"))).toMatchObject({ mode: "fixed", scrollers: [page.get("#bar")] });
    // Only a sticky anchor moves with the page's scroll: a fixed one, or one inside a fixed element, does not.
    expect(pinOf(page.get("#in-head")).sticky).toBe(true);
    expect(pinOf(page.get("#in-bar")).sticky).toBe(false);
  });

  it("moves a fixed note's box (viewport px) by the page's scroll for resolving, and no other note's", async () => {
    await load();
    page.win.scrollTo(0, 120);
    const target = { selectors: [], fingerprint: "", box: { x: 10, y: 20, width: 30, height: 40 } };
    const note = (mode: string) => ({ mode, target }) as unknown as Note;
    expect(resolvable(note("fixed"), page.win).box).toEqual({ x: 10, y: 140, width: 30, height: 40 });
    expect(resolvable(note("document"), page.win)).toBe(target);
    expect(resolvable(note("scroller"), page.win)).toBe(target);
    expect(target.box.y).toBe(20); // the note's own box is left as it was
  });

  it("never counts html or body as a scroller", async () => {
    await load();
    page.doc.body.style.overflow = "auto";
    expect(pinOf(page.get("#in-plain"))).toEqual({ mode: "document", scrollers: [], sticky: false });
  });
});

describe("scrollersAt", () => {
  it("lists the scrollers under a point, innermost first, and none over the plain page", async () => {
    await load();
    const inner = page.get(".inner").getBoundingClientRect();
    const host = page.doc.createElement("span");
    expect(scrollersAt(page.doc, host, inner.left + 20, inner.top + 20)).toEqual([page.get(".inner"), page.get("#panel")]);
    expect(scrollersAt(page.doc, host, 450, 400)).toEqual([]);
    // The panel's own padding (the point is on the scroller, not on a child).
    const panel = page.get("#panel").getBoundingClientRect();
    expect(scrollersAt(page.doc, host, panel.left + 4, panel.top + 4)).toEqual([page.get("#panel")]);
  });

  it("skips the overlay host when it is the top-most element", async () => {
    await load();
    const host = page.doc.createElement("div");
    host.style.cssText = "position:fixed;left:0;top:0;width:900px;height:700px";
    page.doc.body.append(host);
    const row = page.get("#in-panel").getBoundingClientRect();
    expect(scrollersAt(page.doc, host, row.left + 2, row.top + 2)).toEqual([page.get("#panel")]);
  });
});

describe("a highlight's target", () => {
  /** A range over `from..to` of an element's first text node. */
  const rangeOf = (selector: string, from: number, to: number): Range => {
    const walker = page.doc.createTreeWalker(page.get(selector), NodeFilter.SHOW_TEXT);
    const node = walker.nextNode() as Text;
    const range = page.doc.createRange();
    range.setStart(node, from);
    range.setEnd(node, to);
    return range;
  };
  const quoteOf = (target: ReturnType<typeof createTarget>) =>
    target.selectors.find((s): s is TextQuoteSelector => s.type === "TextQuoteSelector");

  it("is the range's own text, with its prefix and suffix, anchored to the nearest element", async () => {
    await load();
    const range = rangeOf("#para", 11, 30); // "stay on the words y"
    const target = createTarget({ x: 0, y: 0, width: 10, height: 10 }, { document: page.doc, range });
    const quote = quoteOf(target);
    expect(quote?.exact).toBe("stay on the words y");
    expect(quote?.prefix?.trimEnd().endsWith("Highlights")).toBe(true);
    expect(quote?.suffix?.startsWith("ou choose")).toBe(true);
    expect(nearestElement(range)).toBe(page.get("#para"));
    expect(target.selectors.find((s) => s.type === "CssSelector")).toMatchObject({ value: "#para" });
    expect(resolveTarget(target as never, { document: page.doc }).status).toBe("exact");
  });

  it("spans inline elements: the quote reads across the bold text", async () => {
    await load();
    const para = page.get("#para");
    const range = page.doc.createRange();
    range.setStart(para.firstChild as Text, 40); // "...when the page "
    range.setEnd(page.get("#bold").firstChild as Text, 4); // "refl"
    const quote = quoteOf(createTarget({ x: 0, y: 0, width: 10, height: 10 }, { document: page.doc, range }));
    expect(quote?.exact.endsWith("refl")).toBe(true);
    expect(quote?.exact.includes("page ")).toBe(true);
  });

  it("never holds text of a field or an editable region, even in a selection that runs across them", async () => {
    await load();
    page.get<HTMLTextAreaElement>("#area").value = "Typed into the field: 4417";
    const range = page.doc.createRange();
    range.setStart(page.get("#para").firstChild as Text, 0);
    range.setEnd(page.get("#after").firstChild as Text, 20);
    const target = createTarget({ x: 0, y: 0, width: 10, height: 10 }, { document: page.doc, range });
    const text = JSON.stringify(target);
    expect(quoteOf(target)?.exact).toContain("Closing paragraph");
    for (const secret of ["Private draft", "4417", "Typed secret", "Typed into the field"]) expect(text).not.toContain(secret);
  });

  it("has no quote for a selection that holds no page text (inside a field or an editable region)", async () => {
    await load();
    const inEditor = rangeOf("#edit", 0, 11);
    expect(quoteOf(createTarget({ x: 0, y: 0, width: 10, height: 10 }, { document: page.doc, range: inEditor }))).toBeUndefined();
    const inArea = rangeOf("#area", 0, 7);
    expect(quoteOf(createTarget({ x: 0, y: 0, width: 10, height: 10 }, { document: page.doc, range: inArea }))).toBeUndefined();
  });

  it("is found again by its range: resolveTargets with `ranges` returns the quote's range, also when the element matched", async () => {
    await load();
    const range = rangeOf("#para", 0, 20);
    const target = createTarget({ x: 0, y: 0, width: 10, height: 10 }, { document: page.doc, range });
    const { resolveTargets } = await import("../anchor");
    const [plain, ranged] = [
      resolveTargets([target as never], { document: page.doc })[0],
      resolveTargets([target as never], { document: page.doc, ranges: [true] })[0],
    ];
    expect(plain).toMatchObject({ status: "exact" });
    expect((plain as { range?: Range }).range).toBeUndefined();
    expect(ranged).toMatchObject({ status: "exact" });
    expect((ranged as { range: Range }).range.toString()).toBe("Highlights stay on t");
  });
});
