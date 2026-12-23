import { describe, expect, it } from "vitest";
import { cuesFor } from "./messages";

const lines = (cues: ReturnType<typeof cuesFor>) => cues.map((c) => c.line);

describe("what the island says", () => {
  it("greets, then praises the first gesture, then says who it is and stays", () => {
    expect(lines(cuesFor("open", false))).toEqual(["hello"]);
    const after = cuesFor("gesture", false);
    expect(lines(after)).toEqual(["nice", "home"]);
    // the praise is over before the next line comes
    expect(after[0]!.at + after[0]!.hold!).toBeLessThan(after[1]!.at);
    expect(after[1]!.hold).toBeUndefined();
  });

  it("does not greet or praise twice", () => {
    expect(lines(cuesFor("open", true))).toEqual(["home"]);
    expect(cuesFor("gesture", true)).toEqual([]);
  });

  it("answers a click with its name: for a while at first, for good later", () => {
    expect(cuesFor("ask", false)).toEqual([{ at: 0, line: "home", hold: 6000 }]);
    expect(cuesFor("ask", true)).toEqual([{ at: 0, line: "home" }]);
  });
});
