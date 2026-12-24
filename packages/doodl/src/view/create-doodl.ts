import type { AnyShapeDef, DoodlInstance, DoodlOptions, ShapeOf } from "../contracts";

/** A document of one page and its view, in one call. */
export const createDoodl: <const TDefs extends readonly AnyShapeDef[]>(
  canvas: HTMLCanvasElement,
  options: DoodlOptions<TDefs>
) => DoodlInstance<ShapeOf<TDefs[number]>> = () => {
  throw new Error("v2 stub: implemented in Stage 1");
};
