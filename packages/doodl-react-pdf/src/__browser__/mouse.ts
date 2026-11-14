/**
 * A real mouse a test can hold down (the `mouse` browser command, see
 * `mouse-command.ts`): press, move, wheel and release as separate steps, so a
 * drag can scroll the view while the button is held.
 */

import { commands } from "@vitest/browser/context";
import type { MouseOp } from "./mouse-command";

declare module "@vitest/browser/context" {
  interface BrowserCommands {
    mouse: (op: MouseOp) => Promise<void>;
  }
}

/** Move to a client point of the test page (in `steps` intermediate moves). */
export const moveTo = (x: number, y: number, steps = 1): Promise<void> =>
  commands.mouse({ action: "move", x, y, steps });

export const press = (): Promise<void> => commands.mouse({ action: "down" });

export const release = (): Promise<void> => commands.mouse({ action: "up" });

/** A trusted wheel turn at the pointer (it scrolls what is under it). */
export const wheel = (deltaY: number): Promise<void> =>
  commands.mouse({ action: "wheel", deltaY });
