import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentPlugin, DocumentTransaction, EffectsController } from "../contracts";
import { box, type BoxDocument, type BoxShape, createBoxes, createTestHistory, idsOn, recordChanges, schema } from "../kernel/__tests__/harness";
import { DEFAULT_STYLE } from "../kernel/styles";

const boxes = (...ids: string[]): BoxShape[] => ids.map((id) => box(id));
/** One page, `"main"`, with these shapes. */
const withShapes = (...shapes: BoxShape[]): BoxDocument => createBoxes({ pages: [{ id: "main", shapes }] });

describe("without a page", () => {
  const GLOBALS = ["window", "document", "HTMLElement", "requestAnimationFrame", "reportError", "devicePixelRatio", "getComputedStyle"];
  beforeEach(() => {
    for (const name of GLOBALS) {
      Object.defineProperty(globalThis, name, {
        configurable: true,
        get: () => {
          throw new Error(`the kernel read ${name}`);
        },
      });
    }
  });
  afterEach(() => {
    for (const name of GLOBALS) Reflect.deleteProperty(globalThis, name);
  });

  it("a document does all it does", async () => {
    vi.resetModules();
    const kernel = await import("../entries/index");
    const doc = createBoxes({ schema: kernel.createSchema([...schema.defs]) as unknown as typeof schema, history: createTestHistory() });
    doc.on("change", () => {});
    doc.transact("Add", (tx) => boxes("a", "b").forEach((shape) => tx.add("main", shape)));
    doc.selectAll();
    doc.nudgeSelection(1, 0);
    doc.bringToFront(["a"]);
    doc.locate("a", { ping: true });
    doc.ephemeral.set({ actorId: "local", pageId: "main", kind: "draw" });
    expect(doc.undo()).toBe(true);
    expect(kernel.cursorToCss(kernel.CURSORS.rect)).toContain("url(");
    expect(kernel.generateShapeId()).not.toBe(kernel.generateShapeId());
    doc.destroy();
  });
});

describe("a new document", () => {
  it("has one page, the default styles and the first tool", () => {
    const doc = createBoxes({ tools: [{ id: "pen", label: "Pen" }, { id: "rect", label: "Rect" }] });
    expect(doc.getSnapshot()).toMatchObject({ selection: { ids: [] }, tool: "pen", style: DEFAULT_STYLE, readOnly: false, activePageId: "main" });
    expect(doc.getSnapshot().textStyle).toEqual({ fontFamily: "sans-serif", fontSize: 16, fontWeight: "normal", fontStyle: "normal", textAlign: "left", opacity: 1 });
    expect(doc.pageIds).toEqual(["main"]);
    expect(doc.effects).toBeNull();
    expect(createBoxes({ tool: "x" }).getSnapshot().tool).toBe("x");
    expect(createBoxes().getSnapshot().tool).toBeNull();
  });

  it("puts the shapes it is given in paint order, and an id has one shape", () => {
    const doc = createBoxes({
      pages: [
        { id: "p1", size: { width: 5, height: 6 }, shapes: [box("top", { behavior: "transient" }), box("a"), box("back", { behavior: "backdrop" }), box("a", { x: 9 })] },
        { id: "p2" },
      ],
    });
    expect(idsOn(doc, "p1")).toEqual(["back", "a", "top"]);
    expect(doc.getShape("a")).toEqual(box("a", { x: 9 }));
    expect(doc.getPageSize("p1")).toEqual({ width: 5, height: 6 });
    expect(doc.getPageSize("p2")).toBeNull();
    expect(doc.getPageOf("a")).toBe("p1");
    expect(doc.getPageOf("nobody")).toBeUndefined();
  });
});

describe("pages", () => {
  it("are added, sized, made active and removed, and each is told once", () => {
    const doc = createBoxes({ pages: [{ id: "p1" }] });
    const told = vi.fn();
    doc.on("pagesChange", told);
    doc.setPage("p2", { width: 10, height: 20 });
    doc.setPage("p2", { width: 10, height: 20 });
    doc.setPage("p2");
    expect(told.mock.calls).toEqual([[{ pageIds: ["p1", "p2"], activePageId: "p1" }]]);
    doc.setPage("p2", { width: 11, height: 20 });
    expect(doc.getPageSize("p2")).toEqual({ width: 11, height: 20 });
    doc.setActivePage("p2");
    doc.setActivePage("nowhere");
    expect(doc.getSnapshot().activePageId).toBe("p2");
    expect(told).toHaveBeenCalledTimes(3);
    doc.removePage("nowhere");
    doc.removePage("p2");
    expect(told).toHaveBeenLastCalledWith({ pageIds: ["p1"], activePageId: "p1" });
    doc.removePage("p1");
    expect(doc.getSnapshot().activePageId).toBe("");
    doc.setPage("p9");
    expect(doc.getSnapshot().activePageId).toBe("p9");
  });

  it("take their shapes, their selection and their gesture with them", () => {
    const doc = createBoxes({ pages: [{ id: "p1", shapes: boxes("a") }, { id: "p2", shapes: boxes("b") }] });
    const changes = recordChanges(doc);
    doc.select(["a", "b"]);
    const cancel = vi.fn();
    doc.beginGesture({ pageId: "p1", cancel });
    doc.removePage("p2");
    expect(cancel).not.toHaveBeenCalled();
    doc.setPage("p2");
    doc.removePage("p1");
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(doc.getShape("a")).toBeUndefined();
    expect(doc.getSelection()).toEqual({ ids: [], byPage: new Map() });
    expect(changes).toEqual([]);
  });
});

