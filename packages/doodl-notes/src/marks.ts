/**
 * Marks: the shapes of a note as the core draws them, and the one place where the two meet.
 *
 * A note file keeps its shapes as the format's version 1 wrote them (`NoteShape`), so a file, a link and an older
 * doodl-notes on the other end of a session go on reading each other. The core of version 2 wants a little more: angles in
 * radians, `closed` on a pen stroke. `toMark` gives a shape as the core wants it, `toNoteShape` gives it back as the
 * format has it. (This is the part of the core's `migrateV1Shapes` that a note's shapes need; the whole of it would bring
 * the reader of saved drawings along.)
 *
 * The four shapes to draw with are in the schema, and no other: a polygon in a file is drawn as the closed line with
 * straight sides it is, and a shape of any other type is kept in the note and not drawn.
 */

import { createSchema } from "@n-uf/doodl";
import type { Bounds, InferShape } from "@n-uf/doodl";
import { drawingShapes } from "@n-uf/doodl/shapes";
import type { NoteShape } from "./notes";

// (A mark is moved and resized, and not turned: a handle over its box would be in the way of the pin and of the next mark.)
const upright = drawingShapes.map((def) => ({ ...def, capabilities: { ...def.capabilities, rotatable: false } })) as unknown as typeof drawingShapes;

export const schema = /* @__PURE__ */ createSchema(upright);

/** A rect, an ellipse, a line or a pen stroke. */
export type Mark = InferShape<typeof schema>;

const DEGREES = 180 / Math.PI;

/** Other units for the angle, if the shape has one. */
function turned<T extends object>(shape: T, factor: number): T {
  const { rotation } = shape as { rotation?: unknown };
  return typeof rotation === "number" && rotation !== 0 ? { ...shape, rotation: rotation * factor } : shape;
}

/** (Notes are never changed in place, so a shape is read once.) */
const read = new WeakMap<NoteShape, Mark | null>();

/** The shape as the core draws it. Undefined for one that this version cannot draw. */
function toMark(shape: NoteShape): Mark | undefined {
  let mark = read.get(shape);
  if (mark === undefined) {
    // (A behavior of version 1 may be a word the core does not have. A note's marks are all alike.)
    const { behavior: _behavior, ...rest } = shape;
    const raw: Record<string, unknown> = { ...rest, id: shape.id || "mark" };
    if (raw.type === "polygon") Object.assign(raw, { type: "freehand", closed: true, pathMode: "linear" });
    if (raw.type === "freehand") raw.closed ??= false;
    // (A file's dash may be anything, and the core paints with it as it is.)
    const { strokeDash } = shape.style as { strokeDash?: unknown };
    if (strokeDash !== undefined && !(Array.isArray(strokeDash) && strokeDash.every(Number.isFinite))) raw.style = { ...shape.style, strokeDash: undefined };
    const made: unknown = turned(raw, 1 / DEGREES);
    // (Numbers that are none only together, as the far side of a box, count too.)
    const isSound = schema.validate(made) && (made as { points?: unknown[] }).points?.length !== 0 && Object.values(schema.getDef(made.type)!.getOBB(made)).every(Number.isFinite);
    mark = isSound ? (made as Mark) : null;
    read.set(shape, mark);
  }
  return mark ?? undefined;
}

/** The shapes of a note that can be drawn, as the core draws them. */
export const toMarks = (shapes: readonly NoteShape[]): Mark[] => shapes.flatMap((shape) => toMark(shape) ?? []);

/** A mark as the format keeps it. */
export const toNoteShape = (mark: Mark): NoteShape => turned(mark, DEGREES);

/** Moved by (dx, dy). */
export const moveMark = (mark: Mark, dx: number, dy: number): Mark => (dx || dy ? schema.transform(mark, { kind: "translate", dx, dy }) : mark);

/** The marks stretched from the box `from` to the box `to`. Their strokes stay as wide as they are. (A side of no length is moved, not stretched.) */
export function stretchMarks(marks: readonly Mark[], from: Bounds, to: Bounds): Mark[] {
  const sx = from.width > 0 ? to.width / from.width : 1;
  const sy = from.height > 0 ? to.height / from.height : 1;
  const origin = { x: from.x, y: from.y };
  return marks.map((mark) => moveMark(sx === 1 && sy === 1 ? mark : schema.transform(mark, { kind: "scale", origin, sx, sy }), to.x - from.x, to.y - from.y));
}
