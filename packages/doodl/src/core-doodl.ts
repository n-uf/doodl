/**
 * `createCoreDoodl`: a doodl with only the parts a host picks (see `parts.ts`).
 */

import { DoodlBase, type Doodl, type DoodlOptions } from "./doodl";
import type { DoodlPart } from "./parts";

/** The options of `createDoodl` that a part or `importJSONInto` stands in for. */
export type NotInCore =
  | "keyboard"
  | "touch"
  | "mergeHighlights"
  | "selectionOptions"
  | "initialState";

/**
 * The options of `createCoreDoodl`: those of `createDoodl`, with `parts` in the place of the
 * ones that belong to a part. Saved drawings are opened with `importJSONInto`.
 */
export type CoreDoodlOptions = Omit<DoodlOptions, NotInCore> & {
  // (also caught when the options come from a variable)
  [K in NotInCore]?: never;
} & {
  /**
   * What this doodl has besides the mouse, the shapes, the selection and undo:
   * `keyboardInput()`, `touchInput()`, `textHighlighter()`, each at most once.
   *
   * @default []
   */
  parts?: readonly DoodlPart[];
};

/** Everything a `Doodl` has, except `setState` and `importJSON`. */
export type CoreDoodl = Omit<Doodl, "setState" | "importJSON">;

/**
 * Create a doodl with only the parts you add: the mouse, every shape type, the selection and
 * undo are there without any. A bundler leaves out the code of the parts you do not import.
 *
 * ```ts
 * createCoreDoodl(canvas, { parts: [touchInput(), textHighlighter()] });
 * ```
 *
 * Without `keyboardInput()` it listens to no key, and without `touchInput()` to no finger or
 * pen: the page keeps them, and nothing tells you so. It shows, moves and saves every drawing
 * that `createDoodl` does, text highlights included.
 */
export function createCoreDoodl(
  canvas: HTMLCanvasElement,
  options: CoreDoodlOptions = {}
): CoreDoodl {
  return new DoodlBase(canvas, options, options.parts ?? []);
}
