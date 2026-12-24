/**
 * The notes format: one JSON document that holds the notes drawn on one page.
 *
 * Versioned from day one, by the family convention for saved JSON: readers are
 * tolerant, writers are strict. `parseNotes` validates by itself (the core's
 * `importJSON` does not). It rejects only a document of another format, a
 * `version` or `shapeVersion` newer than this library knows (with a message
 * that says why), or a structurally impossible file. It ignores fields it does
 * not know and keeps them, so a file read and written again loses nothing.
 * Writers write only the latest version and only the values this format defines.
 *
 * Pure data and pure functions: no DOM, no storage, no network.
 */

import type { BaseShape } from "@n-uf/doodl";

/**
 * The format id, defined once. The libraries council may still rename it
 * before the first publish; everything else reads it from here.
 */
export const NOTES_FORMAT = "doodl.notes";

/** The format version this library writes, and the newest one it reads. */
export const NOTES_VERSION = 1;

/**
 * The version of the shape fields that `shapes` hold, written once at the top
 * level as `shapeVersion`.
 *
 * It is the format's own, and stays 1 with version 2 of the core: what the core
 * wants differently (an angle in radians) is converted where a mark is drawn
 * (`marks.ts`), so files, links and sessions with an older doodl-notes go on
 * working both ways.
 */
const SHAPE_VERSION = 1;

/** What a note is: marks drawn over the page, or highlighted text. */
export type NoteKind = "drawing" | "highlight";

/**
 * How a note is placed on the page.
 * - `document`: scrolls with the page (the default)
 * - `scroller`: the anchor sits inside a scrolling element
 * - `fixed`: the anchor has a fixed or sticky ancestor
 */
export type PlacementMode = "document" | "scroller" | "fixed";

/**
 * How well a note's anchor was found again on the page.
 * - `exact`: the selector matched and the fingerprint agrees
 * - `text`: found again by its quoted text
 * - `moved`: the selector matched but the content there has changed
 * - `lost`: not found (a note with no selector this library knows is `lost`)
 *
 * As the optional `status` of a note it is an export-time snapshot, "as
 * resolved at export time", for the brief and for agents:
 * - export paths (file, brief, link) write it; autosave does not;
 * - the overlay ignores it on import and resolves the anchor again;
 * - absent means "unchecked";
 * - `parseNotes` keeps it, so a file round-trips, and drops a value it does
 *   not know (the note then reads as "unchecked").
 */
export type NoteStatus = "exact" | "text" | "moved" | "lost";

const NOTE_STATUSES: readonly NoteStatus[] = ["exact", "text", "moved", "lost"];

export interface NoteBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NoteViewport {
  width: number;
  height: number;
  dpr: number;
  scrollY: number;
}

/** A W3C Web Annotation `CssSelector`. */
export interface CssSelector {
  type: "CssSelector";
  value: string;
}

/** A W3C Web Annotation `TextQuoteSelector`. */
export interface TextQuoteSelector {
  type: "TextQuoteSelector";
  exact: string;
  prefix?: string;
  suffix?: string;
}

/** The selector types this library writes and resolves. */
export type KnownSelector = CssSelector | TextQuoteSelector;

/**
 * A selector of a type this library does not know, for example a W3C
 * `XPathSelector` or `TextPositionSelector` written by a later doodl or another
 * tool. It is kept as read (so the file round-trips) and ignored in resolution.
 * Only `type` is required. Check `isKnownSelector` before reading anything else.
 */
export interface UnknownSelector {
  type: string;
  [field: string]: unknown;
}

/** What a note's target may hold when read: the known selectors and any others. Writers write only `KnownSelector`. */
export type NoteSelector = KnownSelector | UnknownSelector;

/** True for a selector this library can resolve. */
export function isKnownSelector(selector: NoteSelector): selector is KnownSelector {
  return selector.type === "CssSelector" || selector.type === "TextQuoteSelector";
}

/** Facts about the anchor element, kept for the agent brief. Never input values. */
export interface NoteElementFacts {
  tag: string;
  role?: string;
  /** Accessible name. */
  name?: string;
  /** A readable path, for example `main > section:nth-of-type(2) > a.cta`. */
  path?: string;
  /** Test attributes and other hooks, for example `data-testid`. */
  attributes?: Record<string, string>;
  classes?: string[];
  nearbyText?: string;
}

