/** The draw session over version 2 of the core: strokes, moves and resizes, the page that scrolls under them, and what is told of it live. */
import { createRect } from "@n-uf/doodl/shapes";
import type { RectShape } from "@n-uf/doodl/shapes";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MARK_STYLE, STROKE_CANCELLED, startDrawSession } from "../draw-session";
import type { DrawSession, DrawSessionOptions, LiveGesture } from "../draw-session";
import type { Mark } from "../marks";
import { openPage } from "./page";
import type { Page } from "./page";

let page: Page;
let session: DrawSession;
afterEach(() => {
  session.destroy();
  page.close();
});

const mark = (id = "n#0", x = 100, y = 100, width = 200, height = 100): Mark => createRect({ id, x, y, width, height, style: MARK_STYLE });

function setup(options: Partial<DrawSessionOptions> = {}) {
  page = openPage(`<div data-box="0 0 1000 3000"></div>`);
  const host = page.doc.createElement("doodl-notes");
  page.doc.documentElement.append(host);
  const calls = { onDone: vi.fn(), onMessage: vi.fn(), onEdit: vi.fn(), onCancel: vi.fn(), onSelect: vi.fn(), onOutside: vi.fn(() => false) };
  session = startDrawSession({ doc: page.doc, root: host.attachShadow({ mode: "open" }), ...calls, ...options });
  return { ...calls, canvas: session.canvas };
}
const box = (shape: Mark | undefined) => {
  const { x, y, width, height } = shape as RectShape;
  return [x, y, width, height];
};

