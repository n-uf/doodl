import type { BaseShape, PageView, TextLayerController, TextLayerOptions } from "../contracts";

/** Ties a text layer to a view, so the text tools work there. */
export const bindTextLayer: <TShape extends BaseShape>(
  view: PageView<TShape>,
  layer: HTMLElement,
  options?: TextLayerOptions
) => TextLayerController = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
