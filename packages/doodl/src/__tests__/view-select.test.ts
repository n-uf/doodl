// @vitest-environment jsdom
/** The select tool in a view. Property 4 of the council's list: a group with a turned shape in it keeps its proportions. */
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BaseShape, OrientedBox, SnapResult } from "../contracts";
import { getBoxBounds, unionBounds } from "../kernel/geometry";
import { createTestHistory } from "../kernel/__tests__/harness";
import { boxOf, callsOn, click, drag, hover, installBrowser, mount, plate, type PlateShape, plateTool, type Rig, runFrame, send, wire } from "../view/__tests__/harness";
import { listHandles } from "../view/handles";
import { selectTool } from "../view/select-tool";

beforeEach(() => installBrowser());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const ids = ({ doc }: Rig): readonly string[] => doc.getSelection().ids;
const near = (box: OrientedBox, expected: Partial<OrientedBox>): void => {
  for (const [key, value] of Object.entries(expected)) expect(box[key as keyof OrientedBox], key).toBeCloseTo(value, 6);
};

describe("selecting", () => {
  it("takes the shape under a press, and nothing on the bare page", () => {
    const rig = mount([plate("a", 100, 100, 50, 50), plate("b", 300, 100, 50, 50)]);
    click(rig.canvas, 125, 125);
    expect(ids(rig)).toEqual(["a"]);
    click(rig.canvas, 325, 125, { shiftKey: true });
    expect(ids(rig)).toEqual(["a", "b"]);
    click(rig.canvas, 125, 125, { shiftKey: true });
    expect(ids(rig)).toEqual(["b"]);
    click(rig.canvas, 600, 600);
    expect(ids(rig)).toEqual([]);
  });

  it("leaves one of several by a click on it", () => {
    const rig = mount([plate("a", 100, 100, 50, 50), plate("b", 300, 100, 50, 50)]);
    rig.doc.selectAll();
    click(rig.canvas, 125, 125);
    expect(ids(rig)).toEqual(["a"]);
  });

  it("takes a group as one, and moves it as one", () => {
    const rig = mount([plate("a", 100, 100, 50, 50, { groupId: "g" }), plate("b", 300, 100, 50, 50, { groupId: "g" })]);
    drag(rig.canvas, [125, 125], [135, 145]);
    expect(ids(rig)).toEqual(["a", "b"]);
    near(boxOf(rig.doc, "b"), { cx: 335, cy: 145 });
  });

  it("selects what a drawn box touches, not only what its bounds touch", () => {
    // turned by an eighth, the corners of b's bounds are empty
    const rig = mount([plate("a", 100, 100, 50, 50), plate("b", 300, 300, 100, 100, { rotation: Math.PI / 4 }), plate("locked", 100, 200, 20, 20, { locked: true })]);
    drag(rig.canvas, [90, 90], [290, 290]);
    expect(ids(rig)).toEqual(["a"]);
    drag(rig.canvas, [500, 500], [345, 345], { shiftKey: true });
    expect(ids(rig)).toEqual(["a", "b"]);
  });

  it("changes no shape that is locked or not editable", () => {
    const rig = mount([plate("a", 100, 100, 50, 50, { locked: true }), plate("b", 300, 100, 50, 50, { behavior: "anchored" })]);
    const before = rig.doc.getPageSnapshot("p");
    drag(rig.canvas, [125, 125], [200, 200]);
    expect(ids(rig)).toEqual(["a"]);
    drag(rig.canvas, [325, 125], [400, 200]);
    expect(ids(rig)).toEqual(["b"]);
    // the corner has no handle
    drag(rig.canvas, [350, 150], [400, 200]);
    expect(rig.doc.getPageSnapshot("p")).toBe(before);
  });
});

