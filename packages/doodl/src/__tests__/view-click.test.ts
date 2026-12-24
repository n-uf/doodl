// @vitest-environment jsdom
/** Shapes that can be clicked: `ShapeBehavior.clickable`, the document's `shapeClick`, and the pointer over them. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PageViewOptions, ShapeBehavior, ShapeClickEvent, ToolDef } from "../contracts";
import { BEHAVIORS, extendBehavior, resolveBehavior } from "../kernel/behavior";
import { boxOf, click, drag, hover, installBrowser, mount, plate, type PlateShape, plateTool, type Rig, send, type TestShape } from "../view/__tests__/harness";
import { selectTool } from "../view/select-tool";

beforeEach(() => installBrowser());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** On top of what the user draws, and out of the reach of the selection. */
const BADGE = extendBehavior("backdrop", { clickable: true, zOrder: 150 });
const OWN = extendBehavior("interactive", { clickable: true });
const NO_MODIFIERS = { shift: false, ctrl: false, alt: false };
const finger = { pointerType: "touch", pointerId: 5 };

const badge = (id: string, x: number, y: number, fields: Partial<PlateShape> = {}): PlateShape => plate(id, x, y, 50, 50, { behavior: BADGE, ...fields });

interface ClickRig extends Rig {
  readonly clicks: ShapeClickEvent<TestShape>[];
  readonly ids: () => readonly string[];
  readonly clicked: () => string[];
}
function setup(shapes: readonly TestShape[], options: PageViewOptions & { readonly tools?: readonly ToolDef[] } = {}): ClickRig {
  const { tools, ...view } = options;
  const rig = mount(shapes, { ...view, ...(tools && { doc: { tools } }) });
  const clicks: ShapeClickEvent<TestShape>[] = [];
  rig.doc.on("shapeClick", (event) => clicks.push(event));
  return { ...rig, clicks, ids: () => rig.doc.getSelection().ids, clicked: () => clicks.splice(0).map(({ id }) => id) };
}

describe("the behavior", () => {
  it("is off in every preset, and for one that does not say", () => {
    for (const behavior of Object.values(BEHAVIORS)) expect(behavior.clickable).toBe(false);
    const { clickable: _clickable, ...older } = BEHAVIORS.anchored;
    expect(resolveBehavior(older)).toEqual(BEHAVIORS.anchored);
    expect(resolveBehavior({ ...older, clickable: undefined } as ShapeBehavior).clickable).toBe(false);
    expect(resolveBehavior(BADGE)).toBe(BADGE);
  });
});

