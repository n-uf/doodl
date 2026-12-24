import type { BaseShape, Bounds, ExportTarget, RenderConfig, Schema, SvgExportOptions, TextMeasurer } from "../contracts";
import { sortByTier } from "../kernel/behavior";

/** What a target comes to: what is painted, and the part of the page it is painted on. */
export interface ExportContent<TShape extends BaseShape> {
  /** In paint order, without hidden ones and those the schema does not know. */
  readonly shapes: readonly TShape[];
  /** With the padding. */
  readonly bounds: Bounds;
  readonly config: RenderConfig;
}

const EMPTY: Bounds = { x: 0, y: 0, width: 0, height: 0 };

export function resolveTarget<TShape extends BaseShape>(
  target: ExportTarget<TShape>,
  schema: Schema<TShape>,
  { bounds, padding = 0, markupRenderer }: SvgExportOptions,
  measure: TextMeasurer | undefined,
  isPainted: (shape: TShape) => boolean = () => true
): ExportContent<TShape> {
  // (not `Array.isArray`: it does not tell a readonly array from the rest)
  const source = "doc" in target ? target : null;
  const doc = source?.doc;
  const pageId = source?.pageId ?? doc?.getSnapshot().activePageId ?? "";
  const all = "doc" in target ? target.doc.getPageSnapshot(pageId) : target;
  const shapes = sortByTier(all.filter((shape) => !shape.hidden && schema.getDef(shape.type) && isPainted(shape)));
  const size = doc?.getPageSize(pageId);
  const { x, y, width, height } = bounds ?? (size ? { ...EMPTY, ...size } : (schema.combinedBounds(shapes, measure) ?? EMPTY));
  return {
    shapes,
    bounds: { x: x - padding, y: y - padding, width: Math.max(0, width + 2 * padding), height: Math.max(0, height + 2 * padding) },
    config: { ...doc?.renderConfig, ...(markupRenderer && { markupRenderer }) },
  };
}