describe("moving", () => {
  it("shows the shapes where they go, and changes the document at the release, once", () => {
    const rig = mount([plate("a", 100, 100, 50, 50)]);
    const before = rig.doc.getPageSnapshot("p");
    const changes = vi.fn();
    rig.doc.on("change", changes);
    send(rig.canvas, "pointerdown", 125, 125);
    send(rig.canvas, "pointermove", 145, 135);
    expect(rig.doc.getPageSnapshot("p")).toBe(before);
    const preview = rig.doc.ephemeral.get("local", "p")!;
    expect(preview).toMatchObject({ kind: "transform", hidesIds: ["a"] });
    near((preview.shapes![0] as PlateShape).box, { cx: 145, cy: 135 });
    send(rig.canvas, "pointerup", 145, 135);
    expect(rig.doc.ephemeral.get("local", "p")).toBeUndefined();
    near(boxOf(rig.doc, "a"), { cx: 145, cy: 135 });
    expect(changes).toHaveBeenCalledOnce();
    expect(changes.mock.calls[0]![0]).toMatchObject({ label: "Move", origin: "user" });
  });

  it("takes a hand that trembles for a click", () => {
    const rig = mount([plate("a", 100, 100, 50, 50)]);
    drag(rig.canvas, [125, 125], [127, 126]);
    near(boxOf(rig.doc, "a"), { cx: 125, cy: 125 });
  });

  it("stays on the page, or is refused, by the view's policy", () => {
    const pages = [{ id: "p", size: { width: 400, height: 400 }, shapes: [plate("a", 100, 100, 50, 50)] }];
    const kept = mount([], { doc: { pages } });
    drag(kept.canvas, [125, 125], [900, 200]);
    near(boxOf(kept.doc, "a"), { cx: 375, cy: 200 });
    const refused = mount([], { doc: { pages }, boundsPolicy: "reject" });
    drag(refused.canvas, [125, 125], [900, 200]);
    near(boxOf(refused.doc, "a"), { cx: 125, cy: 125 });
    const free = mount([], { doc: { pages }, boundsPolicy: "allow" });
    drag(free.canvas, [125, 125], [900, 200]);
    near(boxOf(free.doc, "a"), { cx: 900, cy: 200 });
  });

  it("goes on when the page moves under it", () => {
    const rig = mount([plate("a", 100, 100, 50, 50)]);
    send(rig.canvas, "pointerdown", 125, 125);
    send(rig.canvas, "pointermove", 145, 125);
    rig.doc.reprojectPage("p", (shape) => (shape.type === "plate" ? { ...shape, box: { ...shape.box, cy: shape.box.cy - 60 } } : shape));
    expect(rig.doc.hasGesture).toBe(true);
    send(rig.canvas, "pointermove", 165, 125);
    send(rig.canvas, "pointerup", 165, 125);
    near(boxOf(rig.doc, "a"), { cx: 165, cy: 125 });
  });

  it("ends quietly when somebody else removes the shape", () => {
    const rig = mount([plate("a", 100, 100, 50, 50)]);
    send(rig.canvas, "pointerdown", 125, 125);
    send(rig.canvas, "pointermove", 145, 125);
    rig.doc.transact("Gone", (tx) => tx.remove("a"));
    send(rig.canvas, "pointermove", 165, 125);
    expect(rig.doc.ephemeral.get("local", "p")).toBeUndefined();
    send(rig.canvas, "pointerup", 165, 125);
    expect(rig.doc.getPageSnapshot("p")).toEqual([]);
  });
});