describe("a click with the select tool", () => {
  it("tells which shape, where, and with which keys", () => {
    const rig = setup([badge("a", 100, 100)], { scale: 2, offset: { x: 10, y: 20 } });
    click(rig.canvas, 260, 270, { shiftKey: true, altKey: true });
    expect(rig.clicks).toEqual([
      {
        id: "a",
        pageId: "p",
        shape: rig.doc.getShape("a"),
        point: { x: 125, y: 125 },
        bounds: { x: 100, y: 100, width: 50, height: 50 },
        modifiers: { shift: true, ctrl: false, alt: true },
      },
    ]);
  });

  it("on one that is not selectable leaves the selection as it is", () => {
    const rig = setup([plate("mine", 300, 300, 50, 50), badge("a", 100, 100)]);
    rig.doc.select(["mine"]);
    const onSelection = vi.fn();
    rig.doc.on("selectionChange", onSelection);
    click(rig.canvas, 125, 125);
    // (a hand that trembles, by 3 pixels at most)
    drag(rig.canvas, [125, 125], [128, 125]);
    expect(rig.clicked()).toEqual(["a", "a"]);
    expect(rig.ids()).toEqual(["mine"]);
    expect(onSelection).not.toHaveBeenCalled();
  });

  it("on one that is not selectable is none when it is dragged: that draws a box, and clears the selection only then", () => {
    const rig = setup([plate("mine", 300, 300, 50, 50), plate("other", 500, 500, 50, 50), badge("a", 100, 100)]);
    rig.doc.select(["other"]);
    send(rig.canvas, "pointerdown", 125, 125);
    send(rig.canvas, "pointermove", 127, 125);
    expect(rig.ids()).toEqual(["other"]);
    send(rig.canvas, "pointermove", 135, 135);
    expect(rig.ids()).toEqual([]);
    send(rig.canvas, "pointermove", 340, 340);
    send(rig.canvas, "pointerup", 340, 340);
    expect(rig.ids()).toEqual(["mine"]);
    // with Shift it adds
    drag(rig.canvas, [125, 125], [540, 540], { shiftKey: true });
    expect(rig.ids()).toEqual(["mine", "other"]);
    // back at its start it is a drag all the same
    send(rig.canvas, "pointerdown", 125, 125);
    send(rig.canvas, "pointermove", 160, 125);
    send(rig.canvas, "pointerup", 125, 125);
    expect(rig.clicked()).toEqual([]);
    expect(boxOf(rig.doc, "a").cx).toBe(125);
  });

  it("on one that is selectable too selects it and tells, with any key, and a drag moves it and tells nothing", () => {
    const rig = setup([plate("a", 100, 100, 50, 50, { behavior: OWN }), plate("b", 300, 100, 50, 50, { behavior: OWN })]);
    const selected: (readonly string[])[] = [];
    rig.doc.on("shapeClick", () => selected.push(rig.ids()));
    click(rig.canvas, 125, 125);
    click(rig.canvas, 325, 125, { shiftKey: true });
    // Shift again takes it out of the selection
    click(rig.canvas, 325, 125, { shiftKey: true });
    click(rig.canvas, 125, 125, { ctrlKey: true });
    expect(rig.clicks.map(({ id, modifiers }) => [id, modifiers])).toEqual([
      ["a", NO_MODIFIERS],
      ["b", { ...NO_MODIFIERS, shift: true }],
      ["b", { ...NO_MODIFIERS, shift: true }],
      ["a", { ...NO_MODIFIERS, ctrl: true }],
    ]);
    // what the click selects is selected by then
    expect(selected).toEqual([["a"], ["a", "b"], ["a"], ["a"]]);
    rig.clicked();
    drag(rig.canvas, [125, 125], [165, 125]);
    expect(rig.clicked()).toEqual([]);
    expect(boxOf(rig.doc, "a").cx).toBe(165);
    // one of several: a click leaves that one
    rig.doc.selectAll();
    selected.length = 0;
    click(rig.canvas, 325, 125);
    expect(selected).toEqual([["b"]]);
  });

  it("still opens the text of a shape by a double click", () => {
    const onEditText = vi.fn();
    const rig = setup([plate("a", 100, 100, 50, 50, { behavior: OWN })], { onEditText });
    click(rig.canvas, 125, 125, {}, 2);
    expect(rig.clicked()).toEqual(["a", "a"]);
    expect(onEditText.mock.calls).toEqual([[{ shapeId: "a" }]]);
  });

  it("is of the topmost shape, whichever of the two it can do", () => {
    const rig = setup([plate("under", 100, 100, 50, 50), badge("a", 100, 100), badge("low", 300, 100, { behavior: { ...BADGE, zOrder: 10 } }), plate("over", 300, 100, 50, 50)]);
    click(rig.canvas, 125, 125);
    expect([rig.clicked(), rig.ids()]).toEqual([["a"], []]);
    click(rig.canvas, 325, 125);
    expect([rig.clicked(), rig.ids()]).toEqual([[], ["over"]]);
    // one that is selected is not dragged through the one on top of it
    rig.doc.select(["under"]);
    drag(rig.canvas, [125, 125], [165, 165]);
    expect(boxOf(rig.doc, "under").cx).toBe(125);
  });

  it("passes over one that is hidden, and takes one that is locked or not editable", () => {
    const anchored = extendBehavior("anchored", { clickable: true });
    const rig = setup([
      plate("under", 100, 100, 50, 50),
      badge("hidden", 100, 100, { hidden: true }),
      plate("locked", 300, 100, 50, 50, { behavior: OWN, locked: true }),
      plate("anchored", 500, 100, 50, 50, { behavior: anchored }),
      badge("locked-badge", 700, 100, { locked: true }),
    ]);
    const before = rig.doc.getPageSnapshot("p");
    for (const x of [125, 325, 525, 725]) click(rig.canvas, x, 125);
    expect(rig.clicked()).toEqual(["locked", "anchored", "locked-badge"]);
    for (const x of [325, 525]) drag(rig.canvas, [x, 125], [x + 20, 145]);
    expect(rig.clicked()).toEqual([]);
    expect(rig.doc.getPageSnapshot("p")).toBe(before);
  });

  it("is none when the browser takes the pointer away, or the shape is gone by the release", () => {
    const rig = setup([badge("a", 100, 100)]);
    send(rig.canvas, "pointerdown", 125, 125);
    send(rig.canvas, "pointercancel", 125, 125);
    send(rig.canvas, "pointerdown", 125, 125);
    rig.doc.transact("Remove", (tx) => tx.remove("a"));
    send(rig.canvas, "pointerup", 125, 125);
    expect(rig.clicked()).toEqual([]);
    expect(rig.doc.hasGesture).toBe(false);
  });

  it("is no business of a tool that draws: that draws over the shape", () => {
    const adjusting: ToolDef = { ...plateTool, adjustsSelection: true };
    const rig = setup([badge("a", 100, 100)], { tools: [selectTool(), adjusting] });
    rig.doc.setTool("plate");
    const own = rig.canvas.style.cursor;
    hover(rig.canvas, 125, 125);
    expect(rig.canvas.style.cursor).toBe(own);
    drag(rig.canvas, [110, 110], [140, 140]);
    expect(rig.clicked()).toEqual([]);
    expect(rig.doc.getShape("drawn")).toBeDefined();
  });
});