export interface NoteTarget {
  /** In file order. Resolution uses `knownSelectors(target)`; unknown types stay for the round trip. */
  selectors: NoteSelector[];
  /** A short hash of the anchor's first 64 characters of normalised text. */
  fingerprint: string;
  /** The anchor's rectangle in document px when the note was made. */
  box: NoteBox;
  element?: NoteElementFacts;
}

/** The selectors of a target that resolution may use, in file order. */
export function knownSelectors(target: Pick<NoteTarget, "selectors">): KnownSelector[] {
  return target.selectors.filter(isKnownSelector);
}

/**
 * The status a target gets from its selectors alone: `lost` when it has no
 * selector this library knows (none at all, or only unknown types), otherwise
 * `undefined`, meaning "try to resolve it". The anchor resolver calls this
 * first, then tries only `knownSelectors(target)`.
 */
export function statusFromSelectors(target: Pick<NoteTarget, "selectors">): "lost" | undefined {
  return knownSelectors(target).length === 0 ? "lost" : undefined;
}

/**
 * A shape as the format keeps it: an id, a type, a style, and the fields of its type (`rect`, `ellipse`, `line` and
 * `freehand` are drawn; one of another type is kept). Lengths are anchor px, and a `rotation` is in degrees.
 */
export type NoteShape = BaseShape;

export interface Note {
  id: string;
  kind: NoteKind;
  comment: string;
  createdAt: string;
  viewport: NoteViewport;
  mode: PlacementMode;
  target: NoteTarget;
  /**
   * For a drawing that reaches over several blocks of the page: the block under its bottom right corner, where `target`
   * is the one under its top left corner. The two corners then keep to their own blocks, so the drawing grows and shrinks
   * with what opens and closes between them. Where the corner is in this block follows from the shapes, which are in px of
   * `target` as always. Optional and additive: a note without one, and a reader that does not know it, place the drawing
   * by `target` alone, and a value that is not a target is dropped on reading.
   */
  endTarget?: NoteTarget;
  /** In anchor px (origin at the anchor box's top-left). Empty for highlights. */
  shapes: NoteShape[];
  /** The words under the marks, or the highlighted text. */
  words?: string;
  /**
   * An export-time snapshot of how well the anchor was found (see `NoteStatus`),
   * so the brief can show it. Written by the export paths (file, brief, link),
   * not by autosave. It is not a stored truth: the overlay ignores it on import
   * and resolves again. "unchecked" when absent.
   */
  status?: NoteStatus;
  /**
   * The colour of the marks and the badge, as `#rrggbb`. Optional: a note without one is red (`#e5484d`). A value that
   * is not `#rrggbb` is dropped on reading, so the note reads as red.
   */
  color?: string;
  /**
   * Where the person dragged the pin (the numbered badge), as an offset from where it sits by default (the mark's
   * top-left corner), in anchor px like the marks (the overlay scales it with them). Optional and additive: a note
   * without one has its pin at the default place, and a value that is not two finite numbers of sane size is dropped
   * on reading, so an older file or link, and one that was edited by hand, still loads. The overlay keeps the pin
   * within 48 px of the mark's box and on screen.
   */
  pin?: NotePin;
  /**
   * Where the note's comment is shown on the page, as text beside its mark (the dock's "Show note text"), and how big:
   * an offset from where the text sits by default (right of the mark, or below it when there is no room), in anchor px
   * like the marks, and a size factor for the 16 px font (1 is the default size). Optional and additive, read like
   * `pin`: a note without one has its text at the default place and size, a field that is not a sane number is
   * dropped on reading (a missing one reads as 0, 0 and 1), and an older file or link, or one edited by hand, still
   * loads. The overlay keeps the text within 48 px of the mark's box and on screen.
   */
  label?: NoteLabel;
}

/** The offset of a note's pin from its default place, in anchor px. */
export interface NotePin {
  dx: number;
  dy: number;
}

/** Where a note's text is and how big: the offset from its default place (anchor px) and the size factor of its font. */
export interface NoteLabel {
  dx: number;
  dy: number;
  scale: number;
}

