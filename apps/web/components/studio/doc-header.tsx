"use client";

import type { KeyboardEvent } from "react";
import { Icon } from "./icons";
import { PdfRail } from "./pdf-bar";
import { SaveButton } from "./save-button";
import { NARROW_QUERY, useMediaQuery } from "./use-media-query";
import type { StudioApi } from "./types";

const countLabel = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The `.ovl` block of the card's `.ov` row: the address pill and the document actions. */
export function DocHeader({ api }: { api: StudioApi }) {
  const narrow = useMediaQuery(NARROW_QUERY);
  const toggle = () => api.setDrawer(!api.drawer);
  const narrowProps = narrow
    ? {
        role: "button" as const,
        tabIndex: 0,
        "aria-label": "Open sidebar",
        onClick: toggle,
        onKeyDown: (e: KeyboardEvent) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            toggle();
          }
        },
      }
    : {};
  return (
    <div className="ovl">
      <div className="addr" id="addrD" data-vert="" title={api.docName} {...narrowProps}>
        <span className="ic mi">
          <Icon name="marks" />
        </span>
        <span className="ic">
          <Icon name="file" />
        </span>
        <span className="an">{api.docName}</span>
        <i className="ac">{countLabel(api.count, "shape", "shapes")}</i>
      </div>
      <div className="dact" id="dact" data-vert="" role="toolbar" aria-label="Document actions">
        <button className="ab" id="expand" aria-label="Show sidebar" title="Show sidebar ( \ )" onClick={() => api.setCollapsed(false)}>
          <Icon name="sidebar" />
        </button>
        <button className="ab" id="undo2" aria-label="Undo" title="Undo last change (⌘Z)" disabled={!api.canUndo} onClick={api.undo}>
          <Icon name="undo" />
        </button>
        <button className="ab" id="redo2" aria-label="Redo" title="Redo (⇧⌘Z)" disabled={!api.canRedo} onClick={api.redo}>
          <Icon name="redo" />
        </button>
        <i className="vs" />
        <button className="ab wide" id="export2" title="Copy the state as JSON" onClick={api.exportJson}>
          <span className="ic">
            <Icon name="export" />
          </span>
          Export
        </button>
        <SaveButton api={api} id="save2" className="ab wide" />
      </div>
    </div>
  );
}

/** The phone's top row (`.mtop`); on a phone held `sideways` its right rail, which has the PDF's controls too. */
export function MobileTop({ api, sideways = false }: { api: StudioApi; sideways?: boolean }) {
  const toggle = () => api.setDrawer(!api.drawer);
  return (
    <div className="mtop" id="mtop" role={sideways ? "toolbar" : undefined} aria-label={sideways ? "Document actions" : undefined}>
      <button className="gb" id="menu" aria-label={sideways ? "Documents and marks" : "Open sidebar"} onClick={toggle}>
        <Icon name="marks" />
      </button>
      {sideways && api.doc === "pdf" && <PdfRail api={api} />}
      <button className={"addr" + (api.unsaved ? " loose" : "")} id="addrM" onClick={toggle}>
        <span className="ic">
          <Icon name="file" />
          <i className="dot" />
        </span>
        <span className="an">{api.openDrawingName ?? api.docName}</span>
        {api.unsaved && <span className="sr">, not saved</span>}
        <i className="ac">{countLabel(api.count, "shape", "shapes")}</i>
      </button>
      <button className="gb" id="undoM" aria-label="Undo" disabled={!api.canUndo} onClick={api.undo}>
        <Icon name="undo" />
      </button>
      <button className="gb" id="redoM" aria-label="Redo" disabled={!api.canRedo} onClick={api.redo}>
        <Icon name="redo" />
      </button>
      <button className="gb" id="exportM" aria-label="Export JSON" onClick={api.exportJson}>
        <Icon name="export" />
      </button>
    </div>
  );
}
