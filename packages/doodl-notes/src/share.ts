/**
 * Share links: the notes in the page's own address, `<page url>#doodl=<payload>`. Nothing is uploaded: the payload
 * is the notes JSON (the v1 format, no field added or changed), made smaller, deflated with the browser's
 * `CompressionStream("deflate-raw")` and written as base64url.
 *
 * Made smaller means whole pixels, and freehand paths simplified at 1 px (Ramer-Douglas-Peucker, the core's
 * `simplifyPath`); the result still reads as v1 through `parseNotes`.
 *
 * The overlay reads the fragment when it mounts and takes it off the address at once (`takeFragment`), so a router
 * that starts after it does not see it. Anything that ran before it has: a script ahead of `doodl-notes.js` (a router,
 * analytics, session replay) read the full address, and with the React entry the whole app has, because the overlay
 * mounts after it. `doodl-notes.js` first in `<head>` is the way to keep the fragment from scripts you control.
 */

import type { Point } from "@n-uf/doodl";
import { simplifyPath } from "@n-uf/doodl/shapes";
import type { NoteLabel, NoteShape, NoteTarget, NotesDocument } from "./notes";

// (Finding a link in the address and taking it off is in a file of its own, which the idle loader has too.)
export { LINK_KEY, hasNotesFragment, readAddonFragment, takeFragment } from "./fragment";

/** A link longer than this (the whole address) is refused: chat apps, mail clients and some servers cut or drop longer ones. */
export const MAX_LINK_CHARS = 8000;

/** Over this many characters a link is still made, and the message says how close it is to the limit. */
export const NEAR_LINK_CHARS = 6000;

/** The payload has a `/` after every so many characters (see `encodeLink`). */
const LINK_RUN = 64;

const chars = (n: number): string => n.toLocaleString("en-US");

/** The limit, in words: said in the refusal and in the Copy link button's tooltip. */
export const LIMIT_NOTE = `links are limited to ${chars(MAX_LINK_CHARS)} so chat and email apps don't cut them`;

/** What to say about a link of `length` characters: nothing is wrong (`ok`), it is close to the limit (`near`), or it is refused (`over`). */
export function linkVerdict(length: number): { size: "ok" | "near" | "over"; message: string } {
  if (length > MAX_LINK_CHARS) {
    return { size: "over", message: `This link would be ${chars(length)} characters; ${LIMIT_NOTE}.` };
  }
  if (length > NEAR_LINK_CHARS) {
    return {
      size: "near",
      message: `Copied the link. It's ${chars(length)} of the ${chars(MAX_LINK_CHARS)} characters a link may have; some chat and email apps cut long links.`,
    };
  }
  return { size: "ok", message: "Copied the link." };
}

/** The shape fields that are positions or sizes, in px. */
const GEOMETRY = ["x", "y", "width", "height", "cx", "cy", "rx", "ry"];
/** The points of a line. */
const ENDS = ["start", "end", "control"];

const wholePoint = (point: Point): Point => ({ ...point, x: Math.round(point.x), y: Math.round(point.y) });

function compactShape(shape: NoteShape): NoteShape {
  const out: Record<string, unknown> = { ...shape };
  for (const key of GEOMETRY) if (typeof out[key] === "number") out[key] = Math.round(out[key]);
  if (shape.type === "line") for (const key of ENDS) if (out[key]) out[key] = wholePoint(out[key] as Point);
  if (Array.isArray(out.points)) {
    const whole = (out.points as Point[]).map(wholePoint);
    // Only a pen path is simplified (a polygon's points are its corners), and not one with a pressure for each point.
    out.points = shape.type === "freehand" && !out.pressures ? simplifyPath(whole, 1) : whole;
  }
  return out as unknown as NoteShape;
}

const compactTarget = (target: NoteTarget): NoteTarget => {
  const { box } = target;
  return { ...target, box: { ...box, x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) } };
};

/** The notes with whole-pixel coordinates and 1 px freehand paths: the same v1 document, smaller. Notes of a newer kind are left as they are. */
export function compactForLink(doc: NotesDocument): NotesDocument {
  return {
    ...doc,
    notes: doc.notes.map((note) => {
      const { label, ...rest } = note;
      return {
        ...rest,
        target: compactTarget(note.target),
        ...(note.endTarget ? { endTarget: compactTarget(note.endTarget) } : {}),
        shapes: note.shapes.map(compactShape),
        // (The pin's offset is kept, in whole pixels.)
        ...(note.pin ? { pin: { dx: Math.round(note.pin.dx), dy: Math.round(note.pin.dy) } } : {}),
        // (So is the text's: whole pixels, and its size to two decimals.)
        ...compactLabel(label),
      };
    }),
  };
}

/** The text's place and size for a link: only what is not the default (a missing field is read as its default), nothing at all when none is. */
function compactLabel(label: NoteLabel | undefined): { label?: NoteLabel } {
  if (!label) return {};
  const dx = Math.round(label.dx);
  const dy = Math.round(label.dy);
  const scale = Math.round(label.scale * 100) / 100;
  const kept = { ...(dx !== 0 ? { dx } : {}), ...(dy !== 0 ? { dy } : {}), ...(scale !== 1 ? { scale } : {}) };
  // (Typed as a whole label: the file reader fills in what is missing, so the link need not carry it.)
  return Object.keys(kept).length > 0 ? { label: kept as NoteLabel } : {};
}

/**
 * Text to the link's payload: deflate-raw, then base64url without padding, in runs of 64 characters with a `/` between
 * them. The `/` says nothing: iPhones and Macs (Messages, Mail, Notes) take a text for a link only up to some 300 letters
 * and digits in a row, and would cut a longer payload off.
 */
export async function encodeLink(text: string): Promise<string> {
  const packed = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  let binary = "";
  for (const byte of packed) binary += String.fromCharCode(byte);
  const raw = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const runs: string[] = [];
  for (let at = 0; at < raw.length; at += LINK_RUN) runs.push(raw.slice(at, at + LINK_RUN));
  return runs.join("/");
}

/** A link's payload back to text, with or without the `/` (the first links have none). Throws on anything that is not one (bad characters, not deflate data). */
export async function decodeLink(payload: string): Promise<string> {
  // (The `/` goes first: after the next step a `/` is one of base64's own characters.)
  const clean = payload.replaceAll("/", "");
  if (!/^[A-Za-z0-9_-]+$/.test(clean)) throw new Error("invalid share payload");
  const bytes = Uint8Array.from(atob(clean.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
}
