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
import { ADDON_FRAGMENT } from "./storage";

export const LINK_KEY = "#doodl=";

/** A link longer than this (the whole address) is refused: chat apps, mail clients and some servers cut or drop longer ones. */
export const MAX_LINK_CHARS = 8000;

/** Over this many characters a link is still made, and the message says how close it is to the limit. */
export const NEAR_LINK_CHARS = 6000;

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

/** Text to the link's payload: deflate-raw, then base64url without padding. */
export async function encodeLink(text: string): Promise<string> {
  const packed = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  let binary = "";
  for (const byte of packed) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A link's payload back to text. Throws on anything that is not one (bad characters, not deflate data). */
export async function decodeLink(payload: string): Promise<string> {
  const bytes = Uint8Array.from(atob(payload.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
}

/**
 * Take our fragment off the page's address and return its payload (undefined when there is none). Only `#doodl=…`
 * is removed, with `history.replaceState` and the current state: the path, the query and what comes before it in the
 * fragment (a hash route, `#/pricing`) stay. `history` is not patched.
 */
export function takeFragment(win: Window, key = LINK_KEY): string | undefined {
  const { href, hash } = win.location;
  const at = hash.lastIndexOf(key);
  if (at < 0) return undefined;
  try {
    // The current state is kept, except Next's `__NA` mark: Next's replaceState passes a state with it straight
    // through (it is Next's own call) and never learns of the new address, so a refresh, a revalidation or HMR puts
    // the old one (with our fragment) back. Without the mark Next adopts the address and keeps its own state.
    let state = win.history.state;
    if (state?.__NA) {
      state = { ...state };
      delete state.__NA;
    }
    win.history.replaceState(state, "", href.slice(0, href.length - hash.length) + hash.slice(0, at));
  } catch {
    // A sandboxed page may not change its address: the notes are still shown.
  }
  return hash.slice(at + key.length);
}

/**
 * A link made by an add-on: its name and its payload, read and left where they are. A site may have a fragment of its own
 * that looks like this, so only the add-on it names takes it off the address, when it is put on.
 */
export function readAddonFragment(win: Window): { name: string; payload: string } | undefined {
  const [, name, payload] = ADDON_FRAGMENT.exec(win.location.hash) ?? [];
  return name && payload ? { name, payload } : undefined;
}