/** The smallest and the largest size factor of a note's text. */
export const MIN_LABEL_SCALE = 0.5;
export const MAX_LABEL_SCALE = 8;

/** The largest offset read from a file: the overlay keeps a pin within 48 px of its mark, so anything far bigger is not from it. */
const MAX_PIN_OFFSET = 10_000;

/** A pin offset from a file: two finite numbers within `MAX_PIN_OFFSET`, else nothing (never an error). */
function readPin(value: unknown): NotePin | undefined {
  if (!isRecord(value)) return undefined;
  const { dx, dy } = value;
  const sane = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= MAX_PIN_OFFSET;
  return sane(dx) && sane(dy) ? { dx, dy } : undefined;
}

/**
 * A note's text placement from a file: each of `dx`, `dy` and `scale` that is a finite number of sane size is kept
 * (`scale` within `MIN_LABEL_SCALE` and `MAX_LABEL_SCALE`), the others read as 0, 0 and 1; a value with none of them
 * is dropped (never an error). Only these three fields are kept.
 */
function readLabel(value: unknown): NoteLabel | undefined {
  if (!isRecord(value)) return undefined;
  const { dx, dy, scale } = value;
  const offset = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= MAX_PIN_OFFSET;
  const size = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= MIN_LABEL_SCALE && n <= MAX_LABEL_SCALE;
  if (!offset(dx) && !offset(dy) && !size(scale)) return undefined;
  return { dx: offset(dx) ? dx : 0, dy: offset(dy) ? dy : 0, scale: size(scale) ? scale : 1 };
}

export interface NotesPage {
  /** The page URL without query string or fragment. */
  url: string;
  title?: string;
  exportedAt: string;
}

/**
 * A note this library cannot show: its `kind` or `mode` is a string it does not
 * know (a later doodl may add one). It is kept as read, so the file round-trips,
 * and is not drawn, resolved or listed in `notes`.
 */
export type UnsupportedNote = Record<string, unknown>;

export interface NotesDocument {
  format: typeof NOTES_FORMAT;
  version: number;
  /** The version of the core shapes in every note's `shapes`. A file without one reads as 1. */
  shapeVersion: number;
  page: NotesPage;
  notes: Note[];
  /**
   * Notes of an unknown `kind` or `mode`, in file order, set only when there are
   * any. `serializeNotes` writes them back into the file's `notes` array, after
   * the others. Never written by a writer of this library.
   */
  unsupported?: UnsupportedNote[];
}

/**
 * A note as a writer may build it: the selectors are only the types this
 * library defines (`KnownSelector`), so a writer cannot emit an unknown one.
 */
export type WriterNote = Omit<Note, "target"> & {
  target: Omit<NoteTarget, "selectors"> & { selectors: KnownSelector[] };
};

/** Thrown by `parseNotes` when the input is not a notes document this library can read. */
export class NotesFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotesFormatError";
  }
}

/**
 * Strip the query string, the fragment and any credentials from a page URL, so
 * a saved or shared notes file never carries tokens or personal data.
 * - Absolute URLs are parsed; `file:` URLs keep only the file name
 *   (`file:///…/name.html`), so local paths and user names never land in a file.
 * - Scheme-relative URLs (`//user:pw@host/p`) lose their user info too.
 * - Anything else is cut at the first `?` or `#`.
 */