describe("a finger", () => {
  it("clicks by a tap, and scrolls the page from there", () => {
    const rig = setup([badge("a", 100, 100)]);
    click(rig.canvas, 125, 125, finger);
    expect(rig.clicked()).toEqual(["a"]);
    // (the page is not kept from scrolling)
    send(rig.canvas, "pointerdown", 125, 125, finger);
    const move = new Event("touchmove", { cancelable: true });
    rig.canvas.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(false);
    send(rig.canvas, "pointercancel", 125, 160, finger);
    expect(rig.clicked()).toEqual([]);
    expect(rig.doc.hasGesture).toBe(false);
  });

  // A tap may drift by 10 pixels, where a mouse has 3 before it drags.
  describe.each([
    ["a finger", finger],
    ["a pen", { pointerType: "pen", pointerId: 9 }],
  ])("whose tap drifts: %s", (_, how) => {
    /** Down at a place, and up `by` pixels to the right of it. */
    const tap = (rig: Rig, x: number, y: number, by = 6): void => {
      send(rig.canvas, "pointerdown", x, y, how);
      send(rig.canvas, "pointermove", x + by, y, how);
      send(rig.canvas, "pointerup", x + by, y, how);
    };

    it("clicks one that is not selectable, and neither clears the selection nor draws a box", () => {
      const rig = setup([plate("mine", 300, 300, 50, 50), badge("a", 100, 100)]);
      rig.doc.select(["mine"]);
      const onSelection = vi.fn();
      rig.doc.on("selectionChange", onSelection);
      tap(rig, 125, 125);
      tap(rig, 125, 125, 10);
      expect(rig.clicks.map(({ id, point }) => [id, point])).toEqual(Array(2).fill(["a", { x: 125, y: 125 }]));
      expect(onSelection).not.toHaveBeenCalled();
      expect(rig.ids()).toEqual(["mine"]);
      // farther it is no tap
      rig.clicked();
      tap(rig, 125, 125, 11);
      expect(rig.clicked()).toEqual([]);
      expect(rig.ids()).toEqual(["mine"]);
    });

    it("clicks in a read-only view, and one that is locked", () => {
      const shapes = [badge("a", 100, 100), plate("locked", 300, 100, 50, 50, { behavior: OWN, locked: true })];
      for (const readOnly of [true, false]) {
        const rig = setup(shapes, { readOnly });
        tap(rig, 125, 125);
        tap(rig, 325, 125);
        expect([readOnly, rig.clicked(), rig.ids()]).toEqual([readOnly, ["a", "locked"], ["locked"]]);
      }
    });

    it("selects and clicks one that can be moved, and leaves it where it is", () => {
      const rig = setup([plate("a", 100, 100, 50, 50, { behavior: OWN })], { scale: 2 });
      const before = rig.doc.getPageSnapshot("p");
      tap(rig, 250, 250);
      expect([rig.clicked(), rig.ids()]).toEqual([["a"], ["a"]]);
      expect(rig.doc.getPageSnapshot("p")).toBe(before);
    });
  });

  it("is let go for the tool where it was pressed, with the points of the press", () => {
    const up = vi.fn(() => "done" as const);
    const tool: ToolDef = { id: "own", label: "Own", ownsTouch: () => false, begin: () => ({ up, cancel() {} }) };
    const rig = setup([], { tools: [tool] });
    rig.doc.setTool("own");
    send(rig.canvas, "pointerdown", 20, 20, finger);
    send(rig.canvas, "pointerup", 26, 20, { ...finger, shiftKey: true });
    const point = { x: 20, y: 20 };
    expect(up).toHaveBeenCalledOnce();
    expect(up).toHaveBeenCalledWith(expect.objectContaining({ point, coalesced: [expect.objectContaining({ point })], modifiers: { ...NO_MODIFIERS, shift: true } }));
  });
});

