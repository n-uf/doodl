/** `isSame`: whether two values of shape data are the same, by what is in them and not by which object they are. */
import { describe, expect, it } from "vitest";
import { isSame } from "../entries/index";

/** Both ways round: the answer may not depend on which one is given first. */
const both = (a: unknown, b: unknown): [boolean, boolean] => [isSame(a, b), isSame(b, a)];
const SAME = [true, true];
const OTHER = [false, false];

describe("isSame", () => {
  it("goes by value for what is no object, and NaN is NaN", () => {
    expect(both(NaN, NaN)).toEqual(SAME);
    expect(both({ x: NaN }, { x: NaN })).toEqual(SAME);
    expect(both(NaN, 0)).toEqual(OTHER);
    expect(both("1", 1)).toEqual(OTHER);
    expect(both(null, undefined)).toEqual(OTHER);
    expect(both(null, {})).toEqual(OTHER);
    // (as `Object.is` has it)
    expect(both(0, -0)).toEqual(OTHER);
  });

  it("an array is not a plain object with the same keys", () => {
    expect(both([1, 2], [1, 2])).toEqual(SAME);
    expect(both([1, 2], { 0: 1, 1: 2 })).toEqual(OTHER);
    expect(both([], {})).toEqual(OTHER);
    expect(both({ points: [] }, { points: {} })).toEqual(OTHER);
    expect(both([1, 2], [2, 1])).toEqual(OTHER);
    expect(both([1, 2], [1, 2, 3])).toEqual(OTHER);
  });

  it("looks into nested plain objects, whatever the order of their keys", () => {
    const shape = { id: "a", style: { stroke: "#000", dash: [4, 2], shadow: { x: 1, y: 2 } } };
    expect(both(shape, { style: { shadow: { y: 2, x: 1 }, dash: [4, 2], stroke: "#000" }, id: "a" })).toEqual(SAME);
    expect(both(shape, { ...shape, style: { ...shape.style, shadow: { x: 1, y: 3 } } })).toEqual(OTHER);
    expect(both(shape, { ...shape, style: { ...shape.style, dash: [4, 3] } })).toEqual(OTHER);
  });

  it("a key that is missing is not one that is undefined", () => {
    expect(both({ a: 1 }, { a: 1, b: undefined })).toEqual(OTHER);
    // (as many keys on both sides, so the count alone does not tell)
    expect(both({ a: undefined }, { b: undefined })).toEqual(OTHER);
    expect(both({ a: undefined }, { a: undefined })).toEqual(SAME);
    // (a name that every object inherits is no key of it)
    expect(both({ toString: undefined }, { a: undefined })).toEqual(OTHER);
  });
});