export function cleanPageUrl(url: string): string {
  const trimmed = url.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "file:") {
      const name = parsed.pathname.split("/").pop() ?? "";
      return `file:///…/${name}`;
    }
    parsed.search = "";
    parsed.hash = "";
    parsed.username = "";
    parsed.password = "";
    return parsed.href;
  } catch {
    // Not absolute.
  }
  if (trimmed.startsWith("//")) {
    try {
      const parsed = new URL(`https:${trimmed}`);
      return `//${parsed.host}${parsed.pathname}`;
    } catch {
      // Not a parseable host: fall through to the plain cut.
    }
  }
  const cut = trimmed.search(/[?#]/);
  return cut === -1 ? trimmed : trimmed.slice(0, cut);
}

/** A file string made safe to put in an error message: quoted and cut short. */
function clip(text: string, max = 60): string {
  const quoted = JSON.stringify(text);
  return quoted.length <= max ? quoted : `${quoted.slice(0, max)}…"`;
}

/**
 * Bring an older notes document up to `NOTES_VERSION`. Version 1 is the only
 * version, so this passes the document through; it exists so the parser has
 * one place to route older versions when a version 2 arrives.
 */
export function migrate(raw: Record<string, unknown>): Record<string, unknown> {
  return raw;
}

/** Make an empty notes document for a page. */
export function createNotesDocument(
  page: { url: string; title?: string; exportedAt?: string },
  notes: WriterNote[] = [],
): NotesDocument {
  return {
    format: NOTES_FORMAT,
    version: NOTES_VERSION,
    shapeVersion: SHAPE_VERSION,
    page: {
      url: cleanPageUrl(page.url),
      ...(page.title !== undefined ? { title: page.title } : {}),
      exportedAt: page.exportedAt ?? new Date().toISOString(),
    },
    notes,
  };
}

/**
 * Write a notes document as JSON. The page URL is cleaned on the way out, and
 * the envelope is always the latest: `format`, `version` and `shapeVersion`
 * come first, whatever the document object held. Notes this library cannot
 * show (`unsupported`) go back into `notes`, after the others.
 */
export function serializeNotes(doc: NotesDocument, space: number | undefined = 2): string {
  const { format: _format, version: _version, shapeVersion: _shapeVersion, unsupported, ...rest } = doc;
  const clean = {
    format: NOTES_FORMAT,
    version: NOTES_VERSION,
    shapeVersion: SHAPE_VERSION,
    ...rest,
    page: { ...doc.page, url: cleanPageUrl(doc.page.url) },
    notes: [...doc.notes, ...(unsupported ?? [])],
  };
  return JSON.stringify(clean, null, space);
}

/**
 * Read and validate a notes document from JSON text or an already parsed value.
 * Throws `NotesFormatError` with a message that names the problem.
 */
export function parseNotes(input: unknown): NotesDocument {
  let value = input;
  if (typeof input === "string") {
    try {
      value = JSON.parse(input);
    } catch {
      throw new NotesFormatError("Not a notes file: the text is not valid JSON.");
    }
  }
  if (!isRecord(value)) {
    throw new NotesFormatError("Not a notes file: expected a JSON object.");
  }

  if (value.format !== NOTES_FORMAT) {
    const found = typeof value.format === "string" ? clip(value.format) : "none";
    throw new NotesFormatError(`Not a doodl notes file: expected format "${NOTES_FORMAT}", found ${found}.`);
  }

  const version = value.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    throw new NotesFormatError("Invalid notes file: version must be a whole number of 1 or more.");
  }
  if (version > NOTES_VERSION) {
    throw new NotesFormatError(
      `This notes file is version ${version}, but this library reads versions up to ${NOTES_VERSION}. Update the library to open it.`,
    );
  }

  // A file without `shapeVersion` reads as 1 (the convention's `shapeVersion ?? 1`); a null is not "without".
  const shapeVersion = value.shapeVersion === undefined ? 1 : value.shapeVersion;
  if (typeof shapeVersion !== "number" || !Number.isInteger(shapeVersion) || shapeVersion < 1) {
    throw new NotesFormatError("Invalid notes file: shapeVersion must be a whole number of 1 or more.");
  }
  if (shapeVersion > SHAPE_VERSION) {
    throw new NotesFormatError(
      `This notes file was made by a newer doodl: its drawings are shape version ${shapeVersion}, but this library reads shape versions up to ${SHAPE_VERSION}. Update the library to open it.`,
    );
  }

  // One pass, no recursion, before anything walks the value: a deeply nested
  // array or object would parse and then overflow the stack in a later walk
  // (serialize, brief).
  checkNesting(value);

  const current = migrate(value);
  return bringShapesCurrent(validateDocument(current, shapeVersion));
}

/**
 * The deepest nesting a notes file may have, in levels of arrays and objects.
 * A real file is about 8 deep (document, notes, note, target, element, and a
 * shape's points); 64 leaves room for a core shape that grows.
 */
