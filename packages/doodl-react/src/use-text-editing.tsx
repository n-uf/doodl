"use client";

/**
 * Typing text on a page: what a view's `onEditText` opens.
 *
 * With the text tool a click opens the editor there, or on the text that is under it; a double click with
 * the select tool opens it on a text. Enter commits, Shift+Enter starts a new line, Escape leaves
 * everything as it was, and a press beside the editor commits and does no more.
 *
 * An edit of a text is one undo step, and none when nothing changed. While it is open the page does not
 * paint the text (`hidesIds` of an ephemeral entry), so it is not under the editor; the document still has
 * it, and nothing that is saved meanwhile is without it.
 */

import type { BaseShape, DoodlDocument, PageId, PageViewOptions, Point, ShapeStyle, TextStyle } from "@n-uf/doodl";
import type { TextShape } from "@n-uf/doodl/shapes";
import React, { useCallback, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { TextEditor } from "./components/text-editor";
import { createMeasurer, createStyledText, findEditableText, isEditableText, keepOnPage, newTextShapeStyle } from "./text-shape";

/** The ephemeral entry that hides the text under the editor. */
const ACTOR = "text-editor";

/** One opening of the editor. */
interface Session {
  /** Another one is another editor. */
  readonly key: number;
  readonly point: Point;
  /** The text that is edited. Not set: new text. */
  readonly shape?: TextShape;
  readonly wasSelected?: boolean;
  /** As they were when it opened, so what is typed looks like what it becomes. */
  readonly textStyle: TextStyle;
  readonly style: ShapeStyle;
}

export interface UseTextEditingOptions<TShape extends BaseShape> {
  readonly doc: DoodlDocument<TShape>;
  readonly pageId: PageId;
  /** CSS pixels per page unit. */
  readonly scale: number;
  readonly boundsPolicy?: PageViewOptions["boundsPolicy"];
}

export interface UseTextEditingReturn {
  /** For the view's `onEditText`. */
  readonly onEditText: NonNullable<PageViewOptions["onEditText"]>;
  /** For the view's `onBeforePress`, before the host's. */
  readonly onBeforePress: () => void;
  /** Commits what is typed now, for a host that is about to take the page away. Without an editor it does nothing. */
  readonly flush: () => void;
  /** To render in a box whose top left corner is the page's. */
  readonly editor: React.ReactElement | null;
}

export function useTextEditing<TShape extends BaseShape>(options: UseTextEditingOptions<TShape>): UseTextEditingReturn {
  const { scale } = options;
  const [session, setSession] = useState<Session | null>(null);
  const current = useRef<Session | null>(null);
  const count = useRef(0);
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  const commitRef = useRef<(() => void) | null>(null);
  /** The press that is under way closed an editor: it opens no other one for new text. */
  const closedByPress = useRef(false);

  const show = useCallback((next: Session | null) => {
    current.current = next;
    setSession(next);
  }, []);

  /** Ends the session, and gives back what it was about. */
  const close = useCallback((): Session | null => {
    const ended = current.current;
    if (!ended) return null;
    const { doc, pageId } = latest.current;
    if (ended.shape) doc.ephemeral.clear(ACTOR, pageId);
    show(null);
    return ended;
  }, [show]);

  const flush = useCallback(() => {
    if (current.current) commitRef.current?.();
  }, []);

  const onBeforePress = useCallback(() => {
    closedByPress.current = current.current !== null;
    flush();
  }, [flush]);

  const onEditText = useCallback<UseTextEditingReturn["onEditText"]>(
    (target) => {
      const { doc, pageId } = latest.current;
      const isAfterClose = closedByPress.current;
      closedByPress.current = false;
      flush();
      const { style, textStyle, selection } = doc.getSnapshot();
      const found: BaseShape | null | undefined =
        "shapeId" in target ? doc.getShape(target.shapeId) : findEditableText(doc, pageId, target.point, createMeasurer(document));
      const key = ++count.current;
      if (found && isEditableText(found)) {
        const shape = found as TextShape;
        const wasSelected = selection.ids.includes(shape.id);
        // (its frame and handles would be around the editor, and stay behind as the text grows)
        doc.clearSelection({ origin: "user" });
        doc.ephemeral.set({ actorId: ACTOR, pageId, kind: "custom", hidesIds: [shape.id] });
        // At once, in the user's own event: a phone raises its keyboard only for a focus that is made there.
        flushSync(() => show({ key, point: shape, shape, wasSelected, style, textStyle }));
      } else if ("point" in target && !isAfterClose) {
        flushSync(() => show({ key, point: target.point, style, textStyle }));
      }
    },
    [flush, show]
  );

  const onCommit = useCallback(
    (text: string) => {
      const ended = close();
      if (!ended) return;
      const { doc, pageId, boundsPolicy } = latest.current;
      const { shape, point, textStyle, style } = ended;
      const place = (made: TextShape): TShape => {
        const own = made as BaseShape as TShape;
        return boundsPolicy === "allow" ? own : keepOnPage(doc, pageId, own, createMeasurer(document));
      };
      if (!shape) {
        const added = place(createStyledText(text, point, textStyle, style));
        doc.transact(
          "Add text",
          (tx) => {
            tx.add(pageId, added);
            tx.select([added.id]);
          },
          { origin: "user" }
        );
        return;
      }
      // (it may have been deleted or moved meanwhile, by an undo or by somebody else)
      const now = doc.getShape(shape.id) as BaseShape | undefined as TextShape | undefined;
      if (now && now.text !== text) {
        doc.transact(
          "Edit text",
          (tx) => {
            tx.update(now.id, () => place({ ...now, text }));
            tx.select([now.id]);
          },
          { origin: "user" }
        );
      } else if (now && ended.wasSelected) doc.select([now.id], "replace", { origin: "user" });
    },
    [close]
  );

  const onCancel = useCallback(() => {
    const ended = close();
    if (ended?.shape && ended.wasSelected) latest.current.doc.select([ended.shape.id], "replace", { origin: "user" });
  }, [close]);

  let editor: React.ReactElement | null = null;
  if (session) {
    const { key, point, shape, textStyle, style } = session;
    const look = shape ?? textStyle;
    editor = (
      <TextEditor
        key={key}
        position={point}
        style={shape?.style ?? newTextShapeStyle(textStyle, style)}
        fontSize={look.fontSize}
        fontFamily={look.fontFamily}
        fontWeight={look.fontWeight}
        fontStyle={look.fontStyle}
        textAlign={look.textAlign}
        textBaseline={shape?.textBaseline}
        lineHeight={shape?.lineHeight}
        maxWidth={shape?.maxWidth}
        rotation={shape?.rotation}
        box={shape?.box}
        initialText={shape?.text}
        scale={scale}
        onCommit={onCommit}
        onCancel={onCancel}
        zIndex={20}
        commitRef={commitRef}
      />
    );
  }

  return { onEditText, onBeforePress, flush, editor };
}