describe("a transaction", () => {
  it("is one change over pages, and reads what it did so far", () => {
    const doc = createBoxes({ pages: [{ id: "p1", shapes: boxes("a") }, { id: "p2" }] });
    const changes = recordChanges(doc);
    const result = doc.transact(
      "Several",
      (tx) => {
        tx.add("p2", box("b"));
        tx.update("a", { x: 1 });
        tx.update("a", (shape) => ({ ...shape, y: shape.x + 1 }));
        expect(tx.get("a")).toEqual(box("a", { x: 1, y: 2 }));
        tx.remove("b");
        expect(tx.get("b")).toBeUndefined();
        tx.add("p2", box("c"));
        tx.select(["c"]);
        expect(doc.getShape("a")).toEqual(box("a"));
      },
      { origin: "user", coalesceKey: "k" }
    );
    expect(changes).toEqual([result]);
    expect(result).toMatchObject({ label: "Several", origin: "user", coalesceKey: "k", pageIds: ["p2", "p1"], selectionBefore: [], selectionAfter: ["c"] });
    expect(result!.patches.map(({ id }) => id)).toEqual(["c", "a"]);
    expect(doc.getSelection().byPage).toEqual(new Map([["p2", ["c"]]]));
  });

  it("that throws changes nothing, tells nothing and gives the error on", () => {
    const doc = withShapes(...boxes("a", "b"));
    doc.select(["a"]);
    const before = doc.getSnapshot();
    const listener = vi.fn();
    doc.subscribe(listener);
    const changes = recordChanges(doc);
    expect(() =>
      doc.transact("Broken", (tx) => {
        tx.update("a", { x: 5 });
        tx.remove("b");
        tx.reorder(["a"], null);
        tx.add("main", box("c"));
        tx.select(["c"]);
        doc.select(["b"]);
        throw new Error("no");
      })
    ).toThrow("no");
    expect(() => doc.transact("Nowhere", (tx) => tx.add("nowhere", box("c")))).toThrow('"nowhere"');
    expect(doc.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    expect(changes).toEqual([]);
    expect(doc.transact("Works", (tx) => tx.remove("b"))!.id).toBe(1);
  });

  it("that changes nothing is none", () => {
    const doc = withShapes(...boxes("a", "b"));
    const before = doc.getSnapshot();
    const nothing = doc.transact("Nothing", (tx) => {
      tx.update("a", { x: 0, style: {} });
      tx.update("nobody", { x: 1 });
      tx.remove("nobody");
      tx.reorder(["b"], "a");
      tx.reorder(["nobody", "a"], null);
      tx.add("main", box("c"));
      tx.remove("c");
    });
    expect(nothing).toBeNull();
    doc.bringToFront(["b"]);
    doc.sendBackward(["a"]);
    expect(doc.getSnapshot()).toBe(before);
  });

  it("can change the selection alone, and is then no transaction", () => {
    const doc = withShapes(...boxes("a"));
    const changes = recordChanges(doc);
    expect(doc.transact("Select", (tx) => tx.select(["a", "nobody"]))).toBeNull();
    expect(doc.getSelection().ids).toEqual(["a"]);
    expect(changes).toEqual([]);
  });

  it("in a transaction is a part of it", () => {
    const doc = withShapes(...boxes("a", "b"));
    const changes = recordChanges(doc);
    doc.transact("Outer", (tx) => {
      tx.add("main", box("c"));
      expect(doc.transact("Inner", (inner) => inner.update("c", { x: 3 }))).toBeNull();
      doc.sendToBack(["c"]);
      doc.select(["c"]);
      expect(() => doc.removePage("main")).toThrow();
      expect(() => doc.reprojectPage("main", (shape) => shape)).toThrow();
      expect(() => doc.amendTransaction(1, () => {})).toThrow();
    });
    expect(changes.map((tx) => tx.label)).toEqual(["Outer"]);
    expect(idsOn(doc)).toEqual(["c", "a", "b"]);
    expect(doc.getSelection().ids).toEqual(["c"]);
  });

  it("keeps a shape's id and type, and gives an id that is there its new shape in its place", () => {
    const doc = withShapes(...boxes("a", "b"));
    doc.transact("Rename", (tx) => tx.update("a", () => ({ ...box("z", { x: 1 }), type: "other" as "box" })));
    expect(doc.getShape("a")).toEqual(box("a", { x: 1 }));
    doc.transact("Again", (tx) => tx.add("main", box("a", { x: 2 })));
    expect(doc.getPageSnapshot("main")).toEqual([box("a", { x: 2 }), box("b")]);
  });

  it("puts shapes right above another, or at the bottom of their tier", () => {
    const doc = withShapes(box("back", { behavior: "backdrop" }), ...boxes("a", "b", "c", "d"));
    doc.transact("Order", (tx) => tx.reorder(["d", "a", "d", "b"], "b"));
    expect(idsOn(doc)).toEqual(["back", "b", "d", "a", "c"]);
    doc.transact("Order", (tx) => tx.reorder(["c", "d"], null));
    expect(idsOn(doc)).toEqual(["back", "c", "d", "b", "a"]);
    doc.transact("Order", (tx) => tx.reorder(["back"], "b"));
    expect(idsOn(doc)).toEqual(["back", "c", "d", "b", "a"]);
  });

  it("reorders on each page by itself", () => {
    const doc = createBoxes({ pages: [{ id: "p1", shapes: boxes("a", "b", "c") }, { id: "p2", shapes: boxes("d", "e", "f") }] });
    doc.transact("Order", (tx) => tx.reorder(["c", "f", "b", "e"], null));
    expect([idsOn(doc, "p1"), idsOn(doc, "p2")]).toEqual([["c", "b", "a"], ["f", "e", "d"]]);
    doc.transact("Order", (tx) => tx.reorder(["c", "f"], "a"));
    expect([idsOn(doc, "p1"), idsOn(doc, "p2")]).toEqual([["b", "a", "c"], ["f", "e", "d"]]);
  });

  it("puts a shape whose tier changes on top of the new one", () => {
    const doc = withShapes(...boxes("a", "b"), box("s", { behavior: "staged" }), box("t", { behavior: "staged" }));
    expect(idsOn(doc)).toEqual(["s", "t", "a", "b"]);
    doc.transact("Accept", (tx) => tx.update("s", { behavior: undefined }));
    expect(idsOn(doc)).toEqual(["t", "a", "b", "s"]);
  });

  it("of the user is refused in a document that is read only; the host's is not", () => {
    const doc = withShapes(...boxes("a", "b"));
    doc.select(["a"]);
    const cancel = vi.fn();
    doc.beginGesture({ pageId: "main", cancel });
    doc.setReadOnly(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(doc.transact("Draw", (tx) => tx.remove("a"), { origin: "user" })).toBeNull();
    expect([doc.deleteSelection(), doc.nudgeSelection(1, 1)]).toEqual([false, false]);
    doc.bringToFront(["a"]);
    expect(idsOn(doc)).toEqual(["a", "b"]);
    expect(doc.transact("Sync", (tx) => tx.remove("b"))).not.toBeNull();
    expect(doc.getSnapshot().readOnly).toBe(true);
  });
});

describe("the order", () => {
  const order = (change: (doc: BoxDocument) => void, ...shapes: BoxShape[]): string => {
    const doc = withShapes(...(shapes.length ? shapes : boxes("a", "b", "c", "d")));
    change(doc);
    return idsOn(doc).join("");
  };

  it("goes to the front and the back, one step and the whole way, and keeps the picked in order", () => {
    expect(order((doc) => doc.bringToFront(["b", "a"]))).toBe("cdab");
    expect(order((doc) => doc.sendToBack(["d", "c"]))).toBe("cdab");
    expect(order((doc) => doc.bringForward(["a"]))).toBe("bacd");
    expect(order((doc) => doc.bringForward(["a", "b"]))).toBe("cabd");
    expect(order((doc) => doc.bringForward(["a", "d"]))).toBe("bacd");
    expect(order((doc) => doc.bringForward(["c", "d"]))).toBe("abcd");
    expect(order((doc) => doc.sendBackward(["d"]))).toBe("abdc");
    expect(order((doc) => doc.sendBackward(["c", "d"]))).toBe("acdb");
    expect(order((doc) => doc.sendBackward(["a", "c"]))).toBe("acbd");
  });

  it("stays inside the tier", () => {
    const shapes = [box("g", { behavior: "backdrop" }), box("h", { behavior: "backdrop" }), ...boxes("a", "b"), box("t", { behavior: "transient" })];
    expect(order((doc) => doc.bringToFront(["g"]), ...shapes)).toBe("hgabt");
    expect(order((doc) => doc.bringForward(["h", "b"]), ...shapes)).toBe("ghabt");
    expect(order((doc) => doc.sendToBack(["b", "t"]), ...shapes)).toBe("ghbat");
  });

  it("moves a group as one, and steps over another group as over one shape", () => {
    const g = { groupId: "g" };
    const shapes = [box("a"), box("m", g), box("n", g), box("b")];
    expect(order((doc) => doc.bringToFront(["m"]), ...shapes)).toBe("abmn");
    expect(order((doc) => doc.sendBackward(["n"]), ...shapes)).toBe("mnab");
    expect(order((doc) => doc.bringForward(["a"]), ...shapes)).toBe("mnab");
    expect(order((doc) => doc.sendBackward(["b"]), ...shapes)).toBe("abmn");
  });

  it("leaves a locked shape where it is", () => {
    expect(order((doc) => doc.bringToFront(["a", "b"]), box("a", { locked: true }), ...boxes("b", "c"))).toBe("acb");
  });

  it("can be undone", () => {
    const doc = createBoxes({ history: createTestHistory(), pages: [{ id: "main", shapes: boxes("a", "b", "c") }] });
    doc.sendToBack(["c"]);
    expect(doc.historyState().undoLabel).toBe("Send to back");
    doc.undo();
    expect(idsOn(doc)).toEqual(["a", "b", "c"]);
  });
});

describe("the selection", () => {
  it("replaces, adds and toggles, in the order of selecting", () => {
    const doc = withShapes(...boxes("a", "b", "c"));
    const told = vi.fn();
    doc.on("selectionChange", told);
    doc.select(["c", "a"]);
    expect(doc.getSelection().ids).toEqual(["c", "a"]);
    doc.select(["c", "b"], "add");
    expect(doc.getSelection().ids).toEqual(["c", "a", "b"]);
    doc.select(["a", "b"], "toggle");
    doc.select(["b"], "toggle");
    expect(doc.getSelection().ids).toEqual(["c", "b"]);
    const same = doc.getSelection();
    doc.select(["c", "b"]);
    expect(doc.getSelection()).toBe(same);
    expect(told).toHaveBeenCalledTimes(4);
    doc.clearSelection();
    expect(doc.getSelection().ids).toEqual([]);
  });

  it("holds only what is there, shown and selectable", () => {
    const doc = withShapes(box("a"), box("hidden", { hidden: true }), box("back", { behavior: "backdrop" }), box("lock", { locked: true }), { ...box("stranger"), type: "other" as "box" });
    doc.select(["nobody", "hidden", "back", "stranger", "a"]);
    expect(doc.getSelection().ids).toEqual(["a"]);
    doc.selectAll();
    expect(doc.getSelection().ids).toEqual(["a", "lock"]);
    doc.transact("Hide", (tx) => tx.update("a", { hidden: true }));
    expect(doc.getSelection().ids).toEqual(["lock"]);
  });

  it("takes the whole group", () => {
    const doc = withShapes(box("a", { groupId: "g" }), box("b"), box("c", { groupId: "g" }));
    doc.select(["c"]);
    expect(doc.getSelection().ids).toEqual(["c", "a"]);
    doc.select(["a", "c", "b"], "toggle");
    expect(doc.getSelection().ids).toEqual(["b"]);
    doc.transact("Select", (tx) => tx.select(["a"]));
    expect(doc.getSelection().ids).toEqual(["a", "c"]);
  });

  it("comes back from an undo as it was, also when it was only a part of a group", () => {
    const doc = createBoxes({ pages: [{ id: "main", shapes: boxes("a", "b") }], history: createTestHistory() });
    doc.select(["a"]);
    doc.transact("Group", (tx) => boxes("a", "b").forEach(({ id }) => tx.update(id, { groupId: "g" })));
    doc.deleteSelection();
    expect(idsOn(doc)).toEqual(["b"]);
    doc.undo();
    expect(doc.getSelection().ids).toEqual(["a"]);
  });

  it("follows a shape to another page", () => {
    const doc = createBoxes({ pages: [{ id: "p1", shapes: boxes("a") }, { id: "p2" }] });
    doc.select(["a"]);
    doc.transact("Move", (tx) => {
      const shape = tx.get("a")!;
      tx.remove("a");
      tx.add("p2", shape);
    });
    expect(doc.getPageOf("a")).toBe("p2");
    expect(doc.getSelection()).toEqual({ ids: ["a"], byPage: new Map([["p2", ["a"]]]) });
  });

  it("selects all of the active page, or of another", () => {
    const doc = createBoxes({ pages: [{ id: "p1", shapes: boxes("a") }, { id: "p2", shapes: boxes("b") }] });
    doc.selectAll();
    expect(doc.getSelection().ids).toEqual(["a"]);
    doc.selectAll("p2");
    expect(doc.getSelection().ids).toEqual(["b"]);
  });

  it("is deleted but for what is locked or cannot be deleted, and ends an open gesture", () => {
    const doc = withShapes(box("a"), box("lock", { locked: true }), box("pin", { behavior: "pinned" }));
    const changes = recordChanges(doc);
    expect(doc.deleteSelection()).toBe(false);
    doc.select(["lock", "pin"]);
    const cancel = vi.fn();
    doc.beginGesture({ pageId: "main", cancel });
    expect(doc.deleteSelection()).toBe(false);
    expect(cancel).not.toHaveBeenCalled();
    doc.selectAll();
    expect(doc.deleteSelection()).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(idsOn(doc)).toEqual(["pin", "lock"]);
    expect(changes).toMatchObject([{ label: "Delete", origin: "user", selectionBefore: ["pin", "a", "lock"], selectionAfter: ["pin", "lock"] }]);
  });
});

describe("nudging", () => {
  it("moves what can be moved, under one key while the selection is the same", () => {
    const doc = withShapes(box("a"), box("lock", { locked: true }), box("anchor", { behavior: "anchored" }));
    const changes = recordChanges(doc);
    expect(doc.nudgeSelection(1, 0)).toBe(false);
    doc.select(["lock", "anchor"]);
    expect(doc.nudgeSelection(1, 0)).toBe(false);
    doc.selectAll();
    expect(doc.nudgeSelection(0, 0)).toBe(false);
    expect(doc.nudgeSelection(1, -2)).toBe(true);
    doc.nudgeSelection(1, 0);
    expect(doc.getPageSnapshot("main")).toEqual([box("anchor", { behavior: "anchored" }), box("a", { x: 2, y: -2 }), box("lock", { locked: true })]);
    doc.transact("Unlock", (tx) => tx.update("lock", { locked: false }));
    doc.nudgeSelection(1, 0);
    const keys = changes.filter((tx) => tx.label === "Nudge").map((tx) => tx.coalesceKey);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it("stops at the edge of a page that has one, for all that moves together", () => {
    const doc = createBoxes({ pages: [{ id: "main", size: { width: 100, height: 100 }, shapes: [box("a", { x: 5 }), box("b", { x: 80, y: 200 })] }] });
    doc.selectAll();
    expect(doc.nudgeSelection(20, 0)).toBe(true);
    expect([doc.getShape("a")!.x, doc.getShape("b")!.x]).toEqual([15, 90]);
    const before = doc.getSnapshot();
    expect(doc.nudgeSelection(1, 5)).toBe(true); // it is outside below: no further, only back
    expect(doc.getSnapshot()).toBe(before);
    doc.nudgeSelection(0, -30);
    expect(doc.getShape("b")!.y).toBe(200);
    doc.select(["b"]);
    doc.nudgeSelection(0, -30);
    expect(doc.getShape("b")!.y).toBe(170);
  });

  it("waits while a gesture is open", () => {
    const doc = withShapes(box("a"));
    doc.select(["a"]);
    doc.beginGesture({ pageId: "main", cancel() {} });
    expect(doc.nudgeSelection(1, 0)).toBe(false);
  });
});

describe("the snapshot", () => {
  it("is the same object until something changes, and a page's list until that page changes", () => {
    const doc = createBoxes({ pages: [{ id: "p1", shapes: boxes("a") }, { id: "p2", shapes: boxes("b") }] });
    const first = doc.getSnapshot();
    expect(doc.getSnapshot()).toBe(first);
    expect(first.pages.get("p1")).toBe(doc.getPageSnapshot("p1"));
    expect(doc.getPageSnapshot("nowhere")).toBe(doc.getPageSnapshot("nowhere"));
    doc.transact("Change", (tx) => tx.update("a", { x: 1 }));
    const second = doc.getSnapshot();
    expect(second.version).toBeGreaterThan(first.version);
    expect(second.pages.get("p2")).toBe(first.pages.get("p2"));
    expect(second.pages.get("p1")).not.toBe(first.pages.get("p1"));
    expect(second.selection).toBe(first.selection);
    expect(first.pages.get("p1")).toEqual([box("a")]);
    doc.select(["a"]);
    expect(doc.getSnapshot().pages).toBe(second.pages);
  });

  it("is told once for a change, after its events, and has the new state in all of them", () => {
    const doc = createBoxes({ pages: [{ id: "main", shapes: boxes("a", "b") }], history: createTestHistory() });
    doc.select(["a"]);
    const told: string[] = [];
    const tell = (name: string) => () => void told.push(`${name} ${idsOn(doc)} ${doc.getSnapshot().selection.ids} ${doc.getSnapshot().history.canUndo}`);
    for (const name of ["historyChange", "selectionChange", "change"] as const) doc.on(name, tell(name));
    doc.subscribe(tell("subscribe"));
    doc.deleteSelection();
    expect(told).toEqual(["change b  true", "selectionChange b  true", "historyChange b  true", "subscribe b  true"]);
  });

  it("changes with tool, styles, read only and render config, each only when it is new", () => {
    const doc = createBoxes();
    const listener = vi.fn();
    doc.subscribe(listener);
    const told: unknown[] = [];
    doc.on("toolChange", (event) => told.push(event));
    doc.on("styleChange", (event) => told.push(event));
    doc.on("textStyleChange", (event) => told.push(event.fontSize));
    const markupRenderer = (): void => {};
    for (let i = 0; i < 2; i++) {
      doc.setTool("pen");
      doc.setStyle({ fill: "red" });
      doc.setTextStyle({ fontSize: 20, fontFamily: undefined });
      doc.setReadOnly(true);
      doc.setRenderConfig({ markupRenderer });
    }
    expect(told).toEqual(["pen", { fill: "red" }, 20]);
    expect(listener).toHaveBeenCalledTimes(5);
    expect(doc.getSnapshot()).toMatchObject({ tool: "pen", style: { fill: "red" }, textStyle: { fontSize: 20, fontFamily: "sans-serif" }, readOnly: true });
    expect(doc.renderConfig.markupRenderer).toBe(markupRenderer);
    doc.setTextStyle({ color: "red" });
    doc.setTextStyle({ color: undefined });
    expect(doc.getSnapshot().textStyle.color).toBeUndefined();
  });
});

describe("listeners", () => {
  it("hear changes in the order they were made, also one a listener makes", () => {
    const doc = withShapes(box("a"));
    const heard: string[] = [];
    doc.on("change", (tx) => {
      if (tx.label !== "First") return;
      doc.transact("Second", (inner) => inner.update("a", { y: 1 }));
      expect(doc.getShape("a")).toEqual(box("a", { x: 1, y: 1 }));
    });
    doc.on("change", (tx) => heard.push(tx.label));
    doc.transact("First", (tx) => tx.update("a", { x: 1 }));
    expect(heard).toEqual(["First", "Second"]);
  });

  it("do not stop each other or the document when one throws", () => {
    const doc = withShapes(box("a"));
    const later = vi.spyOn(globalThis, "queueMicrotask").mockImplementation(() => {});
    const heard = vi.fn();
    const broken = new Error("broken");
    doc.on("change", () => {
      throw broken;
    });
    doc.on("change", heard);
    doc.subscribe(heard);
    expect(doc.transact("Change", (tx) => tx.update("a", { x: 1 }))).not.toBeNull();
    expect(heard).toHaveBeenCalledTimes(2);
    expect(() => later.mock.calls[0]![0]()).toThrow(broken);
    later.mockRestore();
  });

  it("end one by one: the same function twice, one removed by another, and all with the document", () => {
    const doc = withShapes(box("a"));
    const twice = vi.fn();
    const stop = doc.on("change", twice);
    doc.on("change", twice);
    const removed = vi.fn();
    doc.on("change", () => stopRemoved());
    const stopRemoved = doc.on("change", removed);
    doc.transact("Change", (tx) => tx.update("a", { x: 1 }));
    expect([twice.mock.calls.length, removed.mock.calls.length]).toEqual([2, 0]);
    stop();
    doc.transact("Change", (tx) => tx.update("a", { x: 2 }));
    expect(twice).toHaveBeenCalledTimes(3);
    const cancel = vi.fn();
    doc.beginGesture({ pageId: "main", cancel });
    doc.subscribe(twice);
    doc.subscribeEphemeral(twice);
    doc.destroy();
    expect(cancel).toHaveBeenCalledTimes(1);
    doc.transact("Change", (tx) => tx.update("a", { x: 3 }));
    doc.ephemeral.set({ actorId: "local", pageId: "main", kind: "draw" });
    expect(twice).toHaveBeenCalledTimes(3);
  });
});

describe("a gesture", () => {
  it("is one at a time, and ends or is cancelled once", () => {
    const doc = createBoxes();
    const [first, second] = [vi.fn(), vi.fn()];
    const endFirst = doc.beginGesture({ pageId: "main", cancel: first });
    expect(doc.hasGesture).toBe(true);
    const endSecond = doc.beginGesture({ pageId: "main", cancel: second });
    expect(first).toHaveBeenCalledTimes(1);
    endFirst();
    expect(doc.hasGesture).toBe(true);
    endSecond();
    expect(doc.hasGesture).toBe(false);
    expect(doc.cancelGesture()).toBe(false);
    doc.beginGesture({ pageId: "main", cancel: second });
    doc.setTool(null);
    expect(second).toHaveBeenCalledTimes(1);
    expect(doc.hasGesture).toBe(false);
  });

  it("gives back its last point on undo, and is cancelled when it has none", () => {
    const doc = createBoxes({ history: createTestHistory() });
    doc.transact("Add", (tx) => tx.add("main", box("a")));
    const cancel = vi.fn();
    const takeBack = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    doc.beginGesture({ pageId: "main", cancel, takeBack });
    expect([doc.canUndo(), doc.canRedo(), doc.redo()]).toEqual([true, false, false]);
    expect(doc.undo()).toBe(true);
    expect(doc.hasGesture).toBe(true);
    expect(doc.undo()).toBe(true);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(doc.getShape("a")).toBeDefined();
    doc.beginGesture({ pageId: "main", cancel });
    expect([doc.canUndo(), doc.undo()]).toEqual([false, false]);
    doc.cancelGesture();
    expect([doc.canUndo(), doc.undo()]).toEqual([true, true]);
    expect(doc.getShape("a")).toBeUndefined();
  });
});

describe("plugins", () => {
  it("a history records tracked changes, and its state is in the snapshot", () => {
    const history = createTestHistory();
    const doc = createBoxes({ history });
    const told = vi.fn();
    doc.on("historyChange", told);
    expect(doc.hasHistory).toBe(true);
    doc.transact("Suggest", (tx) => tx.add("main", box("s", { behavior: "staged" })));
    expect(history.recorded).toEqual([]);
    expect(told).not.toHaveBeenCalled();
    doc.transact("Add", (tx) => tx.add("main", box("a")));
    expect(doc.getSnapshot().history).toMatchObject({ canUndo: true, canRedo: false, undoLabel: "Add" });
    expect(told).toHaveBeenCalledTimes(1);
    const changes = recordChanges(doc);
    doc.undo();
    expect(changes.map(({ origin, label }) => [origin, label])).toEqual([["undo", "Undo"]]);
    expect(doc.getSnapshot().history).toMatchObject({ canUndo: false, canRedo: true });
    expect(told).toHaveBeenCalledTimes(2);
    doc.setReadOnly(true);
    expect([doc.canRedo(), doc.redo()]).toEqual([false, false]);
    doc.setReadOnly(false);
    doc.clearHistory();
    expect(doc.getSnapshot().history.canRedo).toBe(false);
  });

  it("every transaction says whether it is a step of undo, and only those are recorded", () => {
    const history = createTestHistory();
    const doc = createBoxes({ history });
    const changes = recordChanges(doc);
    let count = 0;
    const make = (options?: Parameters<BoxDocument["transact"]>[2]): void => void doc.transact("Add", (tx) => tx.add("main", box(`n${count++}`)), options);
    const cases: [Parameters<typeof make>[0], boolean][] = [
      [undefined, true],
      [{ origin: "user" }, true],
      [{ origin: "peer" }, true],
      [{ origin: "sync" }, false],
      [{ origin: "host-undo" }, false],
      [{ recordHistory: false }, false],
      [{ origin: "user", recordHistory: false }, false],
      [{ origin: "sync", recordHistory: true }, true],
    ];
    for (const [options] of cases) make(options);
    expect(changes.map(({ recordHistory }) => recordHistory)).toEqual(cases.map(([, isStep]) => isStep));
    expect(changes.map(({ origin }) => origin)).toEqual(cases.map(([options]) => options?.origin ?? "host"));
    expect(history.recorded).toEqual(changes.filter(({ recordHistory }) => recordHistory));

    changes.length = 0;
    doc.undo();
    doc.redo();
    doc.amendTransaction(history.recorded[0]!.id, (tx) => tx.update("n0", { x: 5 }));
    expect(changes.map(({ origin, recordHistory }) => [origin, recordHistory])).toEqual([["undo", false], ["redo", false], ["host", false]]);
    expect(history.recorded).toHaveLength(4);
  });

  it("the ids of transactions go up, also of those that are no step, and without a history", () => {
    for (const history of [createTestHistory(), false as const]) {
      const doc = createBoxes({ history });
      const changes = recordChanges(doc);
      doc.transact("Draw", (tx) => tx.add("main", box("a")), { origin: "user" });
      doc.transact("Load", (tx) => tx.add("main", box("b")), { origin: "sync" });
      doc.transact("Nothing", () => undefined, { origin: "sync" });
      doc.transact("Tidy", (tx) => tx.remove("b"), { recordHistory: false });
      doc.applyPatches(changes[0]!.patches, "undo", { origin: "host-undo" });
      expect(changes.map(({ id }) => id)).toEqual([1, 2, 3, 4]);
    }
  });

  it("an amendment is undone with the step it belongs to", () => {
    const history = createTestHistory();
    const doc = createBoxes({ history });
    const step = doc.transact("Mark", (tx) => tx.add("main", box("a")))!;
    doc.transact("Add", (tx) => tx.add("main", box("b")));
    const changes = recordChanges(doc);
    expect(doc.amendTransaction(step.id, (tx) => tx.update("a", { text: "read later" }))).toBe(true);
    expect(changes).toHaveLength(1);
    expect(history.recorded).toHaveLength(2);
    expect(doc.amendTransaction(999, () => expect.unreachable())).toBe(false);
    doc.undo();
    doc.undo();
    expect(idsOn(doc)).toEqual([]);
    doc.redo();
    expect(doc.getShape("a")!.text).toBe("read later");
    expect(() =>
      doc.amendTransaction(step.id, (tx) => {
        tx.remove("a");
        throw new Error("no");
      })
    ).toThrow("no");
    expect(doc.getShape("a")).toBeDefined();
  });

  it("find a whole document, and are detached with it", () => {
    const detach = vi.fn();
    const seen: unknown[] = [];
    const plugin: DocumentPlugin = {
      name: "own",
      attach(doc) {
        seen.push(doc.getPageSnapshot("main").length, doc.getSnapshot().version >= 0);
        return { detach };
      },
    };
    const doc = createBoxes({ pages: [{ id: "main", shapes: boxes("a") }], plugins: [plugin] });
    expect(seen).toEqual([1, true]);
    expect([doc.hasHistory, doc.effects]).toEqual([false, null]);
    doc.destroy();
    expect(detach).toHaveBeenCalledTimes(1);
  });

  it("effects are played by locate", () => {
    const effects = { ping: vi.fn() } as unknown as EffectsController;
    const plugin: DocumentPlugin = { name: "effects", attach: () => ({ effects }) };
    const doc = createBoxes({ pages: [{ id: "p1" }, { id: "p2", shapes: [box("a", { x: 3 })] }], plugins: [plugin] });
    const located = vi.fn();
    doc.on("locate", located);
    expect(doc.effects).toBe(effects);
    expect(doc.locate("nobody")).toBeNull();
    expect(doc.locate("a", { select: false })).toEqual({ pageId: "p2", bounds: { x: 3, y: 0, width: 10, height: 10 } });
    expect(doc.getSelection().ids).toEqual([]);
    expect(effects.ping).not.toHaveBeenCalled();
    doc.locate("a", { ping: true });
    doc.locate("a", { ping: { type: "pulse" } });
    expect(doc.getSelection().ids).toEqual(["a"]);
    expect(vi.mocked(effects.ping).mock.calls).toEqual([["a", "p2", undefined], ["a", "p2", { type: "pulse" }]]);
    expect(located.mock.calls).toEqual([1, 2, 3].map(() => [{ shapeId: "a", pageId: "p2" }]));
  });
});

describe("reprojectPage", () => {
  it("moves the shapes in silence, and changes nothing where nothing moved", () => {
    const doc = createBoxes({ pages: [{ id: "main", shapes: boxes("a", "b") }], history: createTestHistory() });
    const changes: DocumentTransaction[] = recordChanges(doc);
    const reprojected = vi.fn();
    doc.on("reproject", reprojected);
    const before = doc.getSnapshot();
    doc.reprojectPage("main", (shape) => shape);
    doc.reprojectPage("nowhere", (shape) => shape);
    expect(doc.getSnapshot()).toBe(before);
    doc.reprojectPage("main", (shape) => (shape.id === "a" ? { ...shape, x: 4 } : shape));
    expect(reprojected.mock.calls).toEqual([[{ pageId: "main" }]]);
    expect(doc.getShape("a")!.x).toBe(4);
    expect(doc.getPageSnapshot("main")).toEqual([box("a", { x: 4 }), box("b")]);
    expect(doc.getSnapshot().version).toBeGreaterThan(before.version);
    expect([changes, doc.canUndo()]).toEqual([[], false]);
  });
});
