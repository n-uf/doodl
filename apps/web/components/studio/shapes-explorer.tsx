"use client";

/**
 * Shapes explorer of the sidebar (direction E, "Space"): a React port of the prototype's `renderMarks`.
 * Shapes are grouped by type, each row can open the text the shape covers or holds.
 */

import { extractShapeText, type ExtractedText } from "@n-uf/doodl";
import {
  compareAnnotationTypes,
  getAnnotationDisplayInfo,
  getAnnotationTextLayer,
  getAnnotationTextLayersByPage,
} from "@n-uf/doodl-react-pdf";
import { useCallback, useMemo, useState } from "react";
import { EmptyArt, Icon, type IconName } from "./icons";
import type { ShapeEntry, StudioApi } from "./types";

const NO_TEXT: ExtractedText = { content: "", source: "none" } as ExtractedText;

export const GROUP_ICONS: Record<string, IconName> = {
  "text-highlight": "marker",
  text: "text",
  rect: "rect",
  ellipse: "ellipse",
  polygon: "polygon",
  freehand: "freehand",
};

interface Group {
  type: string;
  label: string;
  icon: IconName;
  rows: { entry: ShapeEntry; text: ExtractedText }[];
}

function sourceGlyph(text: ExtractedText): { glyph: string; title: string } {
  if (text.source === "shape-property") return { glyph: "●", title: "From shape" };
  if (text.source === "dom-intersection") return { glyph: "◐", title: "From the document text" };
  return { glyph: "○", title: "No text" };
}

export function ShapesExplorer({ api }: { api: StudioApi }) {
  const { entries, doc, selectedIds, textVersion, textScale, textLayerSelector } = api;
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [shut, setShut] = useState<Set<string>>(() => new Set());
  const isPdf = doc === "pdf";

  // Extract the text of every shape; re-runs when the text layers re-render or the zoom changes.
  const groups = useMemo<Group[]>(() => {
    void textVersion;
    const hasDom = typeof document !== "undefined";
    const memoLayer = hasDom && !isPdf ? getAnnotationTextLayer(textLayerSelector) : null;
    const pdfLayers = hasDom && isPdf ? getAnnotationTextLayersByPage(textLayerSelector) : null;
    const map = new Map<string, Group>();
    for (const entry of entries) {
      const type = entry.shape.type;
      let g = map.get(type);
      if (!g) {
        g = { type, label: getAnnotationDisplayInfo(type).label, icon: GROUP_ICONS[type] ?? "marks", rows: [] };
        map.set(type, g);
      }
      let text = NO_TEXT;
      if (hasDom) {
        const textLayer = isPdf ? (entry.page !== undefined ? (pdfLayers?.get(entry.page) ?? null) : null) : memoLayer;
        try {
          text = extractShapeText(entry.shape, { textLayer, scale: textScale });
        } catch {
          text = NO_TEXT;
        }
      }
      g.rows.push({ entry, text });
    }
    return Array.from(map.values()).sort((a, b) => compareAnnotationTypes(a.type, b.type));
  }, [entries, isPdf, textVersion, textScale, textLayerSelector]);

  const pages = useMemo(() => new Set(entries.map((e) => e.page ?? 0)).size, [entries]);

  const toggleGroup = useCallback((type: string) => {
    setShut((prev) => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  }, []);
  const toggleRow = useCallback((id: string) => {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const expandAll = () => {
    setOpen(new Set(entries.map((e) => e.shape.id)));
    setShut(new Set());
  };
  const collapseAll = () => setOpen(new Set());

  const pick = (id: string) => {
    api.setTool("select");
    api.locate(id);
  };

  if (!entries.length) {
    return (
      <div className="empty">
        <EmptyArt />
        <p>
          <b>Nothing marked yet</b>
          Pick a tool below, or press <kbd>M</kbd> and drag across words.
        </p>
      </div>
    );
  }

  return (
    <div onPointerLeave={() => api.hover(null)}>
      {isPdf && (
        <div className="xmeta">
          {entries.length} on {pages} page{pages === 1 ? "" : "s"}
        </div>
      )}
      {groups.map((g) => {
        const isShut = shut.has(g.type);
        return (
          <div className="xg" key={g.type}>
            <button type="button" className="xgh" aria-expanded={!isShut} onClick={() => toggleGroup(g.type)}>
              <span className="xch">
                <Icon name="chev" />
              </span>
              <span className="ic" style={{ width: 15 }}>
                <Icon name={g.icon} />
              </span>
              {g.label}
              <span className="xn">{g.rows.length}</span>
            </button>
            {!isShut &&
              g.rows.map(({ entry, text }) => {
                const id = entry.shape.id;
                const has = text.content.length > 0;
                const isOpen = open.has(id);
                const preview = text.content.length > 44 ? text.content.slice(0, 44) + "…" : text.content;
                const src = sourceGlyph(text);
                const page = entry.page ?? 0;
                return (
                  <div key={id}>
                    <div
                      className={"xr" + (selectedIds.includes(id) ? " on" : "")}
                      onPointerEnter={() => api.hover(id)}
                      onClick={() => pick(id)}
                    >
                      <button
                        type="button"
                        className={"xt" + (has ? (isOpen ? " open" : "") : " none")}
                        aria-label="Toggle text"
                        aria-expanded={has ? isOpen : undefined}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (has) toggleRow(id);
                        }}
                      >
                        {has ? <Icon name="right" /> : "·"}
                      </button>
                      {isPdf && (
                        <span className="xchip" title={`Page ${page}`}>
                          P{page}
                        </span>
                      )}
                      {/* the row's keyboard target: the mouse clicks anywhere on the row, the keyboard uses this button */}
                      <button
                        type="button"
                        className="xid"
                        aria-label={`Show ${api.shapeLabel(entry.shape).toLowerCase()} ${id.slice(-8)} on the page`}
                        onClick={(e) => {
                          e.stopPropagation();
                          pick(id);
                        }}
                      >
                        {id.slice(-8)}
                      </button>
                      {has && !isOpen && <span className="xbadge">{preview}</span>}
                      <span className="xsrc" title={src.title}>
                        {src.glyph}
                      </span>
                      <button
                        type="button"
                        className="xdel"
                        aria-label="Remove shape"
                        title="Remove shape"
                        onClick={(e) => {
                          e.stopPropagation();
                          api.remove(id);
                        }}
                      >
                        <Icon name="x" />
                      </button>
                    </div>
                    {has && isOpen && <div className="xtext">{text.content}</div>}
                  </div>
                );
              })}
          </div>
        );
      })}
      <div className="xfoot">
        <button type="button" onClick={expandAll}>
          ↓ Expand
        </button>
        <button type="button" onClick={collapseAll}>
          ↑ Collapse
        </button>
      </div>
    </div>
  );
}
