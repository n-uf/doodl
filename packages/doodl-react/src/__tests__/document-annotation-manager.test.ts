/**
 * The deprecated DocumentAnnotationManager is an adapter over AnnotationDocument.
 */

import type { DrawShape } from "@n-uf/doodl";
import { describe, expect, test, vi } from "vitest";
import { DocumentAnnotationManager } from "../document-annotation";

const rect = (id: string, x = 0): DrawShape =>
  ({
    id,
    type: "rect",
    x,
    y: 0,
    width: 10,
    height: 10,
    style: { stroke: "#000", strokeWidth: 1 },
  }) as unknown as DrawShape;

function manager(historyMode: "global" | "per-page"): DocumentAnnotationManager {
  return new DocumentAnnotationManager({
    totalPages: 3,
    historyConfig: {
      explodedMode: "global",
      focusMode: historyMode,
      transitionBehavior: "clear",
    },
    initialViewMode: "focus",
  });
}

describe("DocumentAnnotationManager (adapter)", () => {
  test("shapes live in the document, untagged for the host", () => {
    const m = manager("global");
    m.addShape(1, rect("a"));
    expect(m.getPageShapes(1)).toHaveLength(1);
    expect(m.getPageShapes(1)[0]).not.toHaveProperty("pageId");
    expect(m.document.getPageShapes("1")).toHaveLength(1);
    expect(m.getAllShapesFlat()).toHaveLength(1);
    expect(m.getAllPages()[0]?.isDirty).toBe(true);
    expect(m.getAllPages()[1]?.isDirty).toBe(false);
  });

  test("global history: undo goes in reverse order across pages and reports the page", () => {
    const m = manager("global");
    m.addShape(1, rect("a"));
    m.addShape(2, rect("b"));
    expect(m.peekUndoPage()).toBe(2);

    const first = m.undo();
    expect(first.success).toBe(true);
    expect(first.affectedPage).toBe(2);
    expect(first.shapes).toEqual([]);
    expect(m.getPageShapes(1)).toHaveLength(1);

    expect(m.canRedo()).toBe(true);
    expect(m.redo().affectedPage).toBe(2);
    expect(m.getPageShapes(2)).toHaveLength(1);
  });

  test("per-page history: undo takes the latest entry of that page", () => {
    const m = manager("per-page");
    m.addShape(1, rect("a"));
    m.addShape(2, rect("b"));
    expect(m.canUndo(1)).toBe(true);

    const result = m.undo(1);
    expect(result.success).toBe(true);
    expect(result.affectedPage).toBe(1);
    expect(m.getPageShapes(1)).toHaveLength(0);
    expect(m.getPageShapes(2)).toHaveLength(1);
    expect(m.undo(3).success).toBe(false);
  });

  test("the view mode no longer changes history", () => {
    const m = manager("per-page");
    m.addShape(1, rect("a"));
    m.setViewMode("exploded");
    expect(m.viewMode).toBe("exploded");
    expect(m.canUndo(1)).toBe(true);
  });

  test("events: shapesChange per page, historyChange, activePageChange, tool", () => {
    const m = manager("global");
    const shapes = vi.fn();
    const history = vi.fn();
    const active = vi.fn();
    const tool = vi.fn();
    m.on("shapesChange", shapes);
    m.on("historyChange", history);
    m.on("activePageChange", active);
    m.on("toolChange", tool);

    m.addShape(2, rect("a"));
    expect(shapes).toHaveBeenCalledWith(2, expect.any(Array));
    expect(history).toHaveBeenCalledWith({ canUndo: true, canRedo: false });

    m.setActivePage(3);
    expect(active).toHaveBeenCalledWith(3);
    expect(m.activePageNumber).toBe(3);
    m.setTool("rect");
    expect(tool).toHaveBeenCalledWith("rect");
  });

  test("export and import round-trip and clear the history", () => {
    const m = manager("global");
    m.addShape(1, rect("a"));
    m.addShape(3, rect("b"));
    const data = m.exportAll();
    expect(Object.keys(data.pages)).toEqual(["1", "3"]);

    const other = manager("global");
    const shapes = vi.fn();
    other.on("shapesChange", shapes);
    other.importAll(data);
    expect(other.getPageShapes(1)).toHaveLength(1);
    expect(other.getPageShapes(3)).toHaveLength(1);
    // every page reports, changed or not
    expect(shapes).toHaveBeenCalledTimes(3);
    expect(other.canUndo()).toBe(false);
    expect(other.getAllPages().every((p) => !p.isDirty)).toBe(true);
  });
});
