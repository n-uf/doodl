import type { TextLayerIndex, TextLayerIndexOptions } from "../contracts";

/** Reads the text of a DOM text layer once, for searching, extracting and marking. */
export const createTextLayerIndex: (layer: HTMLElement, options?: TextLayerIndexOptions) => TextLayerIndex = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
