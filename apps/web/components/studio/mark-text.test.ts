import { describe, expect, it } from "vitest";
import { cleanText, countWords, keepOpen, mergePrefs, nextRecent, phoneRows, readShowText, shownMark, wordsLabel } from "./mark-text";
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
  /** The panel as the studio drives it: the stored preference, and the open state that lives only while the line does. */
  const withText = { hasMark: true, hasText: true };
  function panel(stored: string | null = null) {
    let raw = stored;
    let open = false;
    const rows = () => phoneRows(withText, readShowText(raw), open);
    return {
      rows,
      toggle: () => {
        raw = mergePrefs(raw, { showText: !readShowText(raw) });
        open = keepOpen(open, readShowText(raw));
      },
      expand: () => {
        open = !open;
      },
      reload: () => panel(raw),
    };
  }
  const shown = { line: true, full: false, toggle: true };
  const hidden = { line: false, full: false, toggle: true };

  it("turns off and on, any number of times, with the button always there to press", () => {
    const p = panel();
    expect(p.rows()).toEqual(shown);
    for (const want of [hidden, shown, hidden, shown]) {
      p.toggle();
      expect(p.rows()).toEqual(want);
    }
  });

  it("does the same while the text is open, and the text comes back closed", () => {
    const p = panel();
    for (let i = 0; i < 2; i++) {
      p.expand();
      expect(p.rows()).toEqual({ line: true, full: true, toggle: true });
      p.toggle();
      expect(p.rows()).toEqual(hidden);
      p.toggle();
      expect(p.rows()).toEqual(shown);
    }
  });

  it("remembers the choice across a reload", () => {
    let p = panel();
    for (const want of [hidden, shown, hidden, shown]) {
      p.toggle();
      p = p.reload();
      expect(p.rows()).toEqual(want);
    }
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
