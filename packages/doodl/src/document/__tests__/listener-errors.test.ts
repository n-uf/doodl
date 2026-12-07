import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addMarks, collectReportedErrors, fakeView, makeDoc, record, rect } from "./helpers";

let reported: ReturnType<typeof collectReportedErrors>;
beforeEach(() => {
  reported = collectReportedErrors();
});
afterEach(() => {
  reported.restore();
});

describe("listener isolation: each listener is called on its own", () => {
  it("a throwing listener stops no other listener and no later event, and its error is reported", () => {
    const { doc } = makeDoc();
    const events = record(doc, ["shapesChange", "change", "selectionChange", "historyChange"]);
    let secondShapesListenerRan = 0;
    doc.on("shapesChange", () => {
      throw new Error("first");
    });
    doc.on("shapesChange", () => {
      secondShapesListenerRan++;
    });
    doc.on("change", () => {
      throw new Error("second");
    });

    // the call itself does not throw
    expect(() =>
      doc.transact("Add", (b) => {
        b.add("1", rect("a"));
        b.add("2", rect("b"));
        b.select(["a"]);
      })
    ).not.toThrow();

    // both pages' shapesChange reached the second listener, and the later events fired
    expect(secondShapesListenerRan).toBe(2);
    expect(events.count("shapesChange")).toBe(2);
    expect(events.count("change")).toBe(1);
    expect(events.count("selectionChange")).toBe(1);
    expect(events.count("historyChange")).toBe(1);
    // every error is reported, in the order the listeners threw: two for the two
    // pages' shapesChange, one for change
    expect(reported.errors.map((e) => (e as Error).message)).toEqual(["first", "first", "second"]);
    // the commit is applied and the next one starts clean
    expect(doc.getAllShapes()).toHaveLength(2);
    expect(doc.canUndo()).toBe(true);
    reported.errors.length = 0;
    doc.undo();
    expect(reported.errors.map((e) => (e as Error).message)).toEqual(["first", "first", "second"]);
  });

  it("reports through a microtask that throws when there is no reportError", async () => {
    reported.restore();
    const g = globalThis as { reportError?: unknown };
    const saved = g.reportError;
    delete g.reportError;
    const microtasks: (() => void)[] = [];
    const originalQueue = globalThis.queueMicrotask;
    globalThis.queueMicrotask = (fn) => {
      microtasks.push(fn);
    };
    try {
      const { doc } = makeDoc();
      doc.on("toolChange", () => {
        throw new Error("late");
      });
      expect(() => doc.setTool("rect")).not.toThrow();
      // not yet thrown: it is queued for after the call
      expect(microtasks).toHaveLength(1);
      expect(() => microtasks[0]?.()).toThrow("late");
    } finally {
      globalThis.queueMicrotask = originalQueue;
      if (saved !== undefined) g.reportError = saved;
      reported = collectReportedErrors();
    }
  });

  it("a throwing selectionChange listener does not skip the activePageChange", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["2", rect("a2")]]);
    const events = record(doc, ["activePageChange"]);
    doc.on("selectionChange", () => {
      throw new Error("sel");
    });
    expect(doc.click({ kind: "shape", id: "a2" })).toBe(true);
    expect(events.count("activePageChange")).toBe(1);
    expect(doc.getSelection().ids).toEqual(["a2"]);
    expect((reported.errors[0] as Error).message).toBe("sel");
  });

  it("a throwing undo listener still emits historyChange and historyApplied", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    const events = record(doc, ["historyChange", "historyApplied"]);
    doc.on("shapesChange", () => {
      throw new Error("boom");
    });
    expect(doc.undo()).toBe(true);
    expect(events.count("historyChange")).toBe(1);
    expect(events.count("historyApplied")).toBe(1);
    expect((reported.errors[0] as Error).message).toBe("boom");
  });

  it("a view whose invalidate throws does not stop the other views or the events", () => {
    const { doc } = makeDoc();
    const bad = fakeView();
    const good = fakeView();
    doc.attachView("1", bad);
    doc.attachView("1", good);
    bad.invalidate = () => {
      throw new Error("view");
    };
    // attaching invalidated once already: count from here
    good.invalidations = 0;
    const events = record(doc, ["shapesChange"]);
    doc.transact("Add", (b) => b.add("1", rect("a")));
    expect(good.invalidations).toBe(1);
    expect(events.count("shapesChange")).toBe(1);
    expect((reported.errors[0] as Error).message).toBe("view");
  });

  it("a listener may remove itself or another while the event runs", () => {
    const { doc } = makeDoc();
    const seen: string[] = [];
    const off = doc.on("toolChange", () => {
      seen.push("a");
      off();
    });
    doc.on("toolChange", () => seen.push("b"));
    doc.setTool("rect");
    doc.setTool("select");
    expect(seen).toEqual(["a", "b", "b"]);
  });

  it("DOM semantics: a listener removed by an earlier one is not called in that event; one added during it waits for the next", () => {
    const { doc } = makeDoc();
    const seen: string[] = [];
    let offB = (): void => {};
    let added = false;
    doc.on("toolChange", () => {
      offB();
      if (!added) {
        added = true;
        doc.on("toolChange", () => seen.push("late"));
      }
    });
    offB = doc.on("toolChange", () => seen.push("b"));
    doc.on("toolChange", () => seen.push("c"));
    doc.setTool("rect");
    expect(seen).toEqual(["c"]);
    doc.setTool("select");
    expect(seen).toEqual(["c", "c", "late"]);
  });

  it("a view whose invalidate or ping throws does not break attach, the other views or later pings", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["1", rect("a")]]);
    doc.ping("a"); // no view yet: queued
    const bad = fakeView();
    bad.invalidate = () => {
      throw new Error("invalidate");
    };
    bad.ping = () => {
      throw new Error("ping");
    };
    const good = fakeView();
    expect(() => doc.attachView("1", bad)).not.toThrow();
    expect(() => doc.attachView("1", good)).not.toThrow();
    expect(doc.viewCount("1")).toBe(2);
    expect(reported.errors.map((e) => (e as Error).message)).toEqual(["ping", "invalidate"]);
    // a ping played to both now: the bad view throws, the good one still gets it
    reported.errors.length = 0;
    expect(doc.ping("a")).toBe(true);
    expect(good.pings).toEqual(["a"]);
    expect(reported.errors.map((e) => (e as Error).message)).toEqual(["ping"]);
  });
});

