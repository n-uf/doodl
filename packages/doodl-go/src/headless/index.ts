/**
 * @n-uf/doodl-go/headless
 *
 * The studio without its looks: hooks and pure functions. No JSX, no CSS, and nothing of a PDF package.
 */

export { applyArrangeAction, rotateSelection } from "./arrange";
export { getContainerTier, normalizeScaledDelta, useContainerTier } from "./container-tier";
export { downloadBlob, exportPage } from "./export-page";
export { useJsonDraft } from "./json-draft";
export { getMacroUndo } from "./macro-undo";
export type { MacroOptions, MacroUndo } from "./macro-undo";
export { createMarkIndex, getMarkTextCache, useMarkIndex } from "./mark-index";
export type { MarkTextCache } from "./mark-index";
export { FOLIO_DRAWING_INKS, FOLIO_MARKUP_TINTS, FOLIO_TOOL_SECTIONS, getDefaultToolStyle } from "./palette";
export { createEscapeStack, guardAriaDisabled, resolveRovingFocus, resolveStudioKey, rovingFocusStep, useStudioShortcuts } from "./shortcuts";
export type { EscapeLayer, EscapeStack, RovingItem, RovingStep, StudioCommand, StudioKeyContext, StudioShortcutsOptions } from "./shortcuts";
export { DEFAULT_MARKER_SETTINGS, StudioProvider, useStudioContext, useStudioController } from "./studio-controller";
export { sanitizeStylePatch, useToolProperties } from "./tool-properties";
export { STUDIO_BREAKPOINTS } from "./types";
export type {
  ArrangeAction,
  ContainerTier,
  DoodleGoMode,
  DoodleGoProps,
  DoodleGoRef,
  DoodleGoSlots,
  JsonDraft,
  MarkEntry,
  MarkerSetting,
  MarkGroup,
  MarkIndex,
  MarkIndexOptions,
  MarkText,
  MarkTextHydrator,
  PdfModeHandle,
  PdfWorkerStrategy,
  StudioController,
  StudioDocument,
  StudioDocumentChangeEvent,
  StudioDocumentInit,
  StudioExtraTab,
  StudioImportResult,
  StudioMarginsTab,
  StudioMenuItem,
  StudioOptions,
  StudioPalettePreset,
  StudioPdfAdapter,
  StudioPdfSlice,
  StudioPdfSource,
  StudioSlot,
  StudioSlotContext,
  StudioTheme,
  ToolProperties,
  ToolPropertyKind,
  ToolSection,
  ToolStylePatch,
  ToolStylePreset,
  UseMarkIndexOptions,
} from "./types";
