/**
 * The text highlighter of one page view: the text-highlight tools (`"text-highlight"` and
 * `"text-unhighlight"`). It selects text in the view's text layer and makes, merges and
 * erases highlights. A view without one shows, hits, moves and saves highlights all the
 * same; it only cannot make them from text.
 *
 * Nothing but `parts.ts` and the `createPageView` factory may import it as a value: what
 * reaches it carries about 5 kB.
 *
 * Internal: not exported from the package (its part is `textHighlighter()`).
 */

import type { DocumentCore } from "./document/document-core";
import type { DocShape, PageId } from "./document/types";
import { SelectionDriver, type SelectionDriverOptions } from "./drivers/selection-driver";
import { extractWordsFromBounds } from "./shapes/common/utils/text-intersection";
import {
  createTextHighlightShape,
  DEFAULT_TEXT_HIGHLIGHT_STYLE,
  mergeWithExistingHighlights,
  subtractFromExistingHighlights,
  type MergeWithExistingResult,
  type TextHighlightShape,
} from "./shapes/text-highlight";
import { selectsText } from "./tools";
import type { Bounds, DrawShape } from "./types";
import type { View } from "./view";

export interface TextHighlighterOptions {
  /** Merge overlapping text highlight rects (default: true) */
  mergeHighlights?: boolean;
  /** Selection driver options (touch and pen follow the view's) */
  selectionOptions?: Omit<SelectionDriverOptions, "scale" | "touch">;
}

/** What the highlighter knows of its view. */
export interface HighlighterHost {
  readonly document: DocumentCore;
  readonly pageId: PageId;
  readonly canvas: HTMLCanvasElement;
  readonly view: View;
  readonly touch: boolean;
  /** The cursor of the active tool */
  cursor: () => string;
  /** Show a preview on the page, or clear the one shown last */
  preview: (shape: DrawShape | null) => void;
}

export interface TextHighlighter {
  /** The text layer changed (null: there is none) */
  setLayer(layer: HTMLElement | null): void;
  /** The tool, `readOnly` or the scale changed */
  update(): void;
  /** The live preview of a text selection (rects in page units), or none */
  preview(rects: Bounds[] | null): void;
  /** A finished text selection, with the current tool */
  apply(rects: Bounds[], text: string): void;
  /** A new highlight merged with the ones it overlaps, as `mergeHighlights` says */
  merge(shape: TextHighlightShape): MergeWithExistingResult;
}

/** Makes a view's highlighter; holds settings only, so one can serve several views. */
export type MakeHighlighter = (host: HighlighterHost) => TextHighlighter;

export function makeTextHighlighter(options: TextHighlighterOptions = {}): MakeHighlighter {
  const { mergeHighlights = true, selectionOptions } = options;
  return ({ document: doc, pageId, canvas, view, touch, cursor, preview: show }) => {
    let layer: HTMLElement | null = null;
    let driver: SelectionDriver | null = null;

    const highlights = (): TextHighlightShape[] =>
      doc
        .getPageShapes(pageId)
        .filter((s): s is DocShape & TextHighlightShape => s.type === "text-highlight");

    /** The driver runs for the text-highlight tools while the document is editable. */
    const update = (): void => {
      driver?.setScale(view.scale);
      if (selectsText(doc.tool) && !doc.readOnly) {
        driver?.setCursor(cursor());
        driver?.enable();
      } else driver?.disable();
    };

    const preview = (rects: Bounds[] | null): void => {
      if (!rects || rects.length === 0) return show(null);
      const { fill, fillOpacity } = DEFAULT_TEXT_HIGHLIGHT_STYLE;
      show({
        id: "preview-text-highlight",
        type: "text-highlight",
        rects,
        text: "",
        style: {
          ...DEFAULT_TEXT_HIGHLIGHT_STYLE,
          fill: doc.tool === "text-unhighlight" ? "#ff6b6b" : (fill ?? "#FFEB3B"),
          fillOpacity: (fillOpacity ?? 0.4) * 0.7,
        },
      } as DrawShape);
    };

    const merge = (shape: TextHighlightShape): MergeWithExistingResult => {
      const existing = mergeHighlights ? highlights() : [];
      return existing.length > 0
        ? mergeWithExistingHighlights(shape, existing)
        : { shape, mergedIds: [] };
    };

    /**
     * One undoable transaction: `"text-unhighlight"` erases the rects from this page's
     * highlights, any other tool adds a highlight (merged with the ones it overlaps).
     * Inside a `doc.transact` the change joins that transaction. (The text rules of a
     * merge or an erase are develop's as they are; the ruled ones are engine stage 7.)
     */
    const apply = (rects: Bounds[], text: string): void => {
      if (rects.length === 0 || doc.readOnly) return;
      if (doc.tool === "text-unhighlight") {
        const existing = highlights();
        if (existing.length === 0) return;
        // Each piece left reads the whole words its rects still cover.
        const from = layer;
        const result = subtractFromExistingHighlights(rects, existing, {
          textOf: from
            ? (r) => extractWordsFromBounds(from, r, view.scale, undefined, true)
            : undefined,
        });
        if (
          result.removedIds.length === 0 &&
          result.modifiedShapes.length === 0 &&
          result.splitShapes.length === 0
        ) {
          return;
        }
        doc.transact(
          "Erase",
          (tx) => {
            for (const id of result.removedIds) tx.remove(id, pageId);
            for (const s of result.modifiedShapes) tx.update(s, pageId);
            for (const s of result.splitShapes) tx.add(pageId, s);
          },
          { origin: "user" }
        );
        return;
      }
      const { shape, mergedIds } = merge(
        createTextHighlightShape(rects, text, DEFAULT_TEXT_HIGHLIGHT_STYLE)
      );
      doc.transact(
        "Highlight",
        (tx) => {
          for (const id of mergedIds) tx.remove(id, pageId);
          tx.add(pageId, shape);
        },
        { origin: "user" }
      );
    };

    return {
      setLayer(next) {
        driver?.destroy();
        driver = null;
        layer = next;
        if (!next) return;
        driver = new SelectionDriver(
          canvas,
          next,
          {
            onSelectionChange: preview,
            onSelectionEnd: (rects, text) => {
              preview(null);
              apply(rects, text);
            },
            onSelectionCancel: () => preview(null),
          },
          { scale: view.scale, mergeHighlights, ...selectionOptions, touch }
        );
        update();
      },
      update,
      preview,
      apply,
      merge,
    };
  };
}
