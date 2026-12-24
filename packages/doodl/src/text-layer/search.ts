import type { FindTextOptions, FindTextResult, TextLayerIndex, TextSearchMatch } from "../contracts";

/** Every place of `query` in the layer's text, with its boxes. */
export const findTextInLayer: (index: TextLayerIndex, query: string, options?: FindTextOptions) => readonly TextSearchMatch[] = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** As `findTextInLayer`, and says whether `maxMatches` cut the list short. */
export const findTextInLayerDetailed: (index: TextLayerIndex, query: string, options?: FindTextOptions) => FindTextResult = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};

/** Whether there is a match. It measures no box. */
export const hasTextInLayer: (
  index: TextLayerIndex,
  query: string,
  options?: Pick<FindTextOptions, "accept" | "ignoreCase" | "matchMode">
) => boolean = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
