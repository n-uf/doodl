import { afterEach, describe, expect, it } from "vitest";
import { waitForEscape, type EscapeOptions } from "./use-escape";

/** A window whose document knows what has the focus, and what is open above the studio. */
const page = { activeElement: null as unknown, above: "", querySelector: (selectors: string) => (page.above && selectors.includes(page.above) ? {} : null) };
const win = Object.assign(new EventTarget(), { document: page }) as unknown as Window;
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
  const end = waitForEscape(win, () => (closed.push(name), end()), { place: () => element, ...options });
  ends.push(end);
  return field;
}
const openFind = (closed: string[]) => open("find", closed, { focusedOnly: true });

afterEach(() => {
  while (ends.length) ends.pop()!();
  page.activeElement = null;
  page.above = "";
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

  it("closes nothing under the phone view, nor while a word is composed", () => {
    const closed: string[] = [];
    page.activeElement = openFind(closed);
    expect(escape({ isComposing: true })).toBe(false);
    page.above = "#studio[data-pv]";
    expect(escape()).toBe(false);
    expect(closed).toEqual([]);
  });
});
