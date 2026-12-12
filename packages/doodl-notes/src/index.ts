// The format and the agent brief: also the `@n-uf/doodl-notes/format` entry, without the DOM code below.
export * from "./format";
export { DEFAULT_TOGGLE_KEY, mount, unmount } from "./overlay";
export type { MountOptions, NotesOverlay, OverlayState } from "./overlay";
export type { AddonButton, AddonHost, AddonMenuItem, AddonPanel, AddonPanelOptions, AddonPointer, NotesAddon, NotesChange, PagePlace } from "./addons";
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
