/**
 * Adapter: doodl annotation tool definitions → generic toolbar items.
 *
 * `ToolItemLike` is a structural twin of the generic `ToolItem` used by
 * toolbar kits such as `ToolToolbar` in `@n-uf/harbuz`. doodl does not depend
 * on those kits (nor they on doodl); the shapes simply match.
 *
 * Also available as the standalone subpath `@n-uf/doodl-react/tool-items`.
 * Like the rest of doodl-react it is a client module (`"use client"`): call it
 * from client components.
 */

import type { ReactNode } from "react";
import type { AnnotationToolId } from "./annotation-document";
import {
  ANNOTATION_TOOL_DEFINITIONS,
  type AnnotationToolDefinition,
} from "./annotation-tools";
import { DRAW_TOOL_ICONS, type ToolIconState } from "./tool-icons";

export { DRAW_TOOL_ICONS } from "./tool-icons";
export type { ToolIconRenderer, ToolIconState } from "./tool-icons";
export type { AnnotationToolDefinition } from "./annotation-tools";

/**
 * Generic toolbar item, structurally compatible with `ToolItem` from
 * `@n-uf/angiospermae` (not imported: doodl has no dependency on it).
 */
export interface ToolItemLike<Id extends string = string> {
  id: Id;
  label: string;
  icon?: ReactNode | ((s: ToolIconState) => ReactNode);
  tooltip?: string;
  shortcut?: string;
  group?: string;
  disabled?: boolean;
  hidden?: boolean;
}

/** Options for {@link toToolItems}. */
export interface ToToolItemsOptions {
  /** Keep only these tools (definition order is preserved). */
  only?: readonly AnnotationToolId[];
  /** Override shortcut keys per tool; an empty string removes the shortcut. */
  shortcuts?: Partial<Record<AnnotationToolId, string>>;
  /** Override icons per tool (merged over `DRAW_TOOL_ICONS`), or `false` for no icons. */
  icons?: Partial<Record<AnnotationToolId, ToolItemLike["icon"]>> | false;
}

/** Type guard: narrows a toolbar item id back to the id of an annotation tool. */
export function isDrawTool(id: string): id is AnnotationToolId {
  // (there is an icon for each: its type says so)
  return Object.hasOwn(DRAW_TOOL_ICONS, id);
}

/**
 * Map doodl annotation tool definitions to generic toolbar items.
 *
 * - `label`, `shortcut` and `id` carry over; `category` becomes `group`.
 * - `tooltip` is `"<description> (<SHORTCUT>)"`, or just the description when
 *   the tool has no shortcut (after overrides). Without a description it stays
 *   unset, so the toolbar's default "Label (K)" tooltip applies.
 * - Icons default to `DRAW_TOOL_ICONS`.
 *
 * @example
 * ```tsx
 * <ToolToolbar
 *   items={toToolItems()}
 *   activeId={tool}
 *   onChange={(id) => isDrawTool(id) && setTool(id)}
 * />
 * ```
 */
export function toToolItems(
  defs: readonly AnnotationToolDefinition[] = ANNOTATION_TOOL_DEFINITIONS,
  opts: ToToolItemsOptions = {}
): ToolItemLike<AnnotationToolId>[] {
  const { only, shortcuts, icons } = opts;
  const selected = only ? defs.filter((d) => only.includes(d.id)) : defs;

  return selected.map((def) => {
    const shortcut =
      shortcuts && def.id in shortcuts ? shortcuts[def.id] : def.shortcut;
    const icon =
      icons === false
        ? undefined
        : icons && def.id in icons
          ? icons[def.id]
          : DRAW_TOOL_ICONS[def.id];

    const item: ToolItemLike<AnnotationToolId> = {
      id: def.id,
      label: def.label,
      group: def.category,
    };
    if (icon !== undefined) item.icon = icon;
    if (shortcut) item.shortcut = shortcut;
    if (def.description) {
      item.tooltip = shortcut
        ? `${def.description} (${shortcut.toUpperCase()})`
        : def.description;
    }
    return item;
  });
}
