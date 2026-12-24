import type {
  BaseShape,
  Bounds,
  DocumentTransaction,
  PageView,
  PendingTextSelection,
  Point,
  ShapeStyle,
  TextAnchor,
  TextLayerController,
  TextLayerIndex,
  TextLayerOptions,
  TextMarkupShape,
  TextSelectionOverrides,
  TextToolAction,
  ToolDef,
} from "../contracts";
import { resolveBehavior } from "../kernel/behavior";
import { generateShapeId } from "../kernel/ids";
import { VIEW_CHANGE } from "../kernel/view-signal";
import { type Caret, createCaretFinder } from "./caret";
import { readChars } from "./extract";
import { mergeHighlightRects, rectsTouch, subtractToPieces } from "./markup-rects";
import { createTextLayerIndex } from "./text-layer-index";
import { growToWords } from "./text-words";

const PREVIEW = "pending-text-selection";
const ERASE_STYLE: ShapeStyle = { fill: "#ff6b6b", fillOpacity: 0.3, stroke: "none", strokeWidth: 0 };
/** How far from the drag a line may be and still be meant, in CSS pixels. */
const DRAG_SLACK = 15;

type TextTool = ToolDef & { readonly textAction: TextToolAction };
type Selected = Pick<TextMarkupShape, "rects" | "text"> & { readonly anchor: TextAnchor };

/** A press in the layer, until its selection is taken. */
interface Press {
  readonly pointerId: number;
  readonly pointerType: string;
  /** For a finger or a pen: the text at a point in client coordinates. */
  readonly caretAt?: (point: Point) => Caret | null;
  /** The text where the finger or the pen went down. */
  readonly from?: Caret | null;
  /** Where the pointer is, in client coordinates. */
  x: number;
  y: number;
  /** The lines it was dragged over, in page units. */
  top: number;
  bottom: number;
  dragged: boolean;
  /** The frame that takes the selection, after the release. */
  frame?: number;
}

/** Whether a text tool may change it. */
const isEditable = ({ locked, hidden, behavior }: BaseShape): boolean => !locked && !hidden && resolveBehavior(behavior).editable;

