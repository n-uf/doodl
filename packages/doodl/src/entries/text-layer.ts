/** `@n-uf/doodl/text-layer`: search, extract and mark the text of a DOM text layer. */
export { bindTextLayer } from "../text-layer/bind";
export { extractTextInBounds, extractTextInShape } from "../text-layer/extract";
export { mergeHighlightRects, subtractHighlightRects } from "../text-layer/markup-rects";
export { findTextInLayer, findTextInLayerDetailed, hasTextInLayer } from "../text-layer/search";
export { createTextLayerIndex } from "../text-layer/text-layer-index";
export { textEraseTool, textMarkupTool } from "../text-layer/text-tools";

export type {
  FindTextOptions,
  PendingTextSelection,
  TextLayerController,
  TextLayerIndex,
  TextLayerOptions,
  TextSearchMatch,
} from "../contracts";
