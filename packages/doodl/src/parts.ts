/**
 * The parts a host can leave out of a doodl: `createCoreDoodl(canvas, { parts: [...] })`.
 *
 * A part adds a way to work on a drawing. It never changes what a drawing shows or saves:
 * every shape draws, loads and exports the same whichever parts are there. `createDoodl`
 * has them all.
 *
 * Each part is a function, so a bundler drops the code of the ones a host does not call.
 * That only holds while nothing in the engine imports that code as a value; the bundle test
 * (`__tests__/core-bundle.test.ts`) watches it.
 */

import { bindSurfaceKeys } from "./document/key-binding";
import { createTouchInput } from "./drivers/touch-input";
import type { DoodlOptions } from "./doodl";
import { makeTextHighlighter, type MakeHighlighter } from "./text-highlighter";

declare const partBrand: unique symbol;

/** A part made by `keyboardInput()`, `touchInput()` or `textHighlighter()`. */
export interface DoodlPart {
  readonly [partBrand]: true;
}

/**
 * What the engine finds in its parts, by the name of the function that makes the part (error
 * messages name it). A part holds exactly one of them, and settings only (no state), so one
 * part can serve several doodls.
 * Internal: hosts see `DoodlPart`.
 */
export interface EngineParts {
  readonly keyboardInput?: typeof bindSurfaceKeys | undefined;
  readonly touchInput?: typeof createTouchInput | undefined;
  readonly textHighlighter?: MakeHighlighter | undefined;
}

const part = (content: EngineParts): DoodlPart => content as unknown as DoodlPart;

/**
 * The keyboard: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y, Delete, Backspace and Escape, with
 * the rules of `createDoodl`'s `keyboard` option. Without it the doodl listens to no key, and
 * the page gets them all.
 */
export function keyboardInput(): DoodlPart {
  return part({ keyboardInput: bindSurfaceKeys });
}

/**
 * Touch and pen: a finger or a pen draws, selects and drags like the mouse, and the doodl sets
 * `touch-action` on the canvas by the tool. With `textHighlighter()` it also marks and erases
 * text by finger or pen. Without it the doodl leaves touch to the page, which scrolls under a
 * finger; a tap still arrives as the mouse events the browser sends after it.
 */
export function touchInput(): DoodlPart {
  return part({ touchInput: createTouchInput });
}

/**
 * The text highlighter: the `"text-highlight"` and `"text-unhighlight"` tools, which select text
 * in the `textLayer` and make or erase highlights: with the mouse, and with a finger or a pen
 * when `touchInput()` is there too. It merges overlapping highlights, also those
 * added with `addShape` (`mergeHighlights: false`: it does not). Without it a doodl still shows,
 * moves, saves and opens text highlights, and keeps each one as it was given.
 */
export function textHighlighter(
  options?: Pick<DoodlOptions, "mergeHighlights" | "selectionOptions">
): DoodlPart {
  return part({ textHighlighter: makeTextHighlighter(options) });
}