const MAX_NESTING = 64;

/** Reject a value nested deeper than `MAX_NESTING`. Walks with an explicit stack, so the check itself cannot overflow. */
function checkNesting(root: unknown): void {
  const stack: Array<[unknown, number]> = [[root, 1]];
  const seen = new Set<object>();
  while (stack.length > 0) {
    const [value, depth] = stack.pop() as [unknown, number];
    if (typeof value !== "object" || value === null || seen.has(value)) continue;
    if (depth > MAX_NESTING) throw new NotesFormatError("Invalid notes file: nested too deeply");
    seen.add(value);
    for (const child of Object.values(value)) stack.push([child, depth + 1]);
  }
}

/**
 * The seam for a second shape version of this format. `validateDocument` keeps
 * the file's own `shapeVersion`; this is the one place that sets it to the
 * current value, because it is where the shapes become current. Today the only
 * shape version is 1, so there is nothing to migrate and it only stamps.
 */
function bringShapesCurrent(doc: NotesDocument): NotesDocument {
  return { ...doc, shapeVersion: SHAPE_VERSION };
}

// ── Validation ──────────────────────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(path: string, expectation: string): never {
  throw new NotesFormatError(`Invalid notes file: ${path} ${expectation}.`);
}

function requireRecord(value: unknown, path: string): Record<string, unknown> {
  if (!isRecord(value)) fail(path, "must be an object");
  return value;
}

function requireString(value: unknown, path: string): string {
  if (typeof value !== "string") fail(path, "must be a string");
  return value;
}

function optionalString(value: unknown, path: string): string | undefined {
  return value === undefined ? undefined : requireString(value, path);
}

function requireNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(path, "must be a finite number");
  return value;
}

function requireOneOf<T extends string>(value: unknown, allowed: readonly T[], path: string): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    fail(path, `must be one of ${allowed.map((a) => `"${a}"`).join(", ")}`);
  }
  return value as T;
}

function requireArray(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) fail(path, "must be an array");
  return value;
}

/**
 * The field names this library defines on each object it builds, one list per
 * interface. `extras` keeps every other field. A test checks each list against
 * a fully populated object of its interface, so adding a field to an interface
 * without adding it here fails the build or the test.
 *
 * @internal Not part of the public API (not exported from the package index).
 */
export const FORMAT_KEYS = {
  document: ["format", "version", "shapeVersion", "page", "notes", "unsupported"],
  page: ["url", "title", "exportedAt"],
  note: ["id", "kind", "comment", "createdAt", "viewport", "mode", "target", "endTarget", "shapes", "words", "status", "color", "pin", "label"],
  viewport: ["width", "height", "dpr", "scrollY"],
  target: ["selectors", "fingerprint", "box", "element"],
  box: ["x", "y", "width", "height"],
  element: ["tag", "role", "name", "path", "attributes", "classes", "nearbyText"],
  cssSelector: ["type", "value"],
  textQuoteSelector: ["type", "exact", "prefix", "suffix"],
} as const satisfies Record<string, readonly string[]>;

/** Keys that can never be format fields, and that would act on the prototype if a later copy assigned them. */
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

/**
 * The fields of `raw` that this library does not define, to be written back
 * with the ones it does, so a file read and written again loses nothing (the
 * convention's "readers keep unknown fields"). `__proto__`, `constructor` and
 * `prototype` are left out: they are never format fields.
 */
function extras(raw: Record<string, unknown>, known: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(raw).filter(([key]) => !known.includes(key) && !FORBIDDEN_KEYS.has(key)));
}

/** The numbers `keys` of a record, in that order, each a finite number. */
function numbers<K extends string>(raw: Record<string, unknown>, path: string, keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((key) => [key, requireNumber(raw[key], `${path}.${key}`)])) as Record<K, number>;
}

function validateBox(value: unknown, path: string): NoteBox {
  const raw = requireRecord(value, path);
  const box = numbers(raw, path, FORMAT_KEYS.box);
  for (const key of ["width", "height"] as const) if (box[key] < 0) fail(`${path}.${key}`, "must not be negative");
  return { ...box, ...extras(raw, FORMAT_KEYS.box) };
}

