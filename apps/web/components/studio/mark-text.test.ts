import { describe, expect, it } from "vitest";
import { cleanText, countWords, nextRecent, shownMark } from "./mark-text";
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
  });
});
