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

/** Press the button (`clickCount` 2 or 3: a double or triple click's later press). */
export const press = (clickCount?: number): Promise<void> =>
  commands.mouse({ action: "down", clickCount });

export const release = (clickCount?: number): Promise<void> =>
  commands.mouse({ action: "up", clickCount });

/** Hold or let go of a key (the mouse's events carry it: Shift). */
export const holdKey = (key: string, state: "down" | "up"): Promise<void> =>
  commands.mouse({ action: "key", key, state });

/** A trusted wheel turn at the pointer (it scrolls what is under it). */
export const wheel = (deltaY: number): Promise<void> =>
  commands.mouse({ action: "wheel", deltaY });
