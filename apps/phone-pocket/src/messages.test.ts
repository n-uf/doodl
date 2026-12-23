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

  it("is quiet when it is opened again after the first gesture, and at every later gesture", () => {
    expect(cuesFor("open", true)).toEqual([]);
    expect(cuesFor("gesture", true)).toEqual([]);
  });

  it("says its home line by itself once in a visit, however often the phone is opened and drawn in", () => {
    let gestured = false;
    const said: string[] = [];
    for (const moment of ["open", "open", "gesture", "gesture", "open", "gesture", "open"] as const) {
      said.push(...lines(cuesFor(moment, gestured)));
      if (moment === "gesture") gestured = true;
    }
    expect(said).toEqual(["hello", "hello", "nice", "home"]);
  });

  it("answers a click with its home line at any time, for a while", () => {
    for (const gestured of [false, true]) expect(cuesFor("ask", gestured)).toEqual([{ at: 0, line: "home", hold: 6000 }]);
  });
});
