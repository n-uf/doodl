/**
 * The document the components here work on when you give them none: the seven built-in shapes, all of the
 * tools, undo and the animations that show where a shape is.
 */

import {
  createDocument,
  createSchema,
  selectTool,
  type DocumentOptions,
  type DocumentPlugin,
  type DoodlDocument,
  type InferShape,
  type PageId,
  type BaseShape,
  type PageSnapshot,
} from "@n-uf/doodl";
import { effectsPlugin, type EffectsOptions } from "@n-uf/doodl/effects";
import { createHistory, type HistoryOptions } from "@n-uf/doodl/history";
import { standardShapes, standardTools } from "@n-uf/doodl/shapes";
import { textEraseTool, textMarkupTool } from "@n-uf/doodl/text-layer";

/** The seven built-in shapes. */
export const annotationSchema = /* @__PURE__ */ createSchema(standardShapes);

/** Any of the built-in shapes. */
export type AnnotationShape = InferShape<typeof annotationSchema>;

/** The tools of `createAnnotationTools`. */
export type AnnotationToolId =
  | "select"
  | "rect"
  | "ellipse"
  | "line"
  | "arrow"
  | "freehand"
  | "highlighter"
  | "polygon"
  | "text"
  | "eraser"
  | "text-highlight"
  | "text-underline"
  | "text-strikeout"
  | "text-squiggly"
  | "text-erase";

type AnnotationTools = NonNullable<DocumentOptions["tools"]>;

export interface AnnotationToolsOptions {
  /**
   * What the highlighter and the text markup tools draw in. `"tool"` (default): their own colours, a yellow
   * marker for highlights. `"document"`: the document's style, as every other tool, for a host with a colour
   * picker that sets the style per tool.
   */
  readonly colors?: "tool" | "document";
}

/** Every built-in tool, the select tool first. Make them anew for each document. */
export function createAnnotationTools({ colors = "tool" }: AnnotationToolsOptions = {}): AnnotationTools {
  const tools: AnnotationTools = [
    selectTool(),
    ...standardTools,
    textMarkupTool({ kind: "highlight" }),
    textMarkupTool({ kind: "underline" }),
    textMarkupTool({ kind: "strikeout" }),
    textMarkupTool({ kind: "squiggly" }),
    textEraseTool(),
  ];
  return colors === "tool" ? tools : tools.map((tool) => ({ ...tool, styleOverride: undefined }));
}

/**
 * Who made a transaction that only brings the document to what a component's `shapes` prop says. The
 * component does not report it, and undo does not hold it.
 */
export const PROPS_ORIGIN = "props";

type HistoryPlugin = Exclude<DocumentOptions["history"], false | undefined>;

/** Undo that passes over what came in by props: a drawing that was loaded is not taken away again by Ctrl+Z. */
function annotationHistory(options: HistoryOptions): HistoryPlugin {
  const plugin = createHistory(options);
  return {
    name: "history",
    attach(doc) {
      const handle = plugin.attach(doc);
      const { history } = handle;
      return {
        ...handle,
        history: history && {
          ...history,
          record(transaction) {
            if (transaction.origin !== PROPS_ORIGIN) history.record(transaction);
          },
        },
      };
    },
  };
}

export interface AnnotationDocumentOptions extends Omit<DocumentOptions<AnnotationShape>, "schema" | "history" | "plugins"> {
  /** Options of the undo (default: one stack for the document), or `false` for a host that keeps its own. */
  readonly history?: HistoryOptions | false;
  /** Options of the animations `doc.locate(id, { ping: true })` plays, or `false` for none. */
  readonly effects?: EffectsOptions | false;
  /** More plugins. */
  readonly plugins?: readonly DocumentPlugin[];
  /** For the default `tools`: see `AnnotationToolsOptions`. */
  readonly toolColors?: AnnotationToolsOptions["colors"];
}

/** A document with everything the components here can show. `createDocument` of `@n-uf/doodl` makes a smaller one. */
export function createAnnotationDocument({
  history = {},
  effects = {},
  plugins = [],
  toolColors,
  tools = createAnnotationTools({ colors: toolColors }),
  ...rest
}: AnnotationDocumentOptions = {}): DoodlDocument<AnnotationShape> {
  return createDocument({
    ...rest,
    schema: annotationSchema,
    tools,
    history: history && annotationHistory(history),
    plugins: effects ? [effectsPlugin(effects), ...plugins] : plugins,
  });
}

/**
 * Makes a page hold exactly `shapes`, in that order. What is there already stays the same object, so a list
 * that says what the page says changes nothing and tells nobody.
 *
 * It is a transaction of the origin `"props"` unless you name another. A document of `createAnnotationDocument` keeps
 * that one out of its undo; in any other it is a step like every other change of a host.
 */
export function setPageShapes<TShape extends BaseShape>(
  doc: DoodlDocument<TShape>,
  pageId: PageId,
  shapes: PageSnapshot<TShape>,
  { origin = PROPS_ORIGIN }: { readonly origin?: string } = {}
): void {
  const now = doc.getPageSnapshot(pageId);
  if (now === shapes || (now.length === shapes.length && now.every((shape, i) => shape === shapes[i]))) return;
  doc.transact(
    "Set shapes",
    (tx) => {
      const ids = new Set(shapes.map(({ id }) => id));
      for (const { id } of now) if (!ids.has(id)) tx.remove(id);
      for (const shape of shapes) {
        const page = doc.getPageOf(shape.id);
        if (page !== undefined && page !== pageId) tx.remove(shape.id);
        tx.add(pageId, shape);
      }
      tx.reorder([...ids], null);
    },
    { origin }
  );
}