describe("resizing and turning one shape", () => {
  it("resizes by a corner, and the opposite one stays", () => {
    const rig = mount([plate("a", 100, 100, 50, 50)]);
    rig.doc.select(["a"]);
    // (held 2 px beside the corner, it does not jump)
    drag(rig.canvas, [152, 152], [202, 172]);
    near(boxOf(rig.doc, "a"), { cx: 150, cy: 135, width: 100, height: 70 });
  });

  it("resizes a turned box along its own sides", () => {
    const rig = mount([plate("a", 100, 100, 100, 60, { rotation: Math.PI / 2 })]);
    rig.doc.select(["a"]);
    // its right side is at the bottom now
    drag(rig.canvas, [150, 180], [170, 220]);
    near(boxOf(rig.doc, "a"), { cx: 150, cy: 150, width: 140, height: 60, rotation: Math.PI / 2 });
  });

  it("keeps the opposite handle of any box where it is", async () => {
    const anyNumber = fc.double({ min: 20, max: 400, noNaN: true });
    const angle = fc.double({ min: -3, max: 3, noNaN: true });
    await fc.assert(
      fc.property(anyNumber, anyNumber, angle, fc.nat(7), anyNumber, anyNumber, fc.boolean(), (width, height, rotation, at, x, y, shiftKey) => {
        const rig = mount([plate("a", 300, 300, width, height, { rotation })]);
        rig.doc.select(["a"]);
        const before = listHandles(boxOf(rig.doc, "a"), { rotatable: false });
        // (a small box has not all of its handles)
        fc.pre(before.length === 8);
        const from = before[at]!.point;
        drag(rig.canvas, [from.x, from.y], [x, y], { shiftKey });
        const after = boxOf(rig.doc, "a");
        expect(after.width).toBeGreaterThan(0);
        expect(after.height).toBeGreaterThan(0);
        expect(after.rotation).toBe(rotation);
        const fixed = before[(at + 4) % 8]!.point;
        const distances = [...getAnchors(after)].map((point) => Math.hypot(point.x - fixed.x, point.y - fixed.y));
        expect(Math.min(...distances)).toBeLessThan(1e-6);
        rig.view.destroy();
      }),
      { numRuns: 100 }
    );
  });

  it("goes inside out, resizes about the middle with Alt, and keeps the proportions with Shift", () => {
    const rig = mount([plate("a", 100, 100, 50, 50)]);
    rig.doc.select(["a"]);
    const transform = vi.spyOn(rig.doc.schema, "transform");
    drag(rig.canvas, [150, 125], [60, 125]);
    near(boxOf(rig.doc, "a"), { cx: 80, width: 40, height: 50 });
    expect(transform.mock.lastCall![1]).toMatchObject({ kind: "resizeOBB", flipX: true, flipY: false });
    drag(rig.canvas, [100, 125], [120, 125], { altKey: true });
    near(boxOf(rig.doc, "a"), { cx: 80, width: 80, height: 50 });
    drag(rig.canvas, [120, 150], [200, 200], { shiftKey: true });
    const { width, height } = boxOf(rig.doc, "a");
    expect(width / height).toBeCloseTo(80 / 50, 6);
  });

  it("stops at the edge of the page and still slides along it", () => {
    const pages = [{ id: "p", size: { width: 400, height: 400 }, shapes: [plate("a", 100, 100, 50, 50)] }];
    const rig = mount([], { doc: { pages } });
    rig.doc.select(["a"]);
    drag(rig.canvas, [150, 150], [900, 250]);
    const { cx, cy, width, height } = boxOf(rig.doc, "a");
    expect(cx + width / 2).toBeCloseTo(400, 1);
    expect(cx + width / 2).toBeLessThanOrEqual(400 + 1e-6);
    near({ cx, cy, width, height, rotation: 0 }, { cy: 175, height: 150 });
  });

  it("turns about the middle, with Shift in steps of 15°", () => {
    const rig = mount([plate("a", 100, 100, 50, 50)]);
    rig.doc.select(["a"]);
    drag(rig.canvas, [125, 76], [174, 125]);
    near(boxOf(rig.doc, "a"), { cx: 125, cy: 125, width: 50, height: 50, rotation: Math.PI / 2 });
    // from a quarter turn, 20 degrees on: the nearest step is 15
    const angle = Math.PI / 9;
    drag(rig.canvas, [174, 125], [125 + 49 * Math.cos(angle), 125 + 49 * Math.sin(angle)], { shiftKey: true });
    near(boxOf(rig.doc, "a"), { rotation: Math.PI / 2 + Math.PI / 12 });
  });

  it("has the rotate handle below a shape at the top of the page", () => {
    const rig = mount([plate("a", 100, 0, 50, 50)]);
    rig.doc.select(["a"]);
    drag(rig.canvas, [125, 74], [76, 25]);
    near(boxOf(rig.doc, "a"), { rotation: Math.PI / 2 });
  });
});

