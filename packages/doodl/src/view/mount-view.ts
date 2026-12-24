import type { BaseShape, DoodlDocument, PageView, PageViewOptions } from "../contracts";

/** Shows a page of a document on a canvas and takes the pointer there. */
export const mountView: <TShape extends BaseShape>(
  doc: DoodlDocument<TShape>,
  canvas: HTMLCanvasElement,
  options?: PageViewOptions
) => PageView<TShape> = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