/** Ties a text layer to a view, so the text tools work there. */
export const bindTextLayer: <TShape extends BaseShape>(
  view: PageView<TShape>,
  layer: HTMLElement,
  options?: TextLayerOptions
) => TextLayerController = <TShape extends BaseShape>(view: PageView<TShape>, layer: HTMLElement, options: TextLayerOptions = {}) => {
  const { doc, canvas, pageId } = view;
  const { selectionMode = "commit", interceptErase, onPendingSelection, mergeHighlights = true, minSelectionLength = 1, clearNativeSelection = true, touch = false } = options;
  const page = layer.ownerDocument;
  const win = page.defaultView!;
  /** The view alone can be read-only, and its document not. */
  const isReadOnly = (): boolean => view.readOnly || doc.getSnapshot().readOnly;

  // -- The index --------------------------------------------------------------

  let index: TextLayerIndex | null = null;
  let indexPlace = "";

  const getIndex = (): TextLayerIndex => {
    // (a layer that was taken off the page is nowhere: its last index has the text at least)
    if (index && !layer.isConnected) return index;
    const { scale } = view.transform;
    const box = layer.getBoundingClientRect();
    const origin = view.toClient({ x: 0, y: 0 });
    const offset = { x: origin.x - box.left, y: origin.y - box.top };
    const place = `${scale} ${offset.x.toFixed(2)} ${offset.y.toFixed(2)}`;
    if (!index || place !== indexPlace || index.nodes.some(({ node }) => !node.isConnected)) {
      const { skipEditable, filterNode, measureGaps = true } = options;
      index = createTextLayerIndex(layer, { scale, offset, skipEditable, filterNode, measureGaps });
      indexPlace = place;
    }
    return index;
  };

  /** The text under the boxes, or `null` when the layer cannot tell: it is off the page, empty or not shown. */
  const readMarked = (rects: readonly Bounds[]): Selected | null => {
    if (!layer.isConnected) return null;
    const now = getIndex();
    if (!now.nodes.some(({ node, start }) => now.getRects(start, start + node.length).length)) return null;
    const x = Math.min(...rects.map((rect) => rect.x));
    const y = Math.min(...rects.map((rect) => rect.y));
    const bounds = {
      x,
      y,
      width: Math.max(...rects.map((rect) => rect.x + rect.width)) - x,
      height: Math.max(...rects.map((rect) => rect.y + rect.height)) - y,
    };
    const { text, start, end } = readChars(now, {
      bounds,
      contains: (point) => rects.some((rect) => point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height),
    });
    return { rects, text, anchor: toAnchor(start, end) };
  };

  const toAnchor = (startOffset: number, endOffset: number): TextAnchor => ({ ...(layer.id && { containerId: layer.id }), startOffset, endOffset });

  // -- Changes of the document -------------------------------------------------

  const getMarkups = (): TextMarkupShape[] =>
    (doc.getPageSnapshot(pageId) as readonly BaseShape[]).filter((shape): shape is TextMarkupShape => shape.type === "text-markup" && isEditable(shape));

  const makeShape = ({ rects, text, anchor }: Selected, tool: TextTool, overrides: TextSelectionOverrides = {}): TextMarkupShape => {
    const { textAction } = tool;
    return {
      id: overrides.id ?? generateShapeId(),
      type: "text-markup",
      kind: overrides.kind ?? (textAction.action === "markup" ? textAction.kind : "highlight"),
      rects,
      text: overrides.text ?? text,
      anchor,
      style: textAction.action === "erase" ? ERASE_STYLE : { ...doc.getSnapshot().style, ...tool.styleOverride, ...overrides.style },
      ...(overrides.behavior && { behavior: overrides.behavior }),
      ...(overrides.meta && { meta: overrides.meta }),
    };
  };

  const mark = (selected: Selected, tool: TextTool, overrides?: TextSelectionOverrides): DocumentTransaction | null => {
    let shape = makeShape(selected, tool, overrides);
    const joined = mergeHighlights ? getMarkups().filter((other) => other.kind === shape.kind && rectsTouch(other.rects, shape.rects)) : [];
    if (joined.length) {
      const rects = mergeHighlightRects([shape, ...joined].flatMap((one) => one.rects));
      const read = readMarked(rects);
      if (read) shape = { ...shape, ...read, text: overrides?.text ?? read.text };
      else {
        const { anchor: _anchor, ...rest } = shape;
        shape = { ...rest, rects, text: overrides?.text ?? [...joined, shape].map((one) => one.text).join(" "), textStale: true };
      }
    }
    return doc.transact(
      "Mark text",
      (tx) => {
        for (const { id } of joined) tx.remove(id);
        tx.add(pageId, shape as BaseShape as TShape);
      },
      { origin: "user" }
    );
  };

  const erase = (erased: readonly Bounds[]): DocumentTransaction | null => {
    const changes = getMarkups().flatMap((shape) => {
      const left = subtractToPieces(shape.rects, erased);
      if (left.flat().length === shape.rects.length && left.flat().every((rect, i) => rect === shape.rects[i])) return [];
      const { anchor: _anchor, textStale: _textStale, ...rest } = shape;
      const pieces = left.flatMap((rects): TextMarkupShape[] => {
        const read = readMarked(rects);
        // What is under the rest cannot be read now: the boxes are right, and the text says it may be too long.
        if (!read) return [{ ...rest, rects, textStale: true }];
        // (a piece that covers only spaces marks nothing)
        return read.text ? [{ ...rest, ...read }] : [];
      });
      return [{ id: shape.id, pieces }];
    });
    if (!changes.length) return null;
    return doc.transact(
      "Erase text markup",
      (tx) => {
        for (const { id, pieces } of changes) {
          const [first, ...further] = pieces;
          // The first piece in reading order stays the shape it was, so what refers to it still does.
          if (first) tx.update(id, () => first as BaseShape as TShape);
          else tx.remove(id);
          for (const piece of further) tx.add(pageId, { ...piece, id: generateShapeId() } as BaseShape as TShape, { splitFromId: id });
        }
      },
      { origin: "user" }
    );
  };

  // -- Preview and pending selection -------------------------------------------

  let pending: PendingTextSelection | null = null;
  let pendingShape: TextMarkupShape | null = null;
  let isShown = false;

  /** Shows a selection that is being made. `null`: back to the one that waits for the host, if there is one. */
  const show = (shape: TextMarkupShape | null): void => {
    const shown = shape ?? pendingShape;
    if (shown) doc.ephemeral.set({ actorId: PREVIEW, pageId, kind: "text-selection", shapes: [shown as BaseShape as TShape] });
    else if (isShown) doc.ephemeral.clear(PREVIEW, pageId);
    isShown = !!shown;
  };

  const makePending = (selected: Selected, tool: TextTool): PendingTextSelection => {
    const { action } = tool.textAction;
    /** `false`: it was decided before. */
    const settle = (): boolean => {
      if (pending !== made) return false;
      pending = pendingShape = null;
      show(null);
      return true;
    };
    const made: PendingTextSelection = {
      pageId,
      tool: tool.id,
      action,
      ...selected,
      commit(overrides) {
        // (a document or a view that only shows now: the selection goes on waiting)
        if (isReadOnly() || !settle()) return null;
        return action === "erase" ? erase(selected.rects) : mark(selected, tool, overrides);
      },
      cancel: () => void settle(),
    };
    return made;
  };

  const take = (selected: Selected, tool: TextTool): void => {
    const { action } = tool.textAction;
    if (selectionMode === "host" && (action === "markup" || interceptErase)) {
      pending = makePending(selected, tool);
      pendingShape = { ...makeShape(selected, tool), id: PREVIEW };
      show(null);
      onPendingSelection?.(pending);
      return;
    }
    show(null);
    if (action === "erase") erase(selected.rects);
    else mark(selected, tool);
  };

  // -- The browser's selection --------------------------------------------------

  let tool: TextTool | undefined;
  let press: Press | null = null;

  /** Counts where the pointer is now as dragged over, also when the page scrolled under it. */
  const track = (at: Press): void => {
    const { y } = view.toPage(at);
    at.top = Math.min(at.top, y);
    at.bottom = Math.max(at.bottom, y);
  };

  /** What the browser has selected of this layer. */
  const readSelection = (selection: Selection | null, by: TextTool): Selected | null => {
    if (!selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    const now = getIndex();
    const parts = now.nodes.flatMap(({ node, start }) => {
      if (!range.intersectsNode(node)) return [];
      const from = node === range.startContainer ? range.startOffset : 0;
      const to = node === range.endContainer ? range.endOffset : node.length;
      return to > from ? [{ start: start + from, end: start + to }] : [];
    });
    if (press?.dragged) {
      // A browser that finds no text under the pointer selects up to some far away. Only what was dragged over is meant.
      const { top, bottom } = press;
      const slack = DRAG_SLACK / view.transform.scale;
      const isFar = ({ start, end }: { start: number; end: number }): boolean =>
        now.getRects(start, end).every((rect) => rect.y > bottom + slack || rect.y + rect.height < top - slack);
      while (parts.length && isFar(parts[0]!)) parts.shift();
      while (parts.length && isFar(parts[parts.length - 1]!)) parts.pop();
    }
    if (!parts.length) return null;
    let { start } = parts[0]!;
    let { end } = parts[parts.length - 1]!;
    while (start < end && !/\S/.test(now.text[start]!)) start++;
    while (start < end && !/\S/.test(now.text[end - 1]!)) end--;
    if (end - start < Math.max(1, minSelectionLength)) return null;
    if (by.textAction.action === "erase" && by.textAction.snap === "word") ({ start, end } = growToWords(now.text, start, end));
    const rects = mergeHighlightRects(now.getRects(start, end));
    return rects.length ? { rects, text: now.text.slice(start, end), anchor: toAnchor(start, end) } : null;
  };

  const dropPress = (): void => {
    if (!press) return;
    const { frame, from, dragged } = press;
    if (frame !== undefined) win.cancelAnimationFrame(frame);
    press = null;
    // (half of a selection that was made here, and not by the browser)
    if (from && dragged) page.getSelection()?.removeAllRanges();
    show(null);
  };

  /** The text at a point, read once for a press: the layout is the same until the zoom or the text is another. */
  const createCaretAt = (): ((point: Point) => Caret | null) => {
    let read: TextLayerIndex | null = null;
    let find: ReturnType<typeof createCaretFinder>;
    return (point) => {
      const now = getIndex();
      if (now !== read) find = createCaretFinder((read = now));
      return find(view.toPage(point));
    };
  };

  /** A finger that comes to one that marks, anywhere on the page: the two scroll or zoom, and nothing is marked. */
  const onAnyDown = ({ pointerType, pointerId }: PointerEvent): void => {
    if (pointerType === "touch" && press?.pointerType === "touch" && press.frame === undefined && press.pointerId !== pointerId) dropPress();
  };

  const onDown = (event: PointerEvent): void => {
    const { pointerId, pointerType, clientX: x, clientY: y } = event;
    if (event.button !== 0 || !event.isPrimary) return;
    // (a palm beside the pen, or a finger during a drag of the mouse, is no press either)
    if (pointerType === "touch" && (!touch || (press && press.frame === undefined))) return;
    // (the second press of a double click: the first one's selection is not taken)
    dropPress();
    // A browser selects nothing by a drag of a finger, and by one of a pen only some do: that is done here.
    const caretAt = pointerType === "touch" || pointerType === "pen" ? createCaretAt() : undefined;
    const { y: line } = view.toPage({ x, y });
    press = { pointerId, pointerType, caretAt, from: caretAt?.({ x, y }), x, y, top: line, bottom: line, dragged: false };
    // (no mouse events after those of the pen, which would select as well)
    if (pointerType === "pen") event.preventDefault();
  };

  const onMove = (event: PointerEvent): void => {
    if (!press || press.frame !== undefined || event.pointerId !== press.pointerId) return;
    press.dragged ||= Math.hypot(event.clientX - press.x, event.clientY - press.y) > 3;
    if (!press.dragged) return;
    press.x = event.clientX;
    press.y = event.clientY;
    track(press);
    const to = press.from && press.caretAt!(press);
    if (to) page.getSelection()?.setBaseAndExtent(...press.from!, ...to);
  };

  const onSelectionChange = (): void => {
    if (!press || !tool || isReadOnly()) return;
    if (press.dragged && press.frame === undefined) track(press);
    const selected = readSelection(page.getSelection(), tool);
    show(selected && { ...makeShape(selected, tool), id: PREVIEW });
  };

  const onUp = (event: PointerEvent): void => {
    if (!press || press.frame !== undefined || event.pointerId !== press.pointerId) return;
    onMove(event);
    // The browser selects the word of a double click after the release.
    press.frame = win.requestAnimationFrame(() => {
      const selection = page.getSelection();
      const isOurs = !!selection?.rangeCount && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(layer);
      const selected = tool && !isReadOnly() ? readSelection(selection, tool) : null;
      press = null;
      if (selected && tool) take(selected, tool);
      else show(null);
      if (isOurs && clearNativeSelection) selection.removeAllRanges();
    });
  };

  const onCancel = (event: PointerEvent): void => {
    if (event.pointerId === press?.pointerId) dropPress();
  };

  /** While a pen marks, the page does not scroll under it. (`touch-action` cannot tell it from a finger.) */
  const onTouchMove = (event: TouchEvent): void => {
    if (press?.pointerType === "pen" && event.cancelable) event.preventDefault();
  };
  /** A finger that rests before it drags asks for a menu, and the browser would select a word. */
  const onContextMenu = (event: Event): void => {
    if (press?.pointerType === "touch") event.preventDefault();
  };

  // -- While a text tool is active ----------------------------------------------

  let active: { readonly end: () => void; readonly syncCursor: () => void } | null = null;

  /** Sets a property and gives back the call that undoes it, unless the host has set another value since. */
  const setStyle = ({ style }: HTMLElement, name: string, value: string): (() => void) => {
    const own = style.getPropertyValue(name);
    style.setProperty(name, value);
    const set = style.getPropertyValue(name);
    return () => {
      if (style.getPropertyValue(name) === set) style.setProperty(name, own);
    };
  };

  const activate = (): NonNullable<typeof active> => {
    const listeners = new AbortController();
    const { signal } = listeners;
    // The view has drawn the tool's cursor on its canvas; the pointer is over the layer now.
    let drawn: string;
    const showCursor = (): (() => void) => setStyle(layer, "cursor", (drawn = canvas.style.cursor) || "text");
    let hideCursor = showCursor();
    const undo = [
      setStyle(canvas, "pointer-events", "none"),
      // (the prefixed one first: where both are one property, the undo in reverse order ends at the host's value)
      setStyle(layer, "-webkit-user-select", "text"),
      setStyle(layer, "user-select", "text"),
      // One finger is the tool's, and two are the browser's. (iOS: no callout on a finger that rests.)
      ...(touch ? [setStyle(layer, "touch-action", "pinch-zoom"), setStyle(layer, "-webkit-touch-callout", "none")] : []),
      () => hideCursor(),
    ];
    const copyCursor = (): void => {
      hideCursor();
      hideCursor = showCursor();
    };
    layer.addEventListener("pointerenter", copyCursor, { signal });
    page.addEventListener("pointerdown", onAnyDown, { signal, capture: true });
    layer.addEventListener("pointerdown", onDown, { signal, capture: true });
    layer.addEventListener("touchmove", onTouchMove, { signal, passive: false });
    layer.addEventListener("contextmenu", onContextMenu, { signal });
    page.addEventListener("pointermove", onMove, { signal, capture: true, passive: true });
    page.addEventListener("pointerup", onUp, { signal, capture: true });
    page.addEventListener("pointercancel", onCancel, { signal, capture: true });
    page.addEventListener("selectionchange", onSelectionChange, { signal });
    return {
      end() {
        listeners.abort();
        for (const back of undo.reverse()) back();
      },
      // (only one that is new: the host may have set another on the layer since)
      syncCursor() {
        if (canvas.style.cursor !== drawn) copyCursor();
      },
    };
  };

  const update = (): void => {
    const { tool: id } = doc.getSnapshot();
    const next = isReadOnly() ? undefined : doc.tools.find((one): one is TextTool => one.id === id && !!one.textAction);
    // (the tool's cursor can be another one: it has the colour of the style)
    if (next === tool) return active?.syncCursor();
    dropPress();
    active?.end();
    tool = next;
    active = next ? activate() : null;
  };

  const unsubscribe = doc.subscribe(update);
  canvas.addEventListener(VIEW_CHANGE, update);
  update();

  return {
    layer,
    getIndex,
    invalidate() {
      index = null;
    },
    get pending() {
      return pending;
    },
    commitTextSelection: (overrides) => pending?.commit(overrides) ?? null,
    cancelTextSelection: () => pending?.cancel(),
    destroy() {
      unsubscribe();
      canvas.removeEventListener(VIEW_CHANGE, update);
      dropPress();
      active?.end();
      active = null;
      tool = undefined;
      pending?.cancel();
    },
  };
};