/** The eight places of the handles, also those a small box does not show. */
function* getAnchors(box: OrientedBox): Generator<{ x: number; y: number }> {
  for (const { point } of listHandles({ ...box }, { rotatable: false, scale: 1e6 })) yield point;
}

describe("a group with a turned shape", () => {
  const anyPlace = fc.double({ min: 0, max: 600, noNaN: true });
  const anyLength = fc.double({ min: 1, max: 200, noNaN: true });
  const anyAngle = fc.double({ min: -Math.PI, max: Math.PI, minExcluded: true, noNaN: true });
  const anyPlate = fc.record({ x: anyPlace, y: anyPlace, width: anyLength, height: anyLength, rotation: fc.oneof(fc.constant(0), anyAngle) });
  const frameOf = (rig: Rig) => unionBounds(ids(rig).map((id) => getBoxBounds(boxOf(rig.doc, id))))!;

  it("keeps its proportions, whatever handle is dragged where (property 4)", async () => {
    let made = 0;
    await fc.assert(
      fc.property(
        fc.array(anyPlate, { minLength: 1, maxLength: 4 }),
        anyPlate.filter(({ rotation }) => rotation !== 0),
        fc.nat(3),
        fc.record({ x: fc.double({ min: -2000, max: 2000, noNaN: true }), y: fc.double({ min: -2000, max: 2000, noNaN: true }) }),
        fc.record({ shiftKey: fc.boolean(), altKey: fc.boolean() }),
        fc.constantFrom(0.5, 1, 2.5),
        fc.boolean(),
        (some, turned, corner, to, keys, scale, isBound) => {
          const shapes = [...some, turned].map(({ x, y, width, height, rotation }, i) => plate(`s${i}`, x, y, width, height, { rotation }));
          const rig = mount([], {
            scale,
            offset: { x: 30, y: -20 },
            doc: { pages: [{ id: "p", shapes, ...(isBound && { size: { width: 1000, height: 1000 } }) }] },
          });
          rig.doc.selectAll();
          const before = shapes.map(({ box }) => box);
          const frame = frameOf(rig);
          const box = { cx: frame.x + frame.width / 2, cy: frame.y + frame.height / 2, width: frame.width, height: frame.height, rotation: 0 };
          const handles = listHandles(box, { cornersOnly: true, rotatable: false });
          const from = rig.view.toClient(handles[corner]!.point);
          const target = rig.view.toClient(to);
          // (a plate of the test throws when it would be slanted, or be no box any more)
          drag(rig.canvas, [from.x, from.y], [target.x, target.y], keys);

          const after = shapes.map(({ id }) => boxOf(rig.doc, id));
          const factor = after[0]!.width / before[0]!.width;
          expect(factor).toBeGreaterThan(0);
          expect(Number.isFinite(factor)).toBe(true);
          if (Math.abs(factor - 1) > 1e-6) made++;
          const isClose = (a: number, b: number): void => expect(Math.abs(a - b)).toBeLessThan(1e-6 * Math.max(1, Math.abs(b)));
          after.forEach((now, i) => {
            const was = before[i]!;
            expect(now.rotation).toBe(was.rotation);
            isClose(now.width, was.width * factor);
            isClose(now.height, was.height * factor);
            isClose(now.cx - after[0]!.cx, (was.cx - before[0]!.cx) * factor);
            isClose(now.cy - after[0]!.cy, (was.cy - before[0]!.cy) * factor);
          });
          // the opposite corner stays, or the middle
          const held = keys.altKey ? { x: box.cx, y: box.cy } : handles[(corner + 2) % 4]!.point;
          const framed = frameOf(rig);
          isClose(framed.x, held.x + (frame.x - held.x) * factor);
          isClose(framed.y, held.y + (frame.y - held.y) * factor);
          expect(rig.doc.ephemeral.get("local", "p")).toBeUndefined();
          rig.view.destroy();
        }
      ),
      { numRuns: 200 }
    );
    // (it was no proof if nothing had changed its size)
    expect(made).toBeGreaterThan(50);
  });

  it("has no handles at its sides", () => {
    const rig = mount([plate("a", 100, 100, 100, 100), plate("b", 300, 300, 100, 100, { rotation: 0.5 })]);
    rig.doc.selectAll();
    const { x, y, height } = frameOf(rig);
    const before = rig.doc.getPageSnapshot("p");
    drag(rig.canvas, [x, y + height / 2], [x - 50, y + height / 2]);
    expect(rig.doc.getPageSnapshot("p")).toBe(before);
  });

  it("is stretched freely when nothing in it is turned, and never inside out", () => {
    const rig = mount([plate("a", 100, 100, 100, 100), plate("b", 300, 300, 100, 100)]);
    rig.doc.selectAll();
    drag(rig.canvas, [400, 250], [700, 250]);
    near(boxOf(rig.doc, "a"), { cx: 200, width: 200, height: 100 });
    drag(rig.canvas, [700, 250], [-500, 250]);
    expect(boxOf(rig.doc, "a").width).toBeGreaterThan(0);
  });

  it("turns about its middle", () => {
    const rig = mount([plate("a", 100, 100, 100, 100), plate("b", 300, 100, 100, 100)]);
    rig.doc.selectAll();
    drag(rig.canvas, [250, 76], [324, 150]);
    near(boxOf(rig.doc, "a"), { cx: 250, cy: 50, rotation: Math.PI / 2 });
    near(boxOf(rig.doc, "b"), { cx: 250, cy: 250, rotation: Math.PI / 2 });
  });
});

