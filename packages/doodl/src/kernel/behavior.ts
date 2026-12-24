import type { BaseShape, ShapeBehavior, ShapeBehaviorPreset, ShapeBehaviorValue } from "../contracts";

/** The named behaviors. */
export const BEHAVIORS: Readonly<Record<ShapeBehaviorPreset, Required<ShapeBehavior>>> = {
  /** What a user draws. */
  interactive: { persisted: true, selectable: true, editable: true, tracked: true, deletable: true, clickable: false, zOrder: 100, styleMode: "normal" },
  /** Behind everything and out of reach: search hits, guides. */
  backdrop: { persisted: false, selectable: false, editable: false, tracked: false, deletable: false, clickable: false, zOrder: 10, styleMode: "glass" },
  /** Waits for a decision: a suggestion, a draft. */
  staged: { persisted: false, selectable: true, editable: false, tracked: false, deletable: true, clickable: false, zOrder: 50, styleMode: "ghost" },
  /** Fixed in its place: an import, a reference. */
  anchored: { persisted: true, selectable: true, editable: false, tracked: false, deletable: true, clickable: false, zOrder: 80, styleMode: "muted" },
  /** Fixed, and cannot be deleted. */
  pinned: { persisted: true, selectable: true, editable: false, tracked: false, deletable: false, clickable: false, zOrder: 90, styleMode: "muted" },
  /** A helper on top that is not saved. */
  transient: { persisted: false, selectable: true, editable: true, tracked: false, deletable: true, clickable: false, zOrder: 200, styleMode: "normal" },
};

/** The behavior a shape's `behavior` field means, with every field. Not set, or a name that is none (from a file): `interactive`. */
export function resolveBehavior(value: ShapeBehaviorValue | undefined): Required<ShapeBehavior> {
  if (typeof value === "object") return value.clickable == null ? { ...value, clickable: false } : (value as Required<ShapeBehavior>);
  return BEHAVIORS[value && Object.hasOwn(BEHAVIORS, value) ? value : "interactive"];
}

/** A preset with some of its fields changed. */
export function extendBehavior(base: ShapeBehaviorPreset, changes: Partial<ShapeBehavior>): ShapeBehavior {
  return { ...BEHAVIORS[base], ...changes };
}

/** The paint tier of a shape. (Internal.) */
export const tierOf = (shape: BaseShape): number => resolveBehavior(shape.behavior).zOrder;

/** A new list in paint order: by tier, and inside a tier as they were. (Internal.) */
export const sortByTier = <TShape extends BaseShape>(shapes: readonly TShape[]): TShape[] =>
  [...shapes].sort((a, b) => tierOf(a) - tierOf(b));
