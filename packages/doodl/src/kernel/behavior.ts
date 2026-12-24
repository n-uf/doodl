import type { ShapeBehavior, ShapeBehaviorPreset, ShapeBehaviorValue } from "../contracts";

/** The named behaviors. */
export const BEHAVIORS: Readonly<Record<ShapeBehaviorPreset, ShapeBehavior>> = {
  /** What a user draws. */
  interactive: { persisted: true, selectable: true, editable: true, tracked: true, deletable: true, zOrder: 100, styleMode: "normal" },
  /** Behind everything and out of reach: search hits, guides. */
  backdrop: { persisted: false, selectable: false, editable: false, tracked: false, deletable: false, zOrder: 10, styleMode: "glass" },
  /** Waits for a decision: a suggestion, a draft. */
  staged: { persisted: false, selectable: true, editable: false, tracked: false, deletable: true, zOrder: 50, styleMode: "ghost" },
  /** Fixed in its place: an import, a reference. */
  anchored: { persisted: true, selectable: true, editable: false, tracked: false, deletable: true, zOrder: 80, styleMode: "muted" },
  /** Fixed, and cannot be deleted. */
  pinned: { persisted: true, selectable: true, editable: false, tracked: false, deletable: false, zOrder: 90, styleMode: "muted" },
  /** A helper on top that is not saved. */
  transient: { persisted: false, selectable: true, editable: true, tracked: false, deletable: true, zOrder: 200, styleMode: "normal" },
};

/** The behavior a shape's `behavior` field means. Not set: `interactive`. */
export const resolveBehavior: (value: ShapeBehaviorValue | undefined) => ShapeBehavior = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** A preset with some of its fields changed. */
export const extendBehavior: (base: ShapeBehaviorPreset, changes: Partial<ShapeBehavior>) => ShapeBehavior = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