function validateViewport(value: unknown, path: string): NoteViewport {
  const raw = requireRecord(value, path);
  const viewport = numbers(raw, path, FORMAT_KEYS.viewport);
  for (const key of ["width", "height", "dpr"] as const) if (viewport[key] <= 0) fail(`${path}.${key}`, "must be above 0");
  return { ...viewport, ...extras(raw, FORMAT_KEYS.viewport) };
}

function validateSelector(value: unknown, path: string): NoteSelector {
  const raw = requireRecord(value, path);
  const type = raw.type;
  // The known types are still strict about their own fields: a `CssSelector`
  // without a string `value` is rejected.
  if (type === "CssSelector") {
    return { type, value: requireString(raw.value, `${path}.value`), ...extras(raw, FORMAT_KEYS.cssSelector) };
  }
  if (type === "TextQuoteSelector") {
    const selector: TextQuoteSelector = { type, exact: requireString(raw.exact, `${path}.exact`) };
    for (const key of ["prefix", "suffix"] as const) {
      const text = optionalString(raw[key], `${path}.${key}`);
      if (text !== undefined) selector[key] = text;
    }
    return { ...selector, ...extras(raw, FORMAT_KEYS.textQuoteSelector) };
  }
  // Tolerant on purpose: a selector type this library does not know is kept as
  // read and ignored in resolution (`knownSelectors`). A later doodl or another
  // tool may write a W3C selector type, and an additive change must not make
  // older readers reject the whole file. Only `type` is required.
  return { type: requireString(type, `${path}.type`), ...extras(raw, ["type"]) };
}

function validateElementFacts(value: unknown, path: string): NoteElementFacts {
  const raw = requireRecord(value, path);
  const facts: NoteElementFacts = { tag: requireString(raw.tag, `${path}.tag`) };
  for (const key of ["role", "name", "path", "nearbyText"] as const) {
    const text = optionalString(raw[key], `${path}.${key}`);
    if (text !== undefined) facts[key] = text;
  }
  if (raw.attributes !== undefined) {
    const attrs = requireRecord(raw.attributes, `${path}.attributes`);
    facts.attributes = {};
    for (const [key, attr] of Object.entries(attrs)) {
      facts.attributes[key] = requireString(attr, `${path}.attributes[${clip(key)}]`);
    }
  }
  if (raw.classes !== undefined) {
    facts.classes = requireArray(raw.classes, `${path}.classes`).map((c, i) =>
      requireString(c, `${path}.classes[${i}]`),
    );
  }
  return {
    ...facts,
    ...extras(raw, FORMAT_KEYS.element),
  };
}

function validateTarget(value: unknown, path: string): NoteTarget {
  const raw = requireRecord(value, path);
  const target: NoteTarget = {
    selectors: requireArray(raw.selectors, `${path}.selectors`).map((s, i) =>
      validateSelector(s, `${path}.selectors[${i}]`),
    ),
    fingerprint: requireString(raw.fingerprint, `${path}.fingerprint`),
    box: validateBox(raw.box, `${path}.box`),
  };
  if (raw.element !== undefined) target.element = validateElementFacts(raw.element, `${path}.element`);
  return { ...target, ...extras(raw, FORMAT_KEYS.target) };
}

/** The second target of a drawing: one that does not read is dropped (never an error), and the note is placed by its first. */
function readEndTarget(value: unknown): NoteTarget | undefined {
  try {
    return validateTarget(value, "endTarget");
  } catch {
    return undefined;
  }
}

function validateShape(value: unknown, path: string): NoteShape {
  const raw = requireRecord(value, path);
  requireString(raw.id, `${path}.id`);
  requireString(raw.type, `${path}.type`);
  requireRecord(raw.style, `${path}.style`);
  // The shape's own fields are read where it is drawn (`marks.ts`): pass them through.
  return raw as unknown as NoteShape;
}