describe("the pointer over a shape that can be clicked", () => {
  it("is a hand where a press moves nothing, and as ever where it does", () => {
    const rig = setup([
      badge("a", 100, 100),
      plate("mine", 300, 100, 50, 50, { behavior: OWN }),
      plate("locked", 500, 100, 50, 50, { behavior: OWN, locked: true }),
      plate("anchored", 700, 100, 50, 50, { behavior: extendBehavior("anchored", { clickable: true }) }),
      plate("plain", 900, 100, 50, 50, { behavior: "anchored" }),
    ]);
    const own = rig.canvas.style.cursor;
    const over = (x: number): string => (hover(rig.canvas, x, 125), rig.canvas.style.cursor);
    expect([125, 325, 525, 725, 925, 225].map(over)).toEqual(["pointer", own, "pointer", "pointer", own, own]);
    rig.doc.select(["mine"]);
    expect(over(325)).toBe("move");
  });
});

describe("a read-only view", () => {
  const shapes = [plate("mine", 300, 100, 50, 50), badge("a", 100, 100), plate("own", 500, 100, 50, 50, { behavior: OWN })];

  it.each([
    ["the select tool", [selectTool(), plateTool], "select"],
    ["another tool", [selectTool(), plateTool], "plate"],
    ["no select tool", [plateTool], "plate"],
    ["no tool", [], null],
  ] as const)("tells of clicks with %s, of a mouse and of a finger", (_, tools, tool) => {
    const rig = setup(shapes, { tools, readOnly: true });
    rig.doc.setTool(tool);
    for (const how of [{}, finger]) {
      click(rig.canvas, 125, 125, how);
      click(rig.canvas, 525, 125, how);
      click(rig.canvas, 325, 125, how);
      click(rig.canvas, 700, 700, how);
      expect(rig.clicked()).toEqual(["a", "own"]);
    }
    hover(rig.canvas, 125, 125);
    expect(rig.canvas.style.cursor).toBe("pointer");
    // never "move" or a handle's
    rig.doc.select(["own"]);
    hover(rig.canvas, 525, 125);
    expect(rig.canvas.style.cursor).toBe("pointer");
    hover(rig.canvas, 500, 100);
    expect(rig.canvas.style.cursor).toBe("pointer");
    for (const [x, y] of [[325, 125], [700, 700]] as const) {
      hover(rig.canvas, x, y);
      expect(rig.canvas.style.cursor).toBe("");
    }
  });

  it("is so also where the document is read-only", () => {
    const rig = setup(shapes);
    rig.doc.setReadOnly(true);
    hover(rig.canvas, 125, 125);
    expect(rig.canvas.style.cursor).toBe("pointer");
    click(rig.canvas, 125, 125);
    expect(rig.clicked()).toEqual(["a"]);
    rig.doc.setReadOnly(false);
    click(rig.canvas, 125, 125);
    expect(rig.clicked()).toEqual(["a"]);
  });

  it("selects by the same click what can be selected, and draws no box from a shape", () => {
    const rig = setup(shapes, { readOnly: true });
    click(rig.canvas, 525, 125);
    expect([rig.clicked(), rig.ids()]).toEqual([["own"], ["own"]]);
    click(rig.canvas, 125, 125);
    expect([rig.clicked(), rig.ids()]).toEqual([["a"], ["own"]]);
    drag(rig.canvas, [125, 125], [340, 145]);
    expect([rig.clicked(), rig.ids()]).toEqual([[], ["own"]]);
    drag(rig.canvas, [525, 125], [560, 160]);
    expect(rig.clicked()).toEqual([]);
    expect(boxOf(rig.doc, "own").cx).toBe(525);
    // over nothing it does, as ever
    drag(rig.canvas, [290, 90], [360, 160]);
    expect(rig.ids()).toEqual(["mine"]);
  });

  /** One that can be clicked, under one that can be selected only, under two that are not there for a press. */
  const stack = [
    badge("low", 100, 100, { behavior: { ...BADGE, zOrder: 10 } }),
    plate("mine", 100, 100, 50, 50),
    badge("hidden", 100, 100, { hidden: true }),
    plate("hidden-too", 100, 100, 50, 50, { hidden: true }),
  ];

  it("is of the topmost shape, whichever of the two it can do, and passes over one that is hidden", () => {
    const rig = setup(stack, { readOnly: true });
    for (const tool of ["select", "plate"]) {
      rig.doc.setTool(tool);
      for (const how of [{}, finger]) {
        rig.doc.clearSelection();
        click(rig.canvas, 125, 125, how);
        expect([rig.clicked(), rig.ids()]).toEqual([[], ["mine"]]);
      }
      hover(rig.canvas, 125, 125);
      expect(rig.canvas.style.cursor).toBe("");
    }
    // what can be clicked is on top: it is clicked, and nothing under it is selected
    const over = setup([plate("mine", 100, 100, 50, 50), badge("a", 100, 100)], { readOnly: true });
    hover(over.canvas, 125, 125);
    expect(over.canvas.style.cursor).toBe("pointer");
    click(over.canvas, 125, 125);
    expect([over.clicked(), over.ids()]).toEqual([["a"], []]);
  });

  it("is of the topmost that can be clicked where nothing can be selected: there is no select tool", () => {
    for (const tools of [[], [plateTool]]) {
      const rig = setup(stack, { readOnly: true, tools });
      hover(rig.canvas, 125, 125);
      expect(rig.canvas.style.cursor).toBe("pointer");
      click(rig.canvas, 125, 125);
      expect([rig.clicked(), rig.ids()]).toEqual([["low"], []]);
    }
  });

  it("is none when the pointer is dragged away, is taken away, or `touch` is off for a finger", () => {
    const rig = setup([badge("a", 100, 100)], { readOnly: true, tools: [] });
    drag(rig.canvas, [110, 125], [140, 125]);
    send(rig.canvas, "pointerdown", 125, 125);
    send(rig.canvas, "pointermove", 140, 125);
    send(rig.canvas, "pointerup", 125, 125);
    send(rig.canvas, "pointerdown", 125, 125);
    send(rig.canvas, "pointercancel", 125, 125);
    rig.view.setOptions({ touch: false });
    click(rig.canvas, 125, 125, finger);
    expect(rig.clicked()).toEqual([]);
  });
});

describe("a tool of the host's", () => {
  it("can tell of a click itself, and the document has no call for it", () => {
    const tool: ToolDef = {
      id: "own",
      label: "Own",
      begin(ctx, { point, modifiers }) {
        ctx.emitShapeClick(ctx.doc.getShape("a")!, point, modifiers);
        return null;
      },
    };
    const rig = setup([plate("a", 100, 100, 50, 50)], { tools: [tool] });
    click(rig.canvas, 7, 8);
    expect(rig.clicks).toMatchObject([{ id: "a", pageId: "p", point: { x: 7, y: 8 }, bounds: { x: 100, width: 50 } }]);
    expect(Object.keys(rig.doc).filter((name) => /click/i.test(name))).toEqual([]);
  });
});
