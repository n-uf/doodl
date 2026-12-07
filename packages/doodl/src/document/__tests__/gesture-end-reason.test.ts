import { describe, expect, it } from "vitest";
import type { GestureEndReason, GestureInfo } from "../types";
import { addMarks, makeDoc, rect } from "./helpers";

/** Every gestureChange as [began id | null, reason]. */
function watch(doc: ReturnType<typeof makeDoc>["doc"]) {
  const log: [GestureInfo | null, GestureEndReason | undefined][] = [];
  doc.on("gestureChange", (g, reason) => log.push([g, reason]));
  return log;
}

describe("a gesture says why it ended", () => {
  it("begins with no reason, and is active with no endReason", () => {
    const { doc } = makeDoc();
    const log = watch(doc);
    const g = doc.beginGesture("1", { kind: "draw" })!;
    expect(g.endReason).toBeNull();
    expect(log).toHaveLength(1);
    expect(log[0]?.[0]?.id).toBe(g.id);
    expect(log[0]?.[1]).toBeUndefined();
  });

  it("commit: the event and the handle both say \"commit\"", () => {
    const { doc } = makeDoc();
    const log = watch(doc);
    const g = doc.beginGesture("1", { kind: "draw" })!;
    g.setPreview([rect("a")]);
    g.commit();
    expect(log.at(-1)).toEqual([null, "commit"]);
    expect(g.endReason).toBe("commit");
    expect(g.active).toBe(false);
  });

  it("cancel, Escape, read-only and a polygon with fewer than 3 clicks all say \"cancel\"", () => {
    const { doc } = makeDoc();
    const log = watch(doc);

    const a = doc.beginGesture("1")!;
    a.cancel();
    expect(a.endReason).toBe("cancel");

    const b = doc.beginGesture("1")!;
    doc.command("escape");
    expect(b.endReason).toBe("cancel");

    const c = doc.beginGesture("1")!;
    doc.setReadOnly(true);
    expect(c.endReason).toBe("cancel");
    doc.setReadOnly(false);

    const d = doc.beginGesture("1", { kind: "polygon", multiClick: true })!;
    d.addPoint({ x: 1, y: 1 });
    d.commit();
    expect(d.endReason).toBe("cancel");

    expect(log.filter((e) => e[0] === null).map((e) => e[1])).toEqual([
      "cancel",
      "cancel",
      "cancel",
      "cancel",
    ]);
  });

  it("an open polygon finished by a gesture on another page ends as a commit", () => {
    const { doc } = makeDoc();
    const g = doc.beginGesture("1", { kind: "polygon", multiClick: true })!;
    for (const p of [{ x: 1, y: 1 }, { x: 30, y: 1 }, { x: 30, y: 30 }]) g.addPoint(p);
    doc.beginGesture("2");
    expect(g.endReason).toBe("commit");
  });

  it("a gesture that ends does not change its reason afterwards", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    const g = doc.beginGesture("1", { kind: "move" })!;
    g.cancel();
    g.commit();
    g.cancel();
    expect(g.endReason).toBe("cancel");
  });
});
