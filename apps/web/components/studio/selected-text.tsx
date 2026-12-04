"use client";

/**
 * The text under the selected shape, in the main area: select a rectangle, an ellipse, a highlight (or any mark that
 * covers or holds text) and a card at the bottom of the document shows that text, with a Copy button. The same
 * extraction as the sidebar's Shapes list, brought to where the eye already is.
 */

import { extractShapeText, type ExtractedText } from "@n-uf/doodl";
import { getAnnotationDisplayInfo, getAnnotationTextLayer, getAnnotationTextLayersByPage } from "@n-uf/doodl-react-pdf";
import { useEffect, useMemo, useState } from "react";
import { Icon } from "./icons";
import type { StudioApi } from "./types";

export function SelectedText({ api }: { api: StudioApi }): React.ReactElement | null {
  const { selected, doc, textVersion, textScale, textLayerSelector } = api;
  // closed for this shape; selecting another shape (or this one again later, after another) shows the card again
  const [closedId, setClosedId] = useState<string | null>(null);

  const text = useMemo<ExtractedText | null>(() => {
    void textVersion;
    if (!selected || typeof document === "undefined") return null;
    const textLayer =
      doc === "pdf"
        ? selected.page !== undefined
          ? (getAnnotationTextLayersByPage(textLayerSelector).get(selected.page) ?? null)
          : null
        : getAnnotationTextLayer(textLayerSelector);
    try {
      return extractShapeText(selected.shape, { textLayer, scale: textScale });
    } catch {
      return null;
    }
  }, [selected, doc, textVersion, textScale, textLayerSelector]);

  // a closed card stays closed only while that shape is the selection
  const selectedId = selected?.shape.id ?? null;
  useEffect(() => {
    if (closedId !== null && selectedId !== closedId) setClosedId(null); // eslint-disable-line react-hooks/set-state-in-effect
  }, [selectedId, closedId]);

  const content = text?.content.replace(/\s+/g, " ").trim() ?? "";
  if (!selected || !content || closedId === selected.shape.id) return null;

  const label = getAnnotationDisplayInfo(selected.shape.type).label;
  const where = selected.page !== undefined ? ` · page ${selected.page}` : "";
  const copy = () => {
    const done = () => api.toast("Copied the selected text");
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(content).then(done, () => api.toast("Could not copy"));
    else api.toast("Could not copy");
  };

  return (
    <aside className="seltext" id="seltext" aria-label="Text under the selection">
      <div className="sth">
        <span>
          Text under the selection <i>{label + where}</i>
        </span>
        <span className="stb">
          <button type="button" onClick={copy} title="Copy this text">
            <Icon name="copy" />
            Copy
          </button>
          <button type="button" className="stx" aria-label="Close" title="Close" onClick={() => setClosedId(selected.shape.id)}>
            <Icon name="close" />
          </button>
        </span>
      </div>
      <p>{content}</p>
    </aside>
  );
}
