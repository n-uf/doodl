import { answerFor } from "phone-pocket";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { waitForEscape, type EscapeOptions } from "./use-escape";

/** A window whose document knows what has the focus, and what is open above the studio. */
const page = {
  activeElement: null as unknown,
  above: "",
  tool: "select",
  marks: 0,
  querySelector(selectors: string) {
    if (selectors === "#bar") return { dataset: { t: page.tool } };
    if (selectors === "#count") return { textContent: String(page.marks) };
    return page.above && selectors.includes(page.above) ? {} : null;
  },
};
/** A new one for each test: what listens in it stays with it. */
let win: Window;
beforeEach(() => {
  win = Object.assign(new EventTarget(), { document: page }) as unknown as Window;
});
/** A press of Escape; whether the studio used it. */
const escape = (more: object = {}) => {
  const event = Object.assign(new Event("keydown", { cancelable: true }), { key: "Escape", ...more });
  win.dispatchEvent(event);
  return event.defaultPrevented;
};

const ends: (() => void)[] = [];
/** Opens one with an element of its own, which goes when it is closed. */
function open(name: string, closed: string[], options: EscapeOptions = {}) {
  const field = {};
  const element = { contains: (other: unknown) => other === field } as unknown as Element;
  const end = waitForEscape(win, () => (closed.push(name), end()), { places: () => [null, element], ...options });
  ends.push(end);
  return field;
}
/** A press on the document; the right button is 2. */
const click = (button = 0) =>
  win.dispatchEvent(Object.defineProperties(new Event("pointerdown"), { button: { value: button }, target: { value: { closest: (s: string) => (s === "#desk" ? {} : null) } } }));
const openFind = (closed: string[]) => open("find", closed, { focusedOnly: true });

afterEach(() => {
  while (ends.length) ends.pop()!();
  Object.assign(page, { activeElement: null, above: "", tool: "select", marks: 0 });
});

describe("Escape", () => {
  it("closes one thing at a press, the one opened last first", () => {
    const closed: string[] = [];
    for (const name of ["text", "strip"]) open(name, closed);
    expect([escape(), escape(), escape()]).toEqual([true, true, false]);
    expect(closed).toEqual(["strip", "text"]);
  });

  it.each(["before", "after"])("in Find closes Find, with a popover opened %s it", (when) => {
    const closed: string[] = [];
    if (when === "before") open("popover", closed);
    const field = openFind(closed);
    if (when === "after") open("popover", closed);
    page.activeElement = field;
    escape();
    expect(closed).toEqual(["find"]);
    page.activeElement = null;
    escape();
    expect(closed).toEqual(["find", "popover"]);
  });

  it("leaves Find open while the focus is elsewhere, and is the document's then", () => {
    const closed: string[] = [];
    openFind(closed);
    expect(escape()).toBe(false);
    open("popover", closed);
    escape();
    expect(closed).toEqual(["popover"]);
  });

  it("closes what has the focus, though something was opened after it", () => {
    const closed: string[] = [];
    page.activeElement = open("text", closed);
    open("strip", closed);
    escape();
    expect(closed).toEqual(["text"]);
  });

  it("is left to what is open above, but not from inside Find", () => {
    const closed: string[] = [];
    open("text", closed);
    const field = openFind(closed);
    page.above = "#studio .panel.on";
    expect(escape()).toBe(false);
    page.activeElement = field;
    escape();
    expect(closed).toEqual(["find"]);
  });

  it("stays with a text that is written elsewhere, but not with a slider", () => {
    const closed: string[] = [];
    open("text", closed);
    page.activeElement = { tagName: "TEXTAREA", type: "textarea" };
    expect(escape()).toBe(false);
    page.activeElement = { tagName: "INPUT", type: "range" };
    expect(escape()).toBe(true);
    expect(closed).toEqual(["text"]);
  });

  it.each([["a press that is never let go", "select", 0], ["a right click with the polygon tool", "polygon", 2]])("closes what is open after %s", (_name, tool, button) => {
    const closed: string[] = [];
    open("text", closed);
    page.tool = tool;
    click(button);
    expect(escape()).toBe(true);
    expect(closed).toEqual(["text"]);
  });

  it("stays with a half-drawn polygon once, and not with a finished one", () => {
    const closed: string[] = [];
    const chevron = open("text", closed);
    page.tool = "polygon";
    click();
    click();
    // (the focus may still be on the button that opened the text)
    page.activeElement = chevron;
    expect(escape()).toBe(false);
    for (let corner = 0; corner < 3; corner++) click();
    page.marks = 1;
    expect(escape()).toBe(true);
    expect(closed).toEqual(["text"]);
  });

  it("in Find closes Find, and the half-drawn polygon keeps the next one", () => {
    const closed: string[] = [];
    open("text", closed);
    page.tool = "polygon";
    click();
    page.activeElement = Object.assign(openFind(closed), { tagName: "INPUT", type: "text" });
    expect(escape()).toBe(true);
    page.activeElement = null;
    expect(escape()).toBe(false);
    expect(closed).toEqual(["find"]);
  });

  describe("with a finger down in the phone", () => {
    /** What the stage answers on its frame; this is the page in it. */
    let down = true;
    beforeEach(() => {
      down = true;
      const frame = {} as Element;
      answerFor(frame, () => down);
      Object.assign(win, { frameElement: frame });
    });

    it("closes nothing, not even what has the focus or is written in, and is not used here", () => {
      const closed: string[] = [];
      open("text", closed);
      page.activeElement = open("strip", closed);
      expect(escape()).toBe(false);
      page.activeElement = Object.assign(openFind(closed), { tagName: "INPUT", type: "text" });
      expect(escape()).toBe(false);
      expect(closed).toEqual([]);
      down = false;
      expect(escape()).toBe(true);
      expect(closed).toEqual(["find"]);
    });

    it.each(["before", "after"])("is the finger's, whether the finger hears it %s the studio", (when) => {
      const closed: string[] = [];
      const finger = (e: Event) => e.preventDefault();
      if (when === "before") win.addEventListener("keydown", finger, true);
      open("text", closed);
      if (when === "after") win.addEventListener("keydown", finger, true);
      expect(escape()).toBe(true);
      expect(closed).toEqual([]);
    });

    it("leaves a half-drawn polygon as it is: the next one is the polygon's, the one after closes", () => {
      const closed: string[] = [];
      open("text", closed);
      page.tool = "polygon";
      click();
      // (held down, the key repeats)
      expect([escape(), escape({ repeat: true })]).toEqual([false, false]);
      down = false;
      expect(escape()).toBe(false);
      expect(closed).toEqual([]);
      expect(escape()).toBe(true);
      expect(closed).toEqual(["text"]);
    });
  });

  it("still goes to the others when one was ended twice", () => {
    const closed: string[] = [];
    const end = waitForEscape(win, () => {});
    open("text", closed);
    end();
    end();
    expect(escape()).toBe(true);
    expect(closed).toEqual(["text"]);
  });

  it("closes nothing under the phone view, nor while a word is composed", () => {
    const closed: string[] = [];
    page.activeElement = openFind(closed);
    expect(escape({ isComposing: true })).toBe(false);
    page.above = "#studio[data-pv]";
    expect(escape()).toBe(false);
    expect(closed).toEqual([]);
  });
});
