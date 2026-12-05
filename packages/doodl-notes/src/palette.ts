/**
 * The note colours: six that read on a light page and on a dark one (mid-tone, so a thin stroke keeps its contrast
 * on white and on black). A note stores its colour as `#rrggbb` in the optional `color`. "No colour" means one thing
 * everywhere: the default of the kind of note, red for a drawing and yellow for a highlight (the swatches, the
 * badge, the list dot and the marks all show it). An explicit colour, red included, is stored and shown as it is.
 */

import { el } from "./dom";
import type { Note, NoteKind } from "./notes";

type Swatch = { name: string; value: string };

export const DEFAULT_COLOR = "#e5484d";
const YELLOW: Swatch = { name: "Yellow", value: "#ffc800" };

const COLORS: readonly Swatch[] = [
  { name: "Red", value: DEFAULT_COLOR },
  { name: "Orange", value: "#f76b15" },
  { name: "Green", value: "#30a46c" },
  { name: "Blue", value: "#0090ff" },
  { name: "Purple", value: "#8e4ec6" },
  { name: "Pink", value: "#d6409f" },
];

/** What a note of this kind is when it has no colour. */
export const defaultColor = (kind: NoteKind): string => (kind === "highlight" ? YELLOW.value : DEFAULT_COLOR);

/** The colour a note is shown in. */
export const colorOf = (note: Pick<Note, "kind" | "color">): string => note.color ?? defaultColor(note.kind);

/** A row of round swatches, one pressed (`current`). A highlight's row starts with its own yellow. `onPick` gets the chosen `#rrggbb`. */
export function swatches(doc: Document, current: string, onPick: (color: string) => void, kind: NoteKind = "drawing"): HTMLDivElement {
  const row = el<HTMLDivElement>(doc, "div", { className: "swatches" });
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "Colour");
  const buttons = (kind === "highlight" ? [YELLOW, ...COLORS] : COLORS).map(({ name, value }) => {
    const swatch = el<HTMLButtonElement>(doc, "button", {
      type: "button",
      className: "swatch",
      title: name,
      onclick: () => {
        for (const other of buttons) other.ariaPressed = String(other === swatch);
        onPick(value);
      },
    });
    swatch.style.setProperty("--c", value);
    swatch.setAttribute("aria-label", name);
    swatch.ariaPressed = String(value.toLowerCase() === current.toLowerCase());
    return swatch;
  });
  row.append(...buttons);
  return row;
}