function validateNote(value: unknown, path: string): Note {
  const raw = requireRecord(value, path);
  const note: Note = {
    id: requireString(raw.id, `${path}.id`),
    kind: requireOneOf(raw.kind, NOTE_KINDS, `${path}.kind`),
    comment: requireString(raw.comment, `${path}.comment`),
    createdAt: requireString(raw.createdAt, `${path}.createdAt`),
    viewport: validateViewport(raw.viewport, `${path}.viewport`),
    mode: requireOneOf(raw.mode, NOTE_MODES, `${path}.mode`),
    target: validateTarget(raw.target, `${path}.target`),
    shapes: requireArray(raw.shapes, `${path}.shapes`).map((s, i) => validateShape(s, `${path}.shapes[${i}]`)),
  };
  // (Only a drawing has two corners to hold.)
  const endTarget = note.kind === "drawing" ? readEndTarget(raw.endTarget) : undefined;
  if (endTarget) note.endTarget = endTarget;
  const words = optionalString(raw.words, `${path}.words`);
  if (words !== undefined) note.words = words;
  // `status` is only a snapshot from export time, so a value this library does
  // not know (a later doodl may add one) reads as "unchecked" instead of
  // making the file unreadable.
  const status = optionalString(raw.status, `${path}.status`);
  if (status !== undefined && (NOTE_STATUSES as readonly string[]).includes(status)) {
    note.status = status as NoteStatus;
  }
  // The colour goes into styles, so only `#rrggbb` is kept; anything else reads as the default, like `status`.
  if (typeof raw.color === "string" && /^#[0-9a-f]{6}$/i.test(raw.color)) note.color = raw.color;
  // The pin's offset is cosmetic: a value that is not two sane numbers is dropped, and the pin sits at its default place.
  const pin = readPin(raw.pin);
  if (pin) note.pin = pin;
  // So is the text's: bad fields are dropped, and a note without a usable one has its text at the default place and size.
  const label = readLabel(raw.label);
  if (label) note.label = label;
  return { ...note, ...extras(raw, FORMAT_KEYS.note) };
}

const NOTE_KINDS = ["drawing", "highlight"] as const;
const NOTE_MODES = ["document", "scroller", "fixed"] as const;

/**
 * True when the note's `kind` or `mode` is a string this library does not know.
 * A value that is not a string at all is still a structural error, left for
 * `validateNote` to reject.
 */
function isUnsupportedNote(raw: Record<string, unknown>): boolean {
  const unknownString = (value: unknown, allowed: readonly string[]): boolean =>
    typeof value === "string" && !allowed.includes(value);
  return unknownString(raw.kind, NOTE_KINDS) || unknownString(raw.mode, NOTE_MODES);
}

function validateDocument(raw: Record<string, unknown>, shapeVersion: number): NotesDocument {
  const page = requireRecord(raw.page, "page");
  const title = optionalString(page.title, "page.title");

  const notes: Note[] = [];
  const unsupported: UnsupportedNote[] = [];
  requireArray(raw.notes, "notes").forEach((value, i) => {
    const path = `notes[${i}]`;
    const note = requireRecord(value, path);
    if (isUnsupportedNote(note)) {
      // Kept as read, not drawn: a later doodl may add a kind or a mode.
      // It still needs an id and a string kind and mode, to be listed and counted.
      requireString(note.id, `${path}.id`);
      requireString(note.kind, `${path}.kind`);
      requireString(note.mode, `${path}.mode`);
      unsupported.push(extras(note, []));
    } else {
      notes.push(validateNote(note, path));
    }
  });

  const doc: NotesDocument = {
    format: NOTES_FORMAT,
    version: NOTES_VERSION,
    // The file's own value; `bringShapesCurrent` (called by `parseNotes`) brings it to the current one.
    shapeVersion,
    page: {
      url: cleanPageUrl(requireString(page.url, "page.url")),
      ...(title !== undefined ? { title } : {}),
      exportedAt: requireString(page.exportedAt, "page.exportedAt"),
      ...extras(page, FORMAT_KEYS.page),
    },
    notes,
    ...(unsupported.length > 0 ? { unsupported } : {}),
    ...extras(raw, FORMAT_KEYS.document),
  };

  const seen = new Set<string>();
  doc.notes.forEach((note, i) => {
    if (seen.has(note.id)) fail(`notes[${i}].id`, `${clip(note.id)} is used by more than one note`);
    seen.add(note.id);
  });
  return doc;
}
