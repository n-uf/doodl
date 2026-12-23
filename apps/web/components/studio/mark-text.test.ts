import { describe, expect, it } from "vitest";
import { cleanText, countWords, mergePrefs, nextRecent, phoneRows, pressToggle, readShowText, shownMark, wordsLabel } from "./mark-text";
import type { ShapeEntry } from "./types";

const mark = (id: string, page?: number) => ({ shape: { id, type: "rect" }, page }) as unknown as ShapeEntry;
const ids = (...list: string[]) => new Set(list);

describe("which mark is shown", () => {
  it("follows the mark just drawn with a drawing tool", () => {
    const b = mark("b", 2);
    expect(nextRecent(null, ids("a"), [mark("a"), b], true)).toBe(b);
  });

  it("does not take a mark that came back while selecting or erasing", () => {
    expect(nextRecent(null, ids("a"), [mark("a"), mark("b")], false)).toBeNull();
  });

  it("does not take a replaced mark: the count did not grow", () => {
    expect(nextRecent(null, ids("a"), [mark("b")], true)).toBeNull();
  });

  it("takes nothing from the first list it sees", () => {
    expect(nextRecent(null, null, [mark("a")], true)).toBeNull();
  });

  it("keeps the followed mark as it changes, and drops it once deleted", () => {
    const moved = mark("a", 3);
    expect(nextRecent(mark("a"), ids("a"), [moved], false)).toBe(moved);
    expect(nextRecent(mark("a"), ids("a"), [], false)).toBeNull();
  });

  it("prefers the selected mark over the one just drawn", () => {
    const selected = mark("s");
    const recent = mark("r");
    expect(shownMark(selected, recent)).toBe(selected);
    expect(shownMark(null, recent)).toBe(recent);
    expect(shownMark(null, null)).toBeNull();
  });
});

describe("the text", () => {
  it("is one paragraph", () => {
    expect(cleanText("  two\n lines\t here ")).toBe("two lines here");
    expect(cleanText(undefined)).toBe("");
  });
});

describe("the word count", () => {
  it("counts the words of a text", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("   \n ")).toBe(0);
    expect(countWords("one")).toBe(1);
    expect(countWords("  marks are saved\nas JSON. ")).toBe(5);
    expect(wordsLabel(1)).toBe("1 word");
    expect(wordsLabel(43)).toBe("43 words");
  });
});

describe("the show text preference", () => {
  it("is on by default", () => {
    expect(readShowText(null)).toBe(true);
    expect(readShowText("")).toBe(true);
    expect(readShowText("{}")).toBe(true);
    expect(readShowText('{"theme":"dark"}')).toBe(true);
  });

  it("is off only when it was stored off", () => {
    expect(readShowText('{"showText":false}')).toBe(false);
    expect(readShowText('{"showText":true}')).toBe(true);
  });

  it("falls back to the default on a bad stored value", () => {
    for (const raw of ["not json", "null", "false", '"showText"', "[false]", '{"showText":"false"}', '{"showText":0}', '{"showText":null}'])
      expect(readShowText(raw), raw).toBe(true);
  });

  it("is stored beside the other preferences, also over a bad stored value", () => {
    expect(JSON.parse(mergePrefs('{"theme":"dark","sbw":300}', { showText: false }))).toEqual({ theme: "dark", sbw: 300, showText: false });
    expect(readShowText(mergePrefs("not json", { showText: false }))).toBe(false);
  });
});

describe("the phone panel's text rows", () => {
  /**
   * The panel as the studio drives it: the stored preference, what stands open over the style row, what the button hid,
   * and a mark with or without text.
   */
  function panel(stored: string | null = null) {
    let raw = stored;
    let view = { open: false, list: false };
    let hid: { open: boolean; list: boolean } | null = null;
    const mark = { hasMark: true, hasText: true };
    const state = () => ({ ...phoneRows(mark, readShowText(raw), view.open), list: view.list });
    return {
      state,
      mark,
      press: () => {
        expect(state().toggle, "the button can be pressed").toBe(true);
        const next = pressToggle(readShowText(raw), view, hid, mark.hasText);
        raw = mergePrefs(raw, { showText: next.showText });
        view = { open: next.open, list: next.list };
        hid = next.hidden;
      },
      expand: () => {
        view = { open: true, list: false };
      },
      listAll: () => {
        view = { open: true, list: true };
      },
      reload: () => panel(raw),
    };
  }
  const line = { line: true, full: false, toggle: true, list: false };
  const opened = { line: true, full: true, toggle: true, list: false };
  const listed = { line: true, full: true, toggle: true, list: true };
  const off = { line: false, full: false, toggle: true, list: false };

  /** Off and on twice: each time the same thing has to be back. */
  function offAndOn(p: ReturnType<typeof panel>, want: typeof line) {
    expect(p.state()).toEqual(want);
    for (let i = 0; i < 2; i++) {
      p.press();
      expect(p.state()).toEqual(off);
      p.press();
      expect(p.state()).toEqual(want);
    }
  }

  it("brings the closed line back", () => {
    offAndOn(panel(), line);
  });

  it("brings the opened text back", () => {
    const p = panel();
    p.expand();
    offAndOn(p, opened);
  });

  it("brings the list back", () => {
    const p = panel();
    p.listAll();
    offAndOn(p, listed);
  });

  it("brings the opened panel back on a mark without text", () => {
    const p = panel();
    p.expand();
    p.mark.hasText = false;
    offAndOn(p, opened);
    p.listAll();
    offAndOn(p, listed);
  });

  it("turns on for a mark without text when it was turned off elsewhere, with something to show", () => {
    const p = panel();
    p.press(); // off at the closed line of a mark with text
    p.mark.hasText = false;
    expect(p.state()).toEqual(off);
    p.press();
    expect(p.state()).toEqual(opened);
  });

  it("remembers the choice across a reload", () => {
    let p = panel();
    for (const want of [off, line, off, line]) {
      p.press();
      p = p.reload();
      expect(p.state()).toEqual(want);
    }
  });

  it("can be turned on again after a reload, on a mark without text too", () => {
    const first = panel();
    first.press();
    const p = first.reload();
    p.mark.hasText = false;
    expect(p.state()).toEqual(off);
    p.press();
    expect(p.state()).toEqual(opened);
  });

  it("is dimmed with no mark, on or off", () => {
    for (const show of [true, false]) expect(phoneRows({ hasMark: false, hasText: false }, show, false).toggle).toBe(false);
  });

  it("has no line and a dimmed button when the mark has no text and the panel is closed", () => {
    expect(phoneRows({ hasMark: true, hasText: false }, true, false)).toEqual({ line: false, full: false, toggle: false });
  });

  it("stays open on a mark without text", () => {
    expect(phoneRows({ hasMark: true, hasText: false }, true, true)).toEqual({ line: true, full: true, toggle: true });
  });

  it("closes with no mark left", () => {
    expect(phoneRows({ hasMark: false, hasText: false }, true, true)).toEqual({ line: false, full: false, toggle: false });
  });
});
