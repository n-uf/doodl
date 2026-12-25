/**
 * Making notes: from marks on the screen (viewport px) or a selection of text to a note on an element of the page, and a
 * note's marks to where they are now. Nothing here changes the notes there are; the overlay does.
 */

import { createTarget, findAnchorElement, spanEnds } from "./anchor";
import { enclosedElement } from "./enclose";
import { moveMark, toNoteShape } from "./marks";
import type { Mark } from "./marks";
import type { Note, NoteBox, NoteShape } from "./notes";
import { defaultColor } from "./palette";
import { viewportToAnchor } from "./project";
import { pinOf } from "./scroll";
import { atLeast, clampShape, shapesBox } from "./shape-geometry";
import { wordsUnder } from "./words";

function newId(): string {
  const uuid = window.crypto?.randomUUID?.();
  return uuid ?? `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** The marks of a note as the draw session shows them: the id of each is the note's and the mark's number (`<note id>#<n>`). */
export const marksFor = (noteId: string, marks: readonly Mark[]): Mark[] => marks.map((mark, at) => ({ ...mark, id: `${noteId}#${at}` }));
/** The id of a note from the id of one of the marks shown. */
export const noteIdOf = (markId: string): string => markId.slice(0, markId.lastIndexOf("#"));

/** Has the note a mark to take in hand? (A highlight has none.) */
export const isDrawing = (note: Note): boolean => note.kind === "drawing" && note.shapes.length > 0;

/** A note on `anchor`, in the placement mode its ancestors give it. A `fixed` note records its anchor's box in viewport px. */
export function newNote(anchor: Element, target: Note["target"], shapes: NoteShape[], words?: string, color?: string, endTarget?: Note["target"]): Note {
  // (A highlight's anchor may be the panel itself, and then it is in it.)
  const { mode } = pinOf(anchor, shapes.length === 0);
  if (mode === "fixed") for (const { box } of [target, ...(endTarget ? [endTarget] : [])]) [box.x, box.y] = [box.x - window.scrollX, box.y - window.scrollY];
  const kind = shapes.length ? "drawing" : "highlight";
  return {
    id: newId(),
    kind,
    comment: "",
    createdAt: new Date().toISOString(),
    viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1, scrollY: window.scrollY },
    mode,
    target,
    ...(endTarget ? { endTarget } : {}),
    shapes,
    ...(words ? { words } : {}),
    // The default of the kind (red for a drawing, yellow for a highlight) is not written.
    ...(color && color !== defaultColor(kind) ? { color } : {}),
  };
}

/**
 * The note in `color`, in the one place a colour is applied: the field is left out for the default of the kind of
 * note (red for a drawing, yellow for a highlight; an explicit red on a highlight is kept), and the marks carry the
 * stroke, which is how the layer draws them.
 */
export function withColor(note: Note, color: string): Note {
  const { color: _old, ...rest } = note;
  return {
    ...rest,
    ...(color === defaultColor(note.kind) ? {} : { color }),
    shapes: note.shapes.map((shape) => ({ ...shape, style: { ...shape.style, stroke: color } })),
  };
}

/** The marks kept inside the window (a note never extends past the area it was drawn in); none left: undefined. */
export function insideWindow(marks: readonly Mark[], size: { width: number; height: number }): Mark[] | undefined {
  const kept = marks.flatMap((mark) => clampShape(mark, size.width, size.height) ?? []);
  return kept.length > 0 ? kept : undefined;
}

/**
 * A note of these marks (viewport px), where they belong on the page: on their anchor element, the marks in anchor px, with
 * the words under them. Marks over several blocks are held by the first and the last of them (`spanEnds`), so that they
 * keep to both. `host` is the overlay's, which is never what a note is on; `canvas` is what the marks were drawn on.
 */
export function noteOf(marks: readonly Mark[], canvas: HTMLCanvasElement, host: HTMLElement, color?: string): Note {
  const box = shapesBox(marks)!;
  // The box in document px, and its anchor.
  const { scrollX: sx, scrollY: sy } = window;
  const docBox: NoteBox = atLeast({ x: box.x + sx, y: box.y + sy, width: box.width, height: box.height }, 8);
  const anchorOptions = { ignore: host, shapes: marks };
  const whole = findAnchorElement(docBox, anchorOptions);
  const words = wordsUnder(whole, marks, canvas);
  // (Two corners, and one block that holds neither: an element that the mark is drawn around is its anchor by itself.)
  const holds = enclosedElement(marks, document, (element) => host.contains(element)) !== whole;
  const [anchor, end] = (holds && spanEnds(docBox, whole, anchorOptions)) || [whole];
  // (The words of the first of several blocks are its own: those of all of them are in the note.)
  const target = createTarget(docBox, { ...anchorOptions, element: anchor, ...(words && !end ? { words } : {}) });
  const endTarget = end && createTarget(docBox, { ...anchorOptions, element: end });
  // Viewport px to anchor px: the same shift for every point.
  const shift = viewportToAnchor({ x: sx, y: sy }, { x: target.box.x, y: target.box.y, width: target.box.width }, 1);
  return newNote(anchor, target, marks.map((mark) => toNoteShape(moveMark(mark, shift.x, shift.y))), words, color, endTarget);
}

/** The note with its marks (viewport px) anchored on the page again: on what they enclose or touch now. */
export function reanchored(note: Note, marks: readonly Mark[], canvas: HTMLCanvasElement, host: HTMLElement): Note {
  const { words: _words, endTarget: _end, ...rest } = note;
  const { mode, viewport, target, endTarget, shapes, words } = noteOf(marks, canvas, host);
  return { ...rest, mode, viewport, target, ...(endTarget ? { endTarget } : {}), shapes, ...(words ? { words } : {}) };
}
