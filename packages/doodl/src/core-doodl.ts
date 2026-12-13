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
    if (!Array.isArray(parts)) {
      throw new Error(`createCoreDoodl's "parts" option is a list, such as parts: [touchInput()].`);
    }
    const kinds = new Set<string>();
    for (const part of parts as unknown[]) {
      const kind = kindOf(part);
      if (kinds.has(kind)) {
        throw new Error(`createCoreDoodl was given ${kind}() more than once. Give each part once.`);
      }
      kinds.add(kind);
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

/** The names of the functions that make parts: a part holds one of them (`EngineParts`) */
const KINDS = ["keyboardInput", "touchInput", "textHighlighter"];

/**
 * The kind of a part, or an error that says what to write instead (for a host in JavaScript:
 * TypeScript lets only parts through). A part is what one of the three functions returns: an
 * object with one of their names, holding a function.
 */
function kindOf(value: unknown): string {
  if (typeof value === "object" && value !== null) {
    const keys = Object.keys(value);
    const kind = keys[0];
    if (
      keys.length === 1 &&
      kind &&
      KINDS.includes(kind) &&
      typeof (value as Record<string, unknown>)[kind] === "function"
    ) {
      return kind;
    }
  }
  // (a minifier may have renamed the function: then it is named only as a function)
  const name = typeof value === "function" && KINDS.includes(value.name) ? value.name : null;
  if (name) {
    throw new Error(`createCoreDoodl was given ${name}, not a part. Write ${name}() with the brackets.`);
  }
  const given =
    value === null || value === undefined
      ? String(value)
      : typeof value === "function"
        ? "a function"
        : typeof value === "object"
          ? Array.isArray(value)
            ? "a list"
            : "an object"
          : typeof value === "string"
            ? JSON.stringify(value)
            : String(value);
  throw new Error(
    `createCoreDoodl was given ${given} in "parts", not a part. Make each part with keyboardInput(), touchInput() or textHighlighter().`
  );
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
 * undo are there without any. A bundler leaves out the code of the parts you do not import,
 * from the ES module build (`import`); a CommonJS `require` gets the whole package.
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