describe("selection events see views and the active page already updated", () => {
  it("invalidates views and updates the active page before selectionChange fires", () => {
    const { doc } = makeDoc();
    addMarks(doc, [["2", rect("a2")]]);
    const v2 = fakeView();
    doc.attachView("2", v2);
    v2.invalidations = 0;
    let seenActive: string | null = null;
    let seenInvalidations = -1;
    doc.on("selectionChange", () => {
      seenActive = doc.activePageId;
      seenInvalidations = v2.invalidations;
    });
    doc.click({ kind: "shape", id: "a2" });
    expect(seenActive).toBe("2");
    expect(seenInvalidations).toBeGreaterThan(0);

    doc.setActivePage("1");
    doc.select(["a2"], { mode: "toggle" });
    doc.select(["a2"], { mode: "add" });
    expect(doc.activePageId).toBe("2");
  });
});

describe("per-page history mode", () => {
  it("emits historyChange when the active page changes", () => {
    const { doc } = makeDoc({ history: { mode: "per-page" } });
    addMarks(doc, [["1", rect("r1")]]);
    const events = record(doc, ["historyChange"]);
    doc.setActivePage("2");
    expect(events.count("historyChange")).toBe(1);
    const state = events.log[0]?.[1] as { canUndo: boolean };
    expect(state.canUndo).toBe(false);
    doc.setActivePage("1");
    expect((events.log[1]?.[1] as { canUndo: boolean }).canUndo).toBe(true);
  });

  it("document mode does not", () => {
    const { doc } = makeDoc();
    const events = record(doc, ["historyChange"]);
    doc.setActivePage("2");
    expect(events.count("historyChange")).toBe(0);
  });
});
