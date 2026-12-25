/** Which controls a tool or a mark has, and what they change: the selected marks, or what the tool draws next. */
import { resolveBehavior, type BaseShape, type DoodlDocument, type ShapeStyle, type TextStyle } from "@n-uf/doodl";
import { useDocument, type AnnotationShape, type AnnotationToolId } from "@n-uf/doodl-react";
import type { TextShape } from "@n-uf/doodl/shapes";
import { useMemo } from "react";
import { getShapeKind } from "../internal/shape-kind";
import type { StudioController, ToolProperties, ToolPropertyKind, ToolStylePatch, ToolStylePreset } from "./types";

type Doc = DoodlDocument<AnnotationShape>;

const FONT_FIELDS = ["fontFamily", "fontSize", "fontWeight", "fontStyle", "textAlign"] as const;
const PEN: readonly ToolPropertyKind[] = ["stroke", "strokeWidth"];
const TINT: readonly ToolPropertyKind[] = ["fill", "fillOpacity"];

/** The controls of a kind of shape, or of a tool: those that draw have the name of what they draw. */
function propertiesOf(kind: string): readonly ToolPropertyKind[] {
  switch (kind) {
    case "rect":
    case "ellipse":
    case "polygon":
      return [...TINT, ...PEN];
    case "line":
    case "arrow":
    case "freehand":
    case "text-underline":
    case "text-strikeout":
    case "text-squiggly":
      return PEN;
    // (a marker fills what it goes around, and has no line)
    case "highlighter":
      return TINT;
    case "text-highlight":
      return [...TINT, "markerLook"];
    case "text":
      return [...TINT, "fontFamily", "fontSize"];
    default:
      return [];
  }
}

const kindOf = (shape: AnnotationShape): string => (shape.type === "freehand" && shape.closed ? "highlighter" : getShapeKind(shape));

const isPainted = (color: string | undefined): boolean => !!color && color !== "none";
const isStroked = ({ stroke, strokeWidth = 2 }: ShapeStyle): boolean => isPainted(stroke) && strokeWidth > 0;

/** Whether a shape of a kind shows with a style. A closed shape needs a fill or a stroke; a line shows by its stroke alone, a marker by its fill. */
function isVisible(style: ShapeStyle, kind: string): boolean {
  const properties = propertiesOf(kind);
  return !properties.length || (properties.includes("fill") && isPainted(style.fill)) || (properties.includes("stroke") && isStroked(style));
}

/** `patch` without what would leave a shape that no one can see: no fill, and no stroke or one without a width. */
export function sanitizeStylePatch<TPatch extends ShapeStyle>(current: ShapeStyle, patch: TPatch, shapeKind: string): TPatch {
  if (isVisible({ ...current, ...patch }, shapeKind)) return patch;
  const { fill, stroke, strokeWidth, ...rest } = patch;
  // First the fill comes back, then the stroke: what else the patch says stays.
  const withStroke = { ...rest, ...("stroke" in patch && { stroke }), ...("strokeWidth" in patch && { strokeWidth }), ...(isPainted(fill) && { fill }) };
  if (isVisible({ ...current, ...withStroke }, shapeKind)) return withStroke as unknown as TPatch;
  return { ...rest, ...(isPainted(fill) && { fill }), ...(isPainted(stroke) && { stroke }), ...(strokeWidth! > 0 && { strokeWidth }) } as unknown as TPatch;
}

/** The fields of a patch by where they belong. What is `undefined` is left out, as nobody asked for it. */
export function splitStylePatch(patch: ToolStylePatch): { readonly style: ShapeStyle; readonly font: Partial<TextStyle> } {
  const isFont = ([field]: [string, unknown]): boolean => (FONT_FIELDS as readonly string[]).includes(field);
  // (and a font without a size is none)
  const fields = Object.entries(patch).filter(([field, value]) => value !== undefined && (field !== "fontSize" || value > 0));
  return { style: Object.fromEntries(fields.filter((field) => !isFont(field))), font: Object.fromEntries(fields.filter(isFont)) };
}

const selectedMarks = (doc: Doc): AnnotationShape[] =>
  doc.getSelection().ids.flatMap((id) => {
    const shape = doc.getShape(id);
    return shape && !shape.locked && resolveBehavior(shape.behavior).editable ? [shape] : [];
  });

/** Of a patch, what this kind has a control for. What has no control anywhere (a blend mode) is for every kind. */
const patchFor = (kind: string, patch: ShapeStyle): ShapeStyle => {
  const own = propertiesOf(kind);
  return Object.fromEntries(Object.entries(patch).filter(([field]) => own.includes(field as ToolPropertyKind) || ![...TINT, ...PEN].includes(field as ToolPropertyKind)));
};

/**
 * The step that a slider under way adds to. `key`: the gesture and the marks it is of; `version`: that of the document after
 * it, so any other change ends it.
 */
const activeGestures = new WeakMap<Doc, { readonly key: string; readonly txId: number; version: number }>();

