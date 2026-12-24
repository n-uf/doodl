// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { DoodlInstance } from "../contracts";
import { createTestHistory } from "../kernel/__tests__/harness";
import { createCanvas, drag, installBrowser, plate, type PlateShape, plateShape, plateTool, runFrame, takePainted, type WireShape, wireShape } from "../view/__tests__/harness";
import { createDoodl } from "../view/create-doodl";
import { selectTool } from "../view/select-tool";

beforeEach(() => installBrowser());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const create = (options: Partial<Parameters<typeof createDoodl<[typeof plateShape, typeof wireShape]>>[1]> = {}) =>
  createDoodl(createCanvas(), { shapes: [plateShape, wireShape], tools: [plateTool, selectTool()], ...options });

describe("createDoodl", () => {
  it("makes a document of one page and its view", () => {
    const doodl = create({ initialShapes: [plate("a", 10, 10, 50, 50)], scale: 2, style: { stroke: "red" }, history: createTestHistory() });
    expectTypeOf(doodl).toEqualTypeOf<DoodlInstance<PlateShape | WireShape>>();
    const { doc, view } = doodl;
    expect(doc.pageIds).toEqual([view.pageId]);
    expect(view.doc).toBe(doc);
    expect(view.transform.scale).toBe(2);
    expect(doc.getSnapshot()).toMatchObject({ tool: "plate", style: { stroke: "red" } });
    runFrame();
    expect(takePainted(view.canvas)).toEqual(["a"]);
    drag(view.canvas, [200, 200], [300, 300]);
    expect(doc.getShape("drawn")).toMatchObject({ box: { cx: 125, cy: 125, width: 50 }, style: { stroke: "red" } });
    expect(doc.undo()).toBe(true);
    expect(doc.getShape("drawn")).toBeUndefined();
  });

  it("is read-only by its document, so it can be changed later", () => {
    const { doc, view } = create({ readOnly: true });
    expect(view.readOnly).toBe(true);
    doc.setReadOnly(false);
    expect(view.readOnly).toBe(false);
  });

  it("has a page without edges until it gets a size", () => {
    const { doc, view } = create();
    expect(doc.getPageSize("main")).toBeNull();
    doc.setPage("main", { width: 100, height: 100 });
    drag(view.canvas, [80, 80], [120, 120]);
    expect(doc.getShape("drawn")).toMatchObject({ box: { cx: 80, cy: 80 } });
  });

  it("ends both", () => {
    const { doc, view, destroy } = create();
    const heard = vi.fn();
    doc.subscribe(heard);
    destroy();
    doc.setTool("select");
    expect(heard).not.toHaveBeenCalled();
    drag(view.canvas, [10, 10], [50, 50]);
    expect(doc.getShape("drawn")).toBeUndefined();
  });
});
