import { isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  createAnnotationTools,
  type AnnotationToolId,
} from "../annotation-document";
import {
  ANNOTATION_TOOL_DEFINITIONS,
  type AnnotationToolDefinition,
  getToolTooltip,
} from "../annotation-tools";
import {
  DRAW_TOOL_ICONS,
  isDrawTool,
  type ToolItemLike,
  toToolItems,
} from "../tool-items";

const TOOLS = createAnnotationTools();
const ALL_TOOLS = TOOLS.map(({ id }) => id) as AnnotationToolId[];

function renderIcon(
  icon: ToolItemLike["icon"],
  state = { active: false, size: 20 }
): string {
  const node = typeof icon === "function" ? icon(state) : icon;
  return renderToStaticMarkup(<>{node}</>);
}

describe("toToolItems", () => {
  it("maps every default definition to a toolbar item", () => {
    const items = toToolItems();
    expect(items.map((i) => i.id)).toEqual(
      ANNOTATION_TOOL_DEFINITIONS.map((d) => d.id)
    );
    for (const [index, item] of items.entries()) {
      const def = ANNOTATION_TOOL_DEFINITIONS[index]!;
      expect(item.label).toBe(def.label);
      expect(item.shortcut).toBe(def.shortcut);
      expect(item.group).toBe(def.category);
      expect(item.tooltip).toBe(
        def.shortcut ? `${def.description} (${def.shortcut})` : def.description
      );
      expect(item.icon).toBe(DRAW_TOOL_ICONS[def.id]);
      expect(item.disabled).toBeUndefined();
      expect(item.hidden).toBeUndefined();
    }
  });

  it("adds the shortcut to the tooltip", () => {
    const freehand = toToolItems().find((i) => i.id === "freehand")!;
    expect(freehand.tooltip).toBe("Freehand drawing (F)");
  });

  it("maps custom definitions and leaves tooltip unset without a description", () => {
    const defs: AnnotationToolDefinition[] = [
      { id: "ellipse", label: "Oval", shortcut: "O", category: "shape" },
    ];
    expect(toToolItems(defs)).toEqual([
      {
        id: "ellipse",
        label: "Oval",
        shortcut: "O",
        group: "shape",
        icon: DRAW_TOOL_ICONS.ellipse,
      },
    ]);
  });

  it("keeps only the listed tools, in definition order", () => {
    const items = toToolItems(undefined, { only: ["eraser", "arrow", "text-underline", "select"] });
    expect(items.map((i) => i.id)).toEqual(["select", "text-underline", "arrow", "eraser"]);
  });

  it("applies shortcut and icon overrides per tool", () => {
    const customIcon = <span>R</span>;
    const items = toToolItems(undefined, {
      shortcuts: { rect: "X", select: "" },
      icons: { rect: customIcon },
    });
    const rect = items.find((i) => i.id === "rect")!;
    const select = items.find((i) => i.id === "select")!;
    const freehand = items.find((i) => i.id === "freehand")!;
    expect(rect.shortcut).toBe("X");
    expect(rect.tooltip).toBe("Draw rectangle shapes (X)");
    expect(rect.icon).toBe(customIcon);
    expect(select.shortcut).toBeUndefined();
    expect(select.tooltip).toBe("Select and move annotations");
    expect(select.icon).toBe(DRAW_TOOL_ICONS.select);
    expect(freehand.shortcut).toBe("F");
  });

  it("omits icons when icons is false", () => {
    for (const item of toToolItems(undefined, { icons: false })) {
      expect("icon" in item).toBe(false);
    }
  });

  it("does not mutate the definitions", () => {
    const before = structuredClone(ANNOTATION_TOOL_DEFINITIONS);
    toToolItems(undefined, { shortcuts: { rect: "X" } });
    expect(ANNOTATION_TOOL_DEFINITIONS).toEqual(before);
  });
});

describe("isDrawTool", () => {
  it("accepts every annotation tool id", () => {
    for (const tool of ALL_TOOLS) expect(isDrawTool(tool)).toBe(true);
  });

  it("rejects other ids, including inherited object keys and those of 26.x", () => {
    for (const id of ["", "pen", "Select", "toString", "__proto__", "highlight", "text-unhighlight"]) {
      expect(isDrawTool(id)).toBe(false);
    }
  });
});

describe("DRAW_TOOL_ICONS", () => {
  it("has exactly one icon per annotation tool", () => {
    expect(Object.keys(DRAW_TOOL_ICONS).sort()).toEqual([...ALL_TOOLS].sort());
  });

  it.each(ALL_TOOLS)("renders the %s icon as a sized stroke svg", (tool) => {
    const icon = DRAW_TOOL_ICONS[tool];
    const node = icon({ active: false, size: 18 });
    expect(isValidElement(node)).toBe(true);
    const html = renderIcon(icon, { active: false, size: 18 });
    expect(html).toMatch(/^<svg /);
    expect(html).toContain('viewBox="0 0 24 24"');
    expect(html).toContain('stroke="currentColor"');
    expect(html).toContain('width="18"');
    expect(html).toContain('height="18"');
    expect(html).toContain(`data-doodl-tool-icon="${tool}"`);
    expect(html).toMatch(/<(path|rect|ellipse)\b/);
  });

  it("fills the highlighter icon only while active", () => {
    const idle = renderIcon(DRAW_TOOL_ICONS.highlighter, {
      active: false,
      size: 24,
    });
    const active = renderIcon(DRAW_TOOL_ICONS.highlighter, {
      active: true,
      size: 24,
    });
    expect(idle).not.toContain('fill="currentColor"');
    expect(active).toContain('fill="currentColor"');
  });
});

describe("shortcut table", () => {
  it("defines every annotation tool once", () => {
    expect(ANNOTATION_TOOL_DEFINITIONS.map(({ id }) => id).sort()).toEqual([...ALL_TOOLS].sort());
  });

  it("has the core's keys where the core has one, and no key twice", () => {
    for (const { id, shortcut } of TOOLS) {
      if (shortcut) expect(ANNOTATION_TOOL_DEFINITIONS.find((def) => def.id === id)?.shortcut).toBe(shortcut.toUpperCase());
    }
    const keys = ANNOTATION_TOOL_DEFINITIONS.flatMap(({ shortcut = [] }) => shortcut);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("keeps the deprecated tooltip helper working", () => {
    const labelOf = (id: AnnotationToolId) => getToolTooltip(ANNOTATION_TOOL_DEFINITIONS.find((d) => d.id === id)!);
    expect(labelOf("freehand")).toBe("Pencil (F)");
    expect(labelOf("text-squiggly")).toBe("Squiggly");
  });
});
