/** What is hidden in the state a page is in, what stands for it, and what may be opened. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { disclosuresOf, openAround, setDisclosure } from "../disclosure";
import { isHidden, visibleAround } from "../visibility";
import { openPage } from "./page";
import type { Page } from "./page";

let page: Page;
afterEach(() => page.close());

const hidden = (selector: string): boolean => isHidden(page.get(selector));
const around = (selector: string): string | undefined => visibleAround(page.get(selector))?.id;

describe("isHidden", () => {
  it("in a closed <details>, but not its summary, and not the <details> itself", () => {
    page = openPage(`<details id="d" data-box="0 0 400 40"><summary id="s" data-box="0 0 400 40"><b id="b" data-box="0 0 50 20">Q</b></summary><p id="p" data-box="0 40 400 100">A</p></details>`);
    expect([hidden("#p"), hidden("#s"), hidden("#b"), hidden("#d")]).toEqual([true, false, false, false]);
    expect(around("#p")).toBe("s");
    page.get<HTMLDetailsElement>("#d").open = true;
    expect(hidden("#p")).toBe(false);
  });

  it("a section in a closed section: what stands for it is the outer one's summary", () => {
    page = openPage(`<details id="o" data-box="0 0 400 40"><summary id="os" data-box="0 0 400 40">O</summary>
      <details id="i" data-box="0 40 400 40"><summary id="is" data-box="0 40 400 40">I</summary><p id="p" data-box="0 80 400 100">A</p></details></details>`);
    expect(around("#p")).toBe("os");
    page.get<HTMLDetailsElement>("#o").open = true;
    expect(around("#p")).toBe("is");
  });

  it.each(["display:none", "visibility:hidden", "opacity:0"])("with %s on an ancestor", (css) => {
    page = openPage(`<div id="w" data-box="0 0 400 300"><div id="a" data-box="0 0 400 100" style="${css}"><p id="p" data-box="0 0 400 50">A</p></div></div>`);
    expect(hidden("#p")).toBe(true);
    expect(around("#p")).toBe("w");
  });

  it("cut away by a wrapper with no height (an accordion's answer), which its item stands for", () => {
    page = openPage(`<div id="item" data-box="0 0 400 40"><button data-box="0 0 400 40">Q</button><div id="answer" data-box="0 40 400 0" style="overflow:hidden"><p id="p" data-box="0 40 400 100">A</p></div></div>
      <div id="next" data-box="0 40 400 40">Next</div>`);
    expect(hidden("#p")).toBe(true);
    expect(around("#p")).toBe("item");
    page.box("#answer", "0 40 400 100");
    expect(hidden("#p")).toBe(false);
  });

  it("needs a tenth of it to be left", () => {
    page = openPage(`<div id="w" data-box="0 0 400 200" style="overflow:hidden"><p id="p" data-box="0 0 400 1000">A</p></div>`);
    expect(hidden("#p")).toBe(false);
    page.box("#w", "0 0 400 90");
    expect(hidden("#p")).toBe(true);
  });

  it("a slide beside the one that is shown, and a part cut out by clip-path", () => {
    page = openPage(`<div id="c" data-box="0 0 400 200" style="overflow:clip"><p id="one" data-box="0 0 400 200">1</p><p id="two" data-box="400 0 400 200">2</p></div>
      <div id="cut" data-box="0 300 400 100" style="clip-path:inset(50%)"><p id="p" data-box="0 300 400 100">A</p></div>`);
    expect([hidden("#one"), hidden("#two"), around("#two")]).toEqual([false, true, "c"]);
    expect(hidden("#p")).toBe(true);
    page.get("#cut").style.cssText = "";
    page.get("#cut").setAttribute("style", "clip-path:inset(0 0 40px 0 round 8px)");
    expect(hidden("#p")).toBe(false);
  });

  it("not what can be scrolled to: out of the window, or scrolled away in a panel", () => {
    page = openPage(`<div id="panel" data-box="0 0 400 200" style="overflow:auto"><p id="p" data-box="0 900 400 50">A</p></div><p id="far" data-box="0 2500 400 50">B</p>`);
    expect([hidden("#p"), hidden("#far")]).toEqual([false, false]);
    // A panel that is folded, or is itself cut away, shows nothing of what is in it.
    page.box("#panel", "0 0 400 2");
    expect(hidden("#p")).toBe(true);
  });

  it("not cut by an ancestor it is positioned out of", () => {
    page = openPage(`<div data-box="0 0 100 20" style="overflow:hidden"><p id="fixed" data-box="0 400 100 50" style="position:fixed">A</p><p id="abs" data-box="0 400 100 50" style="position:absolute">B</p></div>
      <div data-box="0 0 100 20" style="overflow:hidden;position:relative"><p id="held" data-box="0 400 100 50" style="position:absolute">C</p></div>`);
    expect([hidden("#fixed"), hidden("#abs"), hidden("#held")]).toEqual([false, false, true]);
  });

  it("with nothing around it but the page, nothing stands for it", () => {
    page = openPage(`<dialog id="d" data-box="0 0 400 200" style="display:none"><p id="p" data-box="0 0 400 50">A</p></dialog>`);
    expect(hidden("#p")).toBe(true);
    expect(visibleAround(page.get("#p"))).toBeUndefined();
  });
});

describe("openAround", () => {
  it("opens every <details> around it, and what waits to be found, and tells the page of that", () => {
    page = openPage(`<details id="o"><summary>O</summary><div id="u" hidden="until-found"><details id="i"><summary>I</summary><p id="p">A</p></details></div></details><details id="other"><summary>X</summary></details>`);
    const heard = vi.fn();
    page.doc.addEventListener("beforematch", heard);
    expect(openAround(page.get("#p"))).toBe(true);
    expect(["#o", "#i", "#other"].map((id) => page.get<HTMLDetailsElement>(id).open)).toEqual([true, true, false]);
    expect(page.get("#u").hasAttribute("hidden")).toBe(false);
    expect(heard).toHaveBeenCalledOnce();
    expect(openAround(page.get("#p"))).toBe(false);
  });

  it("leaves a section shut for a note on its summary, and what is hidden for good", () => {
    page = openPage(`<details id="d"><summary id="s">S</summary></details><div id="h" hidden><p id="p">A</p></div>`);
    expect([openAround(page.get("#s")), openAround(page.get("#p"))]).toEqual([false, false]);
    expect(page.get<HTMLDetailsElement>("#d").open).toBe(false);
  });
});

describe("setDisclosure", () => {
  it("opens and closes a <details>, presses a button that only expands, and chooses a tab", () => {
    page = openPage(`<details id="d"><summary>S</summary></details><button id="b" aria-expanded="false">More</button><div id="t" role="tab" aria-selected="false">Tab</div>`);
    const pressed: string[] = [];
    page.doc.addEventListener("click", (event) => pressed.push((event.target as Element).id));
    expect(setDisclosure(page.get("#d"), true)).toBe(true);
    expect(page.get<HTMLDetailsElement>("#d").open).toBe(true);
    expect(setDisclosure(page.get("#b"), true)).toBe(true);
    expect(setDisclosure(page.get("#t"), true)).toBe(true);
    expect(pressed).toEqual(["b", "t"]);
    // As it is already: nothing is pressed. A tab is not closed.
    expect(setDisclosure(page.get("#b"), false)).toBe(true);
    page.get("#t").setAttribute("aria-selected", "true");
    expect(setDisclosure(page.get("#t"), false)).toBe(false);
    expect(pressed).toEqual(["b", "t"]);
  });

  it("presses nothing that could do more", () => {
    page = openPage(`<a id="link" href="/away" aria-expanded="false">Go</a>
      <form><button id="send" aria-expanded="false">Send</button><button id="plain" type="button" aria-expanded="false">More</button></form>
      <button id="menu" aria-haspopup="menu" aria-expanded="false">Menu</button>
      <button id="off" disabled aria-expanded="false">Off</button>
      <input id="field" role="combobox" aria-expanded="false">
      <button id="buy">Buy</button>`);
    const pressed: string[] = [];
    page.doc.addEventListener("click", (event) => pressed.push((event.target as Element).id));
    for (const id of ["link", "send", "menu", "off", "field", "buy"]) expect(setDisclosure(page.get(`#${id}`), true), id).toBe(false);
    expect(setDisclosure(page.get("#plain"), true)).toBe(true);
    expect(pressed).toEqual(["plain"]);
    expect(disclosuresOf(page.doc, 10).map(({ element }) => element.id)).toEqual(["plain"]);
  });

  it("leaves alone what cannot be pressed: a part of a drawing that says it opens something", () => {
    page = openPage(`<svg id="more" aria-expanded="false"><g id="tab" role="tab" aria-selected="false"></g></svg><button id="b" aria-expanded="false">More</button>`);
    for (const id of ["more", "tab"]) expect(setDisclosure(page.get(`#${id}`), true), id).toBe(false);
    expect(disclosuresOf(page.doc, 10).map(({ element }) => element.id)).toEqual(["b"]);
  });
});
