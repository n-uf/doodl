import type { BaseShape, BoundsPolicy, ToolContext } from "../contracts";

/**
 * What a view tells the select tool beyond the contract. A context made by somebody else may leave it
 * out: the document's `readOnly` and `"constrain"` hold then.
 */
export interface ViewToolContext<TShape extends BaseShape = BaseShape> extends ToolContext<TShape> {
  /** Whether a press here may change the selection's shapes: the view is not read-only, and its tool adjusts them. */
  readonly canEdit?: boolean;
  readonly boundsPolicy?: BoundsPolicy;
}
