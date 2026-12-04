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
export { DEFAULT_TOGGLE_KEY, mount, unmount } from "./overlay";
export type { MountOptions, NotesOverlay, OverlayState } from "./overlay";
export { createTarget, cssSelectorFor, findAnchorElement, resolveTarget, resolveTargets } from "./anchor";
export type { AnchorOptions, IgnoreOption, ResolveOptions, ResolvedTarget } from "./anchor";
export {
  MAX_SCALE,
  MIN_SCALE,
  VIEWPORT_BREAKPOINT,
  anchorScale,
  anchorToViewport,
  clampScale,
  crossesBreakpoint,
  viewportToAnchor,
} from "./project";
export type { AnchorRect, Point } from "./project";
export type {
  CssSelector,
  KnownSelector,
  Note,
  NoteBox,
  NoteElementFacts,
  NoteKind,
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
