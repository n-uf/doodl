/**
 * Annotation Tool Definitions & Utilities
 *
 * Shared, UI-free data for doodl's annotation tools. Toolbars render them
 * through `toToolItems()` (see `./tool-items`), which maps these definitions to
 * generic toolbar items. The ids are those of `createAnnotationTools`, and the
 * shortcut keys follow the core's tools.
 */

import { isEditableKeyboardTarget } from "@n-uf/doodl/keyboard";
import { useEffect } from "react";
import type { AnnotationToolId } from "./annotation-document";

// =============================================================================
// TYPES
// =============================================================================

/**
 * Annotation tool definition - pure data, no rendering
 */
export interface AnnotationToolDefinition {
  /** Tool identifier (for `doc.setTool`) */
  id: AnnotationToolId;
  /** Human-readable label */
  label: string;
  /** Keyboard shortcut key, where the tool has one */
  shortcut?: string;
  /** Optional description for tooltips */
  description?: string;
  /** Tool category for grouping */
  category: "selection" | "highlight" | "shape" | "draw";
}

// =============================================================================
// TOOL DEFINITIONS
// =============================================================================

/**
 * Every annotation tool, in the order of a toolbar. `toToolItems(undefined, { only })` picks some.
 */
export const ANNOTATION_TOOL_DEFINITIONS: AnnotationToolDefinition[] = [
  {
    id: "select",
    label: "Select",
    shortcut: "V",
    description: "Select and move annotations",
    category: "selection",
  },
  {
    id: "text-highlight",
    label: "Highlight",
    shortcut: "M",
    description: "Highlight text with marker",
    category: "highlight",
  },
  {
    id: "text-underline",
    label: "Underline",
    description: "Underline text",
    category: "highlight",
  },
  {
    id: "text-strikeout",
    label: "Strike out",
    description: "Strike out text",
    category: "highlight",
  },
  {
    id: "text-squiggly",
    label: "Squiggly",
    description: "Underline text with a wavy line",
    category: "highlight",
  },
  {
    id: "text-erase",
    label: "Unmark",
    shortcut: "U",
    description: "Remove text markup",
    category: "highlight",
  },
  {
    id: "rect",
    label: "Rectangle",
    shortcut: "R",
    description: "Draw rectangle shapes",
    category: "shape",
  },
  {
    id: "ellipse",
    label: "Ellipse",
    shortcut: "O",
    description: "Draw ellipses and circles",
    category: "shape",
  },
  {
    id: "polygon",
    label: "Polygon",
    shortcut: "P",
    description: "Draw a shape point by point",
    category: "shape",
  },
  {
    id: "line",
    label: "Line",
    shortcut: "L",
    description: "Draw a line",
    category: "shape",
  },
  {
    id: "arrow",
    label: "Arrow",
    shortcut: "A",
    description: "Draw an arrow",
    category: "shape",
  },
  {
    id: "text",
    label: "Text",
    shortcut: "T",
    description: "Write on the page",
    category: "draw",
  },
  {
    id: "freehand",
    label: "Pencil",
    shortcut: "F",
    description: "Freehand drawing",
    category: "draw",
  },
  {
    id: "highlighter",
    label: "Highlighter",
    shortcut: "H",
    description: "Freehand marker",
    category: "draw",
  },
  {
    id: "eraser",
    label: "Eraser",
    shortcut: "E",
    description: "Erase the shapes you sweep over",
    category: "draw",
  },
];

/**
 * Get tool definition by ID
 */
export function getToolDefinition(
  toolId: string
): AnnotationToolDefinition | undefined {
  return ANNOTATION_TOOL_DEFINITIONS.find((t) => t.id === toolId);
}

/**
 * Get tools by category
 */
export function getToolsByCategory(
  category: AnnotationToolDefinition["category"]
): AnnotationToolDefinition[] {
  return ANNOTATION_TOOL_DEFINITIONS.filter((t) => t.category === category);
}

// =============================================================================
// KEYBOARD SHORTCUTS HOOK
// =============================================================================

export interface UseAnnotationShortcutsOptions {
  /** Callback when tool changes via shortcut */
  onToolChange: (tool: AnnotationToolId) => void;
  /** Whether shortcuts are enabled (default: true) */
  enabled?: boolean;
  /** Tools to include (default: all) */
  tools?: readonly AnnotationToolId[];
}

/**
 * Hook for annotation tool keyboard shortcuts
 *
 * @deprecated Use the generic toolbar's `useToolShortcuts` from
 * `@n-uf/angiospermae` with `toToolItems()` instead. Kept for compatibility.
 * It skips Ctrl/Cmd/Alt combos, a key that somebody handled before and one
 * that is typed into a field.
 *
 * @example
 * ```tsx
 * useAnnotationShortcuts({
 *   onToolChange: setActiveTool,
 *   enabled: annotationsEnabled,
 * });
 * ```
 */
export function useAnnotationShortcuts({
  onToolChange,
  enabled = true,
  tools,
}: UseAnnotationShortcutsOptions): void {
  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || isEditableKeyboardTarget(e)) {
        return;
      }

      // Skip if modifier keys are pressed (allow Ctrl+V, etc.)
      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      const matchingTool = ANNOTATION_TOOL_DEFINITIONS.find((t) => {
        // Check if tool is in allowed list
        if (tools && !tools.includes(t.id)) return false;
        // Match shortcut (case-insensitive)
        return t.shortcut?.toLowerCase() === e.key.toLowerCase();
      });

      if (matchingTool) {
        e.preventDefault();
        onToolChange(matchingTool.id);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onToolChange, enabled, tools]);
}

// =============================================================================
// UTILITY FUNCTIONS
// =============================================================================

/**
 * Format shortcut for display (platform-aware)
 */
export function formatShortcut(shortcut: string): string {
  return shortcut.toUpperCase();
}

/**
 * Get tooltip text for a tool
 *
 * @deprecated Use the generic toolbar's `formatToolTooltip` from
 * `@n-uf/angiospermae` with `toToolItems()` instead. Kept for compatibility.
 */
export function getToolTooltip(tool: AnnotationToolDefinition): string {
  return tool.shortcut ? `${tool.label} (${formatShortcut(tool.shortcut)})` : tool.label;
}
