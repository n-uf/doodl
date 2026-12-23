import { describe, expect, it } from "vitest";
import { afterDelete, endRoom, leastScroll, readingOrder, stepMark } from "./mark-nav";

const at = (id: string, x: number, y: number, page?: number, height = 10) => ({ id, x, y, page, height });
const tall = (id: string, x: number, y: number, height: number) => at(id, x, y, undefined, height);

describe("reading order", () => {
  it("is nothing for no marks, and the mark for one", () => {
    expect(readingOrder([])).toEqual([]);
    expect(readingOrder([at("a", 5, 5)])).toEqual(["a"]);
  });

  it("goes top to bottom, then left to right", () => {
    expect(readingOrder([at("low", 0, 300), at("right", 200, 40), at("left", 10, 40), at("top", 90, 5)])).toEqual(["top", "left", "right", "low"]);
  });

  it("goes by page first", () => {
    expect(readingOrder([at("p3", 0, 1, 3), at("p1b", 0, 700, 1), at("p2", 0, 90, 2), at("p1a", 0, 20, 1)])).toEqual(["p1a", "p1b", "p2", "p3"]);
  });

  it("keeps the order of making for marks at the same place", () => {
    expect(readingOrder([at("first", 10, 10), at("second", 10, 10), at("third", 10, 10)])).toEqual(["first", "second", "third"]);
  });

  it("takes marks that overlap by half the smaller height as one row, left to right", () => {
    // "right" starts a little higher; they share 12 of the lower one's 20
    expect(readingOrder([tall("right", 200, 40, 20), tall("left", 10, 48, 20)])).toEqual(["left", "right"]);
    // a small mark half inside the height of a big one
    expect(readingOrder([tall("big", 200, 0, 100), tall("small", 10, 90, 20)])).toEqual(["small", "big"]);
  });

  it("keeps marks that share less on separate rows", () => {
    expect(readingOrder([tall("upper", 200, 40, 20), tall("lower", 10, 51, 20)])).toEqual(["upper", "lower"]);
  });

  it("does not let a chain of overlaps join rows that are apart", () => {
    const [a, b, c] = [tall("a", 300, 0, 20), tall("b", 200, 8, 20), tall("c", 100, 16, 20)];
    // a and b are one row, so are b and c, but a and c are not: c goes below
    const want = ["b", "a", "c"];
    expect(readingOrder([a!, b!, c!])).toEqual(want);
    expect(readingOrder([c!, b!, a!])).toEqual(want);
    expect(readingOrder([b!, c!, a!])).toEqual(want);
  });

  it("reads the lines inside a tall box from the top", () => {
    const marks = [tall("box", 0, 0, 200), tall("third", 20, 100, 14), tall("first", 60, 10, 14), tall("second", 40, 50, 14)];
    expect(readingOrder(marks)).toEqual(["box", "first", "second", "third"]);
  });

  it("does not join rows across pages", () => {
    expect(readingOrder([at("p2", 0, 5, 2), at("p1", 500, 5, 1)])).toEqual(["p1", "p2"]);
  });

  it("does not reorder the list it is given", () => {
    const marks = [at("b", 0, 2), at("a", 0, 1)];
    readingOrder(marks);
    expect(marks.map((m) => m.id)).toEqual(["b", "a"]);
  });
});

describe("previous and next", () => {
  const order = ["a", "b", "c"];

  it("step one mark, round the ends", () => {
    expect(stepMark(order, "a", 1)).toBe("b");
    expect(stepMark(order, "c", 1)).toBe("a");
    expect(stepMark(order, "a", -1)).toBe("c");
  });

  it("stay on the only mark", () => {
    expect(stepMark(["a"], "a", 1)).toBe("a");
    expect(stepMark(["a"], "a", -1)).toBe("a");
  });

  it("start at an end from no mark", () => {
    expect(stepMark(order, null, 1)).toBe("a");
    expect(stepMark(order, "gone", -1)).toBe("c");
    expect(stepMark([], null, 1)).toBeNull();
  });
});

describe("after a delete", () => {
  it("takes the next mark, else the previous", () => {
    expect(afterDelete(["a", "b", "c"], "b")).toBe("c");
    expect(afterDelete(["a", "b", "c"], "c")).toBe("b");
  });

  it("has nothing left after the only mark", () => {
    expect(afterDelete(["a"], "a")).toBeNull();
    expect(afterDelete([], "a")).toBeNull();
  });

  it("passes over marks that are gone too", () => {
    const alive = (id: string) => id === "a";
    expect(afterDelete(["a", "b", "c"], "b", alive)).toBe("a");
    expect(afterDelete(["a", "b", "c"], "b", () => false)).toBeNull();
  });
});

describe("the room at the document's end", () => {
  it("is none while the panel stays off the desk", () => {
    expect(endRoom(700, 708)).toBe(0);
    expect(endRoom(700, 700)).toBe(0);
  });

  it("is what the panel covers and a gap", () => {
    // the phone's text line reaches 31px over the desk, then the opened text too
    expect(endRoom(700, 669)).toBe(47);
    expect(endRoom(700, 360)).toBe(356);
    expect(endRoom(700.5, 668.2)).toBe(49);
  });
});

describe("the least scroll that shows a mark", () => {
  it("is none for a mark in view", () => {
    expect(leastScroll(120, 160, 100, 400)).toBe(0);
  });

  it("brings it just inside from below or above", () => {
    expect(leastScroll(500, 540, 100, 400)).toBe(140);
    expect(leastScroll(40, 80, 100, 400)).toBe(-60);
  });

  it("shows the start of a mark taller than the view, also with no view left", () => {
    expect(leastScroll(150, 900, 100, 400)).toBe(50);
    expect(leastScroll(500, 540, 100, 90)).toBe(400);
  });
});
