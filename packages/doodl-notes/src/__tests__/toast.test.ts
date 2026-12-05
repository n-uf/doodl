import { describe, expect, it } from "vitest";
import { ERROR_MS, INFO_MAX_MS, INFO_MIN_MS, toastMs } from "../toast";

describe("how long a status message stays", () => {
  it("is 5 s for a short message, and longer for a long one, up to 10 s", () => {
    expect(toastMs("Imported 2 notes.")).toBe(INFO_MIN_MS);
    const words = (count: number) => Array.from({ length: count }, () => "word").join(" ");
    expect(toastMs(words(20))).toBe(INFO_MIN_MS);
    // 4 s and 50 ms a word.
    expect(toastMs(words(40))).toBe(6000);
    expect(toastMs(words(80))).toBe(8000);
    expect(toastMs(words(500))).toBe(INFO_MAX_MS);
  });

  it("is 10 s for an error, whatever its length", () => {
    expect(toastMs("Could not copy.", "error")).toBe(ERROR_MS);
    expect(toastMs("word ".repeat(500), "error")).toBe(ERROR_MS);
  });

  it("counts no empty words", () => {
    expect(toastMs("   ")).toBe(INFO_MIN_MS);
  });
});
