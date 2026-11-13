/**
 * Shape data type definitions
 */

import type { ShapeBehaviorValue } from "../../../types/behavior";
import type { ShapeStyle } from "../../../types/style";

/**
 * Base shape interface - all drawable shapes extend this
 *
 * Each shape instance on the canvas implements this interface.
 * Concrete shapes (RectShape, EllipseShape, etc.) extend with geometry.
 */
export interface DrawShape {
  /** Unique shape identifier */
  id: string;
  /** Shape type discriminator (e.g., "rect", "ellipse") */
  type: string;
  /** Shape styling */
  style: ShapeStyle;
  /** Extracted text content (captured at creation, updated on transform) */
  text?: string;
  /**
   * Shape behavior configuration
   *
   * Determines persistence, interactivity, history tracking, and styling.
   * Can be a preset name ("interactive", "backdrop", etc.) or custom object.
   * Defaults to "interactive" (user-created annotation behavior).
   */
  behavior?: ShapeBehaviorValue;
  /**
   * Page the shape belongs to in a multi-page document.
   *
   * Set by the AnnotationDocument when it stores the shape and kept on export;
   * readers that do not know it ignore it. Old data without it loads by its page key.
   */
  pageId?: string;
  /**
   * Links marks that one action created together, such as the per-page parts of a
   * text highlight dragged across a page break. The marks stay independent
   * (selecting one does not select the others); one undo removes or restores them
   * together because they were committed as one transaction. Old data has none.
   */
  groupId?: string;
}