describe("drawing", () => {
  it("a drag makes one mark in the session's colour, and says so once it is there", () => {
    const { onDone, canvas } = setup({ tool: "rect", color: "#30a46c" });
    let seen: Mark[] = [];
    onDone.mockImplementation(() => (seen = session.shapes()));
    page.drag(canvas, [[100, 100], [200, 150], [300, 200]]);
    expect(onDone).toHaveBeenCalledOnce();
    expect(box(seen[0])).toEqual([100, 100, 200, 100]);
    expect(seen[0]!.style).toMatchObject({ stroke: "#30a46c", fill: "none", strokeWidth: 3 });
  });

  it("a pen's line has no pressure and is not closed", () => {
    const { onDone, canvas } = setup();
    let seen: Mark[] = [];
    onDone.mockImplementation(() => (seen = session.shapes()));
    page.drag(canvas, [[100, 100], [150, 140], [200, 100]]);
    expect(seen[0]).toMatchObject({ type: "freehand", closed: false });
    expect(seen[0]).not.toHaveProperty("pressures");
  });

  it("a mark that was not made a note does not stay for the next one", () => {
    const { onDone, canvas } = setup({ tool: "rect" });
    page.drag(canvas, [[100, 100], [300, 200]]);
    expect(onDone).toHaveBeenCalledOnce();
    expect(session.shapes()).toEqual([]);
  });

  it("the page scrolled during the stroke: it is taken back, with a word on why", () => {
    const { onDone, onMessage, canvas } = setup({ tool: "rect" });
    page.pointer(canvas, "down", 100, 100);
    page.pointer(canvas, "move", 200, 200);
    expect(session.drawing()).toBe(true);
    page.scrollTo(0, 50);
    page.pointer(canvas, "up", 300, 200);
    expect(onDone).not.toHaveBeenCalled();
    expect(onMessage).toHaveBeenCalledWith(STROKE_CANCELLED);
    expect([session.shapes(), session.drawing()]).toEqual([[], false]);
  });

  it("no finger and no pen draws", () => {
    const { onDone, canvas } = setup({ tool: "rect" });
    page.drag(canvas, [[100, 100], [300, 200]], { pointerType: "touch" });
    page.drag(canvas, [[100, 100], [300, 200]], { pointerType: "pen" });
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe("marks shown for editing", () => {
  it("a drag of the line moves the mark, told as it goes and at the end", () => {
    const { onEdit, canvas } = setup({ tool: "select" });
    session.show([mark()], ["n#0"]);
    page.pointer(canvas, "down", 150, 100);
    page.pointer(canvas, "move", 170, 130);
    expect(session.gesturing()).toBe(true);
    const [now, phase, before] = onEdit.mock.lastCall as [Mark[], string, Mark[]];
    expect([box(now[0]), phase, box(before[0])]).toEqual([[120, 130, 200, 100], "move", [100, 100, 200, 100]]);
    // Nothing is changed before the release.
    expect(box(session.shapes()[0])).toEqual([100, 100, 200, 100]);
    page.pointer(canvas, "up", 170, 130);
    expect(onEdit.mock.lastCall![1]).toBe("end");
    expect(box(session.shapes()[0])).toEqual([120, 130, 200, 100]);
    expect(session.gesturing()).toBe(false);
  });

  it("a corner's handle resizes it, also with a drawing tool", () => {
    const { onEdit, onDone, canvas } = setup({ tool: "rect" });
    session.show([mark()], ["n#0"]);
    session.setOffMark("next");
    page.drag(canvas, [[300, 200], [320, 220], [340, 260]]);
    expect(box(session.shapes()[0])).toEqual([100, 100, 240, 160]);
    expect(onEdit.mock.lastCall![1]).toBe("end");
    expect(onDone).not.toHaveBeenCalled();
  });

  it("the inside of its frame moves it where the overlay says so, and else it does not", () => {
    let grab = true;
    const { onEdit, canvas } = setup({ tool: "select", frameGrab: () => grab });
    session.show([mark()], ["n#0"]);
    page.drag(canvas, [[200, 150], [210, 160], [230, 170]]);
    expect(box(session.shapes()[0])).toEqual([130, 120, 200, 100]);
    grab = false;
    onEdit.mockClear();
    page.drag(canvas, [[230, 170], [260, 200]]);
    expect(box(session.shapes()[0])).toEqual([130, 120, 200, 100]);
    expect(onEdit).not.toHaveBeenCalled();
    expect(session.selection()).toEqual([]);
  });

  it("a slip of the hand is a click: nothing moves and nothing is told", () => {
    const { onEdit, canvas } = setup({ tool: "select" });
    session.show([mark()], ["n#0"]);
    page.drag(canvas, [[150, 100], [152, 102]]);
    expect(box(session.shapes()[0])).toEqual([100, 100, 200, 100]);
    expect(onEdit).not.toHaveBeenCalled();
  });

  it("a press on another mark takes it in hand and moves it, also where its handle will be; Shift adds it", () => {
    const { onSelect, canvas } = setup({ tool: "select" });
    session.show([mark(), mark("m#0", 500, 100)], ["n#0"]);
    page.drag(canvas, [[500, 100], [510, 110], [520, 120]]);
    expect(session.selection()).toEqual(["m#0"]);
    expect(onSelect).toHaveBeenLastCalledWith(["m#0"]);
    expect(box(session.shapes()[1])).toEqual([520, 120, 200, 100]);
    page.drag(canvas, [[150, 100]], { shiftKey: true });
    expect([...session.selection()].sort()).toEqual(["m#0", "n#0"]);
  });

  it("Esc puts it back, keeps it selected, and the release changes nothing", () => {
    const { onEdit, onCancel, canvas } = setup({ tool: "select" });
    session.show([mark()], ["n#0"]);
    page.pointer(canvas, "down", 150, 100);
    page.pointer(canvas, "move", 250, 200);
    expect(session.cancelGesture()).toBe(true);
    expect(onCancel).toHaveBeenCalledOnce();
    onEdit.mockClear();
    page.pointer(canvas, "up", 250, 200);
    expect(onEdit).not.toHaveBeenCalled();
    expect([box(session.shapes()[0]), session.selection()]).toEqual([[100, 100, 200, 100], ["n#0"]]);
    expect(session.cancelGesture()).toBe(false);
  });

  it("a release nobody saw ends the move with the next one", () => {
    const { onEdit, canvas } = setup({ tool: "select" });
    session.show([mark()], ["n#0"]);
    page.pointer(canvas, "down", 150, 100);
    page.pointer(canvas, "move", 170, 100);
    page.pointer(canvas, "move", 180, 100, { buttons: 0 });
    expect(session.gesturing()).toBe(false);
    expect(onEdit.mock.lastCall![1]).toBe("end");
  });

  it("a release nobody saw, told by the mouse alone, ends the move where it is, and what follows moves nothing", () => {
    const { onEdit, canvas } = setup({ tool: "select" });
    session.show([mark()], ["n#0"]);
    page.pointer(canvas, "down", 150, 100, { pointerId: 7 });
    page.pointer(canvas, "move", 210, 140, { pointerId: 7 });
    page.win.dispatchEvent(new page.win.MouseEvent("mousemove", { clientX: 210, clientY: 140, buttons: 0 }));
    expect(session.gesturing()).toBe(false);
    expect(onEdit.mock.lastCall![1]).toBe("end");
    onEdit.mockClear();
    page.pointer(canvas, "move", 310, 240, { pointerId: 7 });
    page.pointer(canvas, "up", 310, 240, { pointerId: 7 });
    expect(onEdit).not.toHaveBeenCalled();
    expect(box(session.shapes()[0])).toEqual([160, 140, 200, 100]);
  });

  /** A finger that taps: the browser sends the mouse's events after it was lifted, all at once. */
  const tap = (canvas: HTMLElement, x: number, y: number): void => {
    const finger = { bubbles: true, pointerId: 5, pointerType: "touch", isPrimary: true, clientX: x, clientY: y };
    for (const type of ["pointerdown", "pointerup"]) canvas.dispatchEvent(new page.win.PointerEvent(type, finger));
    for (const type of ["mousemove", "mousedown", "mouseup"]) canvas.dispatchEvent(new page.win.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, buttons: type === "mousedown" ? 1 : 0 }));
  };

  it("a tap off the mark closes the note's box and draws nothing, and the next mark is drawn as ever", () => {
    const { onDone, onOutside, canvas } = setup({ tool: "rect" });
    onOutside.mockReturnValue(true);
    session.show([mark()], ["n#0"]);
    session.setOffMark("next");
    tap(canvas, 150, 100);
    expect([onOutside.mock.calls.length, session.shapes().length]).toEqual([0, 1]);
    tap(canvas, 600, 400);
    expect([onOutside.mock.calls.length, session.shapes(), session.drawing()]).toEqual([1, [], false]);
    // (A small one too: it does not begin off a box that is open any more.)
    page.drag(canvas, [[600, 400], [603, 403]]);
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("a finger that swipes closes nothing: no mouse event follows it", () => {
    const { onOutside, canvas } = setup({ tool: "rect" });
    session.show([mark()], ["n#0"]);
    session.setOffMark("next");
    const finger = { bubbles: true, pointerId: 5, pointerType: "touch", isPrimary: true, clientX: 600, clientY: 400 };
    for (const type of ["pointerdown", "pointermove", "pointercancel"]) canvas.dispatchEvent(new page.win.PointerEvent(type, finger));
    expect(onOutside).not.toHaveBeenCalled();
    expect(session.shapes()).toHaveLength(1);
  });

  it("with Select a tap takes a mark in hand, and one on empty page lets it go", () => {
    const { onEdit, canvas } = setup({ tool: "select" });
    session.show([mark(), mark("m#0", 500, 100)], ["n#0"]);
    tap(canvas, 550, 100);
    expect(session.selection()).toEqual(["m#0"]);
    tap(canvas, 700, 700);
    expect(session.selection()).toEqual([]);
    expect(onEdit).not.toHaveBeenCalled();
  });

  it("a tool picked in the middle of a move waits for its end", () => {
    const { canvas } = setup({ tool: "select" });
    session.show([mark()], ["n#0"]);
    page.pointer(canvas, "down", 150, 100);
    page.pointer(canvas, "move", 170, 130);
    session.setTool("rect");
    expect(session.gesturing()).toBe(true);
    page.pointer(canvas, "up", 170, 130);
    expect(box(session.shapes()[0])).toEqual([120, 130, 200, 100]);
  });

  it("a press off the mark closes the note's box and draws the next mark; a click makes none", () => {
    const { onDone, onOutside, canvas } = setup({ tool: "rect" });
    onOutside.mockReturnValue(true);
    const seen: number[] = [];
    onDone.mockImplementation(() => seen.push(session.shapes().length));
    session.show([mark()], ["n#0"]);
    session.setOffMark("next");
    page.drag(canvas, [[600, 400], [700, 500]]);
    expect([onOutside.mock.calls.length, seen]).toEqual([1, [1]]);
    session.show([mark()], ["n#0"]);
    session.setOffMark("next");
    page.drag(canvas, [[600, 400], [602, 402]]);
    expect([onOutside.mock.calls.length, seen, session.shapes()]).toEqual([2, [1], []]);
  });

  it("with `page` a press off the mark is not taken, and the canvas steps aside", () => {
    const { onDone, canvas } = setup({ tool: "freehand" });
    session.show([mark()], ["n#0"]);
    session.setOffMark("page");
    page.drag(canvas, [[600, 400], [700, 500]]);
    expect(onDone).not.toHaveBeenCalled();
    expect(canvas.style.pointerEvents).toBe("none");
    page.pointer(page.win, "move", 150, 100, { buttons: 0 });
    expect(canvas.style.pointerEvents).toBe("");
  });

  it("the cursor says what a press would do", () => {
    const { canvas } = setup({ tool: "select" });
    const at = (x: number, y: number): string => {
      page.pointer(canvas, "move", x, y, { buttons: 0 });
      return canvas.style.getPropertyValue("--cursor");
    };
    session.show([mark()], ["n#0"]);
    expect([at(150, 100), at(300, 200), at(200, 100)]).toEqual(["move", "nwse-resize", "ns-resize"]);
    expect(at(700, 700)).toMatch(/^url\("data:image\/svg\+xml,.*default$/);
    page.pointer(canvas, "down", 150, 100);
    expect(canvas.style.getPropertyValue("--cursor")).toBe("grabbing");
    page.pointer(canvas, "up", 150, 100);
    session.setTool("rect");
    session.setOffMark("next");
    session.setColor("#30a46c");
    expect(at(700, 700)).toContain("%2330a46c");
  });
});

describe("the page scrolls under marks that are shown", () => {
  /** The marks are on the page, and `reproject` says where that puts them in the window. */
  const onPage = (): Mark[] => [mark("n#0", 100, 100 - page.win.scrollY)];

  it("they go with it, still selected, and nothing is told of it", async () => {
    const { onSelect, onEdit } = setup({ tool: "select", reproject: onPage });
    session.show([mark()], ["n#0"]);
    onSelect.mockClear();
    page.scrollTo(0, 60);
    await page.settle();
    expect(box(session.shapes()[0])).toEqual([100, 40, 200, 100]);
    expect(session.selection()).toEqual(["n#0"]);
    expect([onSelect.mock.calls, onEdit.mock.calls]).toEqual([[], []]);
  });

  it("a move that is under way goes on: the mark stays under the pointer, and ends where it is let go", async () => {
    // (By its line, which is the core's move, and by the inside of its frame, which is the session's.)
    for (const [x, y] of [[150, 100], [200, 150]] as const) {
      const { onEdit, canvas } = setup({ tool: "select", reproject: onPage, frameGrab: () => true });
      session.show([mark()], ["n#0"]);
      page.pointer(canvas, "down", x, y);
      page.pointer(canvas, "move", x + 20, y + 20);
      page.scrollTo(0, 60);
      await page.settle();
      expect(session.gesturing()).toBe(true);
      const [now, , before] = onEdit.mock.lastCall as [Mark[], string, Mark[]];
      expect([box(now[0]), box(before[0])]).toEqual([[120, 120, 200, 100], [100, 40, 200, 100]]);
      page.pointer(canvas, "up", x + 30, y + 20);
      expect(box((onEdit.mock.lastCall as [Mark[]])[0][0])).toEqual([130, 120, 200, 100]);
      session.destroy();
      page.close();
    }
    setup();
  });

  it("a mark that the page does not have any more goes", async () => {
    setup({ tool: "select", reproject: () => [] });
    session.show([mark()], ["n#0"]);
    page.scrollTo(0, 60);
    await page.settle();
    expect([session.shapes(), session.selection()]).toEqual([[], []]);
  });
});

describe("what is told live", () => {
  it("a stroke from its start to its end, with the mark as it grows", () => {
    const heard: LiveGesture[] = [];
    const { canvas } = setup({ tool: "rect", onLive: (gesture) => heard.push(gesture) });
    page.drag(canvas, [[100, 100], [200, 150], [300, 200]]);
    expect(heard.map(({ phase, kind, tool, shapes }) => [phase, kind, tool, shapes.length])).toEqual([
      ["start", "draw", "rect", 0],
      ["move", "draw", "rect", 1],
      ["move", "draw", "rect", 1],
      ["commit", "draw", "rect", 1],
    ]);
    expect([box(heard[1]!.shapes[0]), heard[1]!.point]).toEqual([[100, 100, 100, 50], { x: 200, y: 150 }]);
  });

  it("a move, and that it was cancelled; a click is nothing to tell", () => {
    const heard: LiveGesture[] = [];
    const { canvas } = setup({ tool: "select", onLive: (gesture) => heard.push(gesture) });
    session.show([mark()], ["n#0"]);
    page.drag(canvas, [[150, 100]]);
    expect(heard).toEqual([]);
    page.pointer(canvas, "down", 150, 100);
    page.pointer(canvas, "move", 170, 130);
    session.cancelGesture();
    expect(heard.map(({ phase, kind, shapes }) => [phase, kind, shapes.map(({ id }) => id)])).toEqual([
      ["start", "transform", ["n#0"]],
      ["move", "transform", ["n#0"]],
      ["cancel", "transform", []],
    ]);
  });
});