describe("snap", () => {
  const snapTo = (snap: (box: OrientedBox) => SnapResult) => ({ doc: { tools: [selectTool({ snap })] } });

  it("moves a dragged box before it is shown and before it is kept", () => {
    const snap = vi.fn((box: OrientedBox) => ({ dx: Math.round(box.cx / 50) * 50 - box.cx, dy: 0 }));
    const rig = mount([plate("a", 100, 100, 50, 50)], snapTo(snap));
    send(rig.canvas, "pointerdown", 125, 125);
    send(rig.canvas, "pointermove", 193, 130);
    expect(snap.mock.lastCall![0]).toMatchObject({ cx: 193, cy: 130, width: 50 });
    near((rig.doc.ephemeral.get("local", "p")!.shapes![0] as PlateShape).box, { cx: 200, cy: 130 });
    send(rig.canvas, "pointerup", 193, 130);
    near(boxOf(rig.doc, "a"), { cx: 200, cy: 130 });
  });

  it("moves the handle that resizes", () => {
    const rig = mount([plate("a", 100, 100, 50, 50)], snapTo((box) => ({ dx: 200 - (box.cx + box.width / 2), dy: NaN })));
    rig.doc.select(["a"]);
    drag(rig.canvas, [150, 125], [193, 125]);
    near(boxOf(rig.doc, "a"), { cx: 150, cy: 125, width: 100, height: 50 });
  });

  it("does not take a shape over the edge", () => {
    const rig = mount([], { doc: { tools: [selectTool({ snap: () => ({ dx: 500, dy: 0 }) })], pages: [{ id: "p", size: { width: 400, height: 400 }, shapes: [plate("a", 100, 100, 50, 50)] }] } });
    drag(rig.canvas, [125, 125], [150, 125]);
    near(boxOf(rig.doc, "a"), { cx: 375 });
  });
});

