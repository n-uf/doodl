/**
 * `@n-uf/doodl-notes/format`: read, write and migrate the notes JSON, and
 * build the agent brief. No DOM, no storage and no overlay, and nothing of
 * the core at runtime (only its shape types), so a Node tool, a test helper or
 * a coding agent's own script can read notes without a browser.
 *
 * Keep this file free of imports from `./overlay`, `./layer`, `./anchor` and
 * the other browser modules: `src/__tests__/format-entry.test.ts` checks it.
 */

export {
  NOTES_FORMAT,
  NOTES_VERSION,
  NotesFormatError,
  cleanPageUrl,
  createNotesDocument,
  isKnownSelector,
  knownSelectors,
  migrate,
  parseNotes,
  serializeNotes,
} from "./notes";
export { buildAgentBrief } from "./agent-brief";
export type {
  CssSelector,
  KnownSelector,
  Note,
  NoteBox,
  NoteElementFacts,
  NoteKind,
  NoteLabel,
  NotePin,
  NoteSelector,
  NoteStatus,
  NoteTarget,
  NoteViewport,
  NotesDocument,
  NotesPage,
  PlacementMode,
  TextQuoteSelector,
  UnknownSelector,
  UnsupportedNote,
  WriterNote,
} from "./notes";
