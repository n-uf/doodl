"use client";

/**
 * The text under the selected shape, in the main area: select a rectangle, an ellipse, a highlight (or any mark that
 * covers or holds text) and a card at the bottom of the document shows that text, with a Copy button. The same
 * extraction as the sidebar's Shapes list, brought to where the eye already is.
 */

import { extractShapeText, type ExtractedText } from "@n-uf/doodl";
import { getAnnotationDisplayInfo, getAnnotationTextLayer, getAnnotationTextLayersByPage } from "@n-uf/doodl-react-pdf";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./icons";
import type { ShapeEntry, StudioApi } from "./types";

export function SelectedText({ api }: { api: StudioApi }): React.ReactElement | null {
  const { selected, entries, doc, textVersion, textScale, textLayerSelector } = api;
  // closed for this shape; selecting another shape (or this one again later, after another) shows the card again
  const [closedId, setClosedId] = useState<string | null>(null);

  // The shape just drawn (a highlight, a rectangle...) is not selected by its own tool, so the card also follows the
  // newest shape until the user selects something else or it is deleted.
  const [recent, setRecent] = useState<ShapeEntry | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const toolRef = useRef(api.tool);
  useEffect(() => {
    toolRef.current = api.tool;
  }, [api.tool]);
  // the document on screen: switching to another (its marks were not just drawn) starts the count again
  const docKey = `${doc}:${api.activePdfId}`;
  const lastKey = useRef(docKey);
  useEffect(() => {
    const ids = new Set(entries.map((e) => e.shape.id));
    if (lastKey.current !== docKey) {
      lastKey.current = docKey;
      seen.current = ids;
      setRecent(null); // eslint-disable-line react-hooks/set-state-in-effect
      return;
    }
    const before = seen.current;
    seen.current = ids;
    if (before === null) return; // first render: nothing was just drawn
    const added = entries.find((e) => !before.has(e.shape.id));
    // only while a drawing tool is active: marks that come back (an undone delete, a loaded file) or pieces the eraser
    // leaves are not "just drawn"
    const drawing = toolRef.current !== "select" && toolRef.current !== "text-unhighlight";
    if (added && ids.size > before.size && drawing) setRecent(added); // eslint-disable-line react-hooks/set-state-in-effect
    else setRecent((r) => (r && ids.has(r.shape.id) ? (entries.find((e) => e.shape.id === r.shape.id) ?? null) : null));
  }, [entries, docKey]);
  const selectedId = selected?.shape.id ?? null;
  useEffect(() => {
    if (selectedId !== null) setRecent(null); // eslint-disable-line react-hooks/set-state-in-effect
  }, [selectedId]);

  const target = selected ?? recent;

  const text = useMemo<ExtractedText | null>(() => {
    void textVersion;
    if (!target || typeof document === "undefined") return null;
    const textLayer =
      doc === "pdf"
        ? target.page !== undefined
          ? (getAnnotationTextLayersByPage(textLayerSelector).get(target.page) ?? null)
          : null
        : getAnnotationTextLayer(textLayerSelector);
    try {
      return extractShapeText(target.shape, { textLayer, scale: textScale });
    } catch {
      return null;
    }
  }, [target, doc, textVersion, textScale, textLayerSelector]);

  // a closed card stays closed only while that shape is the one shown
  const targetId = target?.shape.id ?? null;
  useEffect(() => {
    if (closedId !== null && targetId !== closedId) setClosedId(null); // eslint-disable-line react-hooks/set-state-in-effect
  }, [targetId, closedId]);

  const content = text?.content.replace(/\s+/g, " ").trim() ?? "";
  if (!target || !content || closedId === target.shape.id) return null;

  const label = getAnnotationDisplayInfo(target.shape.type).label;
  const where = target.page !== undefined ? ` · page ${target.page}` : "";
  const copy = () => {
    const done = () => api.toast("Copied the selected text");
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(content).then(done, () => api.toast("Could not copy"));
    else api.toast("Could not copy");
  };

  return (
    <aside className="seltext" id="seltext" aria-label="Text under the selection">
      <div className="sth">
        <span>
          {selected ? "Text under the selection" : "Text under the new mark"} <i>{label + where}</i>
        </span>
        <span className="stb">
          <button type="button" onClick={copy} title="Copy this text">
            <Icon name="copy" />
            Copy
          </button>
          <button type="button" className="stx" aria-label="Close" title="Close" onClick={() => setClosedId(target.shape.id)}>
            <Icon name="close" />
          </button>
        </span>
      </div>
      <p>{content}</p>
    </aside>
  );
}
