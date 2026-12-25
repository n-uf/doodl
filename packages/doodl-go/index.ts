/**
 * @n-uf/doodl-go
 *
 * The studio, ready-made. Its styles are `@n-uf/doodl-go/styles.css`; the PDF mode is `@n-uf/doodl-go/pdf`. Its hooks are
 * in `./headless` and its parts in `./blocks`, for a layout of your own.
 */

export { DoodleGo } from "./src/doodle-go";
export { StudioProvider, useStudioContext } from "./src/headless/studio-controller";
export { STUDIO_BREAKPOINTS } from "./src/headless/types";
export type {
  ArrangeAction,
  ContainerTier,
  DoodleGoMode,
  DoodleGoProps,
  DoodleGoRef,
  DoodleGoSlots,
  MarkEntry,
  MarkGroup,
  MarkIndex,
  PdfModeHandle,
  PdfWorkerStrategy,
  StudioController,
  StudioDocument,
  StudioDocumentChangeEvent,
  StudioExtraTab,
  StudioImportResult,
  StudioMarginsTab,
  StudioMenuItem,
  StudioPalettePreset,
  StudioPdfAdapter,
  StudioPdfSlice,
  StudioPdfSource,
  StudioSlot,
  StudioSlotContext,
  StudioTheme,
  ToolProperties,
  ToolPropertyKind,
  ToolStylePatch,
} from "./src/headless/types";