/**
 * Gives the selected marks a style, each what it has a control for. One step of undo; the tools stay as they are. With the
 * `coalesceKey` of the call before it is a part of that step, however long ago that was, unless the document has changed since.
 */
export function restyleSelection(doc: Doc, patch: ToolStylePatch, coalesceKey?: string): boolean {
  const { style, font } = splitStylePatch(patch);
  const marks = selectedMarks(doc);
  // (adding to a step is no change of a person's for the document, which would let it through while it is read-only)
  if (!marks.length || doc.getSnapshot().readOnly) return false;
  const applyUpdates: Parameters<Doc["transact"]>[1] = (tx) => {
    for (const mark of marks) {
      const kind = kindOf(mark);
      const changes = sanitizeStylePatch(mark.style, patchFor(kind, style), kind);
      tx.update(mark.id, (shape) => ({ ...shape, style: { ...shape.style, ...changes }, ...(shape.type === "text" && font) }) as AnnotationShape);
    }
  };
  const key = coalesceKey && `style:${coalesceKey}:${marks.map(({ id }) => id).join()}`;
  const last = activeGestures.get(doc);
  if (key && last?.key === key && last.version === doc.getSnapshot().version && doc.amendTransaction(last.txId, applyUpdates)) {
    last.version = doc.getSnapshot().version;
    return true;
  }
  const tx = doc.transact("Style", applyUpdates, { origin: "user", coalesceKey: key });
  if (tx && key) activeGestures.set(doc, { key, txId: tx.id, version: doc.getSnapshot().version });
  return !!tx;
}

/** The style a tool has after a change of it. `null`: it has no such control, or nothing would change that can be seen. */
export function changeToolStyle(tool: AnnotationToolId, { style: before, textStyle }: ToolStylePreset, patch: ToolStylePatch): ToolStylePreset | null {
  const { style, font } = splitStylePatch(patch);
  const changes = sanitizeStylePatch(before, patchFor(tool, style), tool);
  if (!propertiesOf(tool).length || !Object.keys({ ...changes, ...font }).length) return null;
  const { fill, fillOpacity } = changes;
  // New text takes its colour and its opacity from the text style first.
  const text = tool === "text" && { ...textStyle, ...font, ...(fill && { color: undefined }), ...(fillOpacity !== undefined && { opacity: fillOpacity }) };
  return { style: { ...before, ...changes }, textStyle: text || textStyle };
}

/** The controls for a document: of its selected marks, else of its tool. With a `controller` each tool keeps its style. */
export function useToolProperties(doc: Doc, controller?: Pick<StudioController, "setToolStyle">): ToolProperties {
  const snapshot = useDocument(doc);
  return useMemo((): ToolProperties => {
    const { selection, readOnly } = snapshot;
    const tool = (snapshot.tool ?? "select") as AnnotationToolId;
    let { style, textStyle } = snapshot;
    const mixed = new Set<string>();
    if (!selection.ids.length) {
      // (new text has the opacity of the text style, and its colour if it has one)
      if (tool === "text") style = { ...style, fill: textStyle.color ?? style.fill, fillOpacity: textStyle.opacity };
      return {
        target: "tool",
        properties: new Set(readOnly ? [] : propertiesOf(tool)),
        style,
        textStyle,
        mixed,
        set(patch) {
          if (controller) return controller.setToolStyle(tool, patch);
          const next = changeToolStyle(tool, { style: snapshot.style, textStyle: {} }, patch);
          if (next) doc.setStyle(next.style);
          if (next) doc.setTextStyle(next.textStyle);
          return !!next;
        },
      };
    }

    const marks = readOnly ? [] : selectedMarks(doc);
    const properties = new Set<ToolPropertyKind>(marks.flatMap((mark) => propertiesOf(kindOf(mark))));
    if (marks.length) properties.add("arrange");
    /** A field of the marks that know it, as the first of them has it. */
    const merge = <T extends object>(base: T, fields: Iterable<string>, knows: (mark: AnnotationShape, field: string) => boolean, read: (mark: AnnotationShape) => object): T => {
      const result = { ...base } as Record<string, unknown>;
      for (const field of fields) {
        const values = marks.filter((mark) => knows(mark, field)).map((mark) => (read(mark) as Record<string, unknown>)[field]);
        if (values.length) result[field] = values[0];
        if (values.some((value) => value !== values[0])) mixed.add(field);
      }
      return result as T;
    };
    style = merge(marks[0]?.style ?? style, [...TINT, ...PEN], (mark, field) => propertiesOf(kindOf(mark)).includes(field as ToolPropertyKind), (mark) => mark.style);
    textStyle = merge(textStyle, FONT_FIELDS, (mark: BaseShape) => mark.type === "text", (mark) => ({ fontWeight: "normal", fontStyle: "normal", textAlign: "left", ...(mark as TextShape) }));
    return { target: "selection", properties, style, textStyle, mixed, set: (patch, { coalesceKey } = {}) => restyleSelection(doc, patch, coalesceKey) };
  }, [doc, snapshot, controller]);
}
