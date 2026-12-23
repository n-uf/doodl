/** What the island says, and when. Pure; the words are the site's. */

/** `hello` and `nice` are the site's own; `home` is the line with the link to the phone frame's home. */
export type Line = "hello" | "nice" | "home";
/** `open`: the lock screen starts to slide away. `gesture`: the visitor's first gesture in the page. `ask`: a click on the island. */
export type Moment = "open" | "gesture" | "ask";

export interface Cue {
  /** ms after the moment. */
  at: number;
  line: Line;
  /** How long it stays, in ms; without it, until the next line. */
  hold?: number;
}

export const ASKED: Cue = { at: 0, line: "home", hold: 6000 };

/**
 * The lines of a moment; they replace what was still to come. `gestured`: the first gesture of this page load has been
 * made before. By itself the island says who it is once, after that gesture; from then on it is quiet until it is asked.
 */
export function cuesFor(moment: Moment, gestured: boolean): Cue[] {
  if (moment === "ask") return [ASKED];
  if (gestured) return [];
  if (moment === "open") return [{ at: 880, line: "hello", hold: 3400 }];
  return [
    { at: 350, line: "nice", hold: 1300 },
    { at: 2100, line: "home" },
  ];
}
