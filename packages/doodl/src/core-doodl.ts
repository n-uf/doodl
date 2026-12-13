/**
 * `createCoreDoodl`: a doodl with only the parts a host picks (see `parts.ts`).
 */

import { DoodlBase, type Doodl, type DoodlOptions } from "./doodl";
import type { DoodlPart } from "./parts";
import { selectsText, type DrawTool } from "./tools";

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

/** The part that stands in for an option of `createDoodl` (`initialState` has none) */
const PART_OF: Partial<Record<NotInCore, string>> = {
  keyboard: "keyboardInput",
  touch: "touchInput",
  mergeHighlights: "textHighlighter",
  selectionOptions: "textHighlighter",
};

/**
 * A `DoodlBase` that says what it is missing. Here and not in the engine: `createDoodl` has
 * every part and every option, so it has none of this to say.
 */
class PartialDoodl extends DoodlBase {
  private _canHighlight: boolean;

  constructor(canvas: HTMLCanvasElement, options: CoreDoodlOptions) {
    const { parts = [], initialTool } = options;
    // Type errors too; a host in JavaScript would see the option do nothing
    for (const option of [...Object.keys(PART_OF), "initialState"] as NotInCore[]) {
      if (options[option]) {
        const part = PART_OF[option];
        throw new Error(
          `createCoreDoodl has no "${option}" option. ` +
            (part
              ? `Add the ${part}() part.`
              : "Call importJSONInto(doodl, JSON.stringify(state)) after creating it.")
        );
      }
    }
    const kinds = new Set<string>();
    for (const part of parts) {
      for (const kind in part) {
        if (kinds.has(kind)) throw new Error(`createCoreDoodl was given two ${kind}() parts.`);
        kinds.add(kind);
      }
    }
    const canHighlight = kinds.has("textHighlighter");
    needsHighlighter(initialTool, canHighlight);

    super(canvas, options, parts);
    this._canHighlight = canHighlight;
  }

  override setTool(tool: DrawTool): void {
    needsHighlighter(tool, this._canHighlight);
    super.setTool(tool);
  }
}

function needsHighlighter(tool: DrawTool | undefined, canHighlight: boolean): void {
  if (tool && selectsText(tool) && !canHighlight) {
    throw new Error(
      `The "${tool}" tool needs a part: createCoreDoodl(canvas, { parts: [textHighlighter()] })`
    );
  }
}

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
 *
 * @throws Error for an option of `createDoodl` that is a part here (`touch: true`), for the same
 * part twice, and, in `setTool` too, for a text-highlight tool without `textHighlighter()`
 */
export function createCoreDoodl(
  canvas: HTMLCanvasElement,
  options: CoreDoodlOptions = {}
): CoreDoodl {
  return new PartialDoodl(canvas, options);
}