describe("a shape's own handles", () => {
  const line = () => wire("w", [100, 100], [200, 100], [200, 200], [300, 200]);
  const pointsOf = ({ doc }: Rig) => (doc.getShape("w") as BaseShape & { points: { x: number; y: number }[] }).points;

  it("moves an end, and there is no box to resize it by", () => {
    const rig = mount([line()]);
    rig.doc.select(["w"]);
    drag(rig.canvas, [102, 100], [82, 90]);
    expect(pointsOf(rig)[0]).toEqual({ x: 80, y: 90 });
    const before = rig.doc.getPageSnapshot("p");
    // a corner of its bounds
    drag(rig.canvas, [300, 90], [350, 50]);
    expect(rig.doc.getPageSnapshot("p")).toBe(before);
  });

  it("opens the vertices with a double click, until something else is selected", () => {
    const rig = mount([line(), plate("a", 500, 500, 50, 50)]);
    click(rig.canvas, 150, 100, {}, 2);
    drag(rig.canvas, [200, 200], [220, 220]);
    expect(pointsOf(rig)[2]).toEqual({ x: 220, y: 220 });
    // a double click on a vertex takes it away, as long as the shape lets it
    click(rig.canvas, 220, 220, {}, 2);
    expect(pointsOf(rig)).toHaveLength(3);
    click(rig.canvas, 200, 100, {}, 2);
    expect(pointsOf(rig)).toHaveLength(3);
    click(rig.canvas, 525, 525);
    click(rig.canvas, 150, 100);
    // the vertex is no handle now: the whole line moves
    drag(rig.canvas, [200, 100], [210, 100]);
    expect(pointsOf(rig)[0]).toEqual({ x: 110, y: 100 });
  });

  it("opens a text with a double click, after the release", () => {
    const onEditText = vi.fn();
    const rig = mount([plate("a", 100, 100, 50, 50)], { onEditText });
    click(rig.canvas, 125, 125);
    expect(onEditText).not.toHaveBeenCalled();
    click(rig.canvas, 125, 125, {}, 2);
    expect(onEditText).toHaveBeenCalledExactlyOnceWith({ shapeId: "a" });
  });
});

describe("undo while something is dragged", () => {
  it("leaves the drag, and takes back the whole of it afterwards", () => {
    const rig = mount([plate("a", 100, 100, 50, 50)], { doc: { history: createTestHistory() } });
    send(rig.canvas, "pointerdown", 125, 125);
    send(rig.canvas, "pointermove", 145, 125);
    expect(rig.doc.undo()).toBe(false);
    send(rig.canvas, "pointerup", 145, 125);
    expect(rig.doc.undo()).toBe(true);
    near(boxOf(rig.doc, "a"), { cx: 125 });
  });
});

describe("the cursor and the frame", () => {
  it("says what a press would do", () => {
    const rig = mount([plate("a", 100, 100, 100, 100, { rotation: Math.PI / 4 })]);
    const own = rig.canvas.style.cursor;
    hover(rig.canvas, 150, 150);
    expect(rig.canvas.style.cursor).toBe(own);
    rig.doc.select(["a"]);
    hover(rig.canvas, 150, 150);
    expect(rig.canvas.style.cursor).toBe("move");
    // the corner that was top left is at the top
    hover(rig.canvas, 150, 150 - 50 * Math.SQRT2);
    expect(rig.canvas.style.cursor).toBe("ns-resize");
    hover(rig.canvas, 600, 600);
    expect(rig.canvas.style.cursor).toBe(own);
  });

  it("has handles where they work, and none in a view that only shows or with a tool that draws", () => {
    const rig = mount([plate("a", 100, 100, 100, 100)]);
    const knobs = (): number => {
      runFrame();
      callsOn(rig.canvas).length = 0;
      rig.view.renderNow();
      return callsOn(rig.canvas).filter(({ name }) => name === "rect" || name === "arc").length;
    };
    const isFramed = (): boolean => callsOn(rig.canvas).some(({ name }) => name === "closePath");
    expect(knobs()).toBe(0);
    rig.doc.select(["a"]);
    expect(knobs()).toBe(9);
    rig.view.setOptions({ readOnly: true });
    expect(knobs()).toBe(0);
    expect(isFramed()).toBe(true);
    rig.view.setOptions({ readOnly: false });
    rig.doc.setTool("plate");
    expect(knobs()).toBe(0);
    expect(isFramed()).toBe(true);
    rig.view.setOptions({ selectionAdjustingTools: [plateTool.id] });
    expect(knobs()).toBe(9);
  });
});
