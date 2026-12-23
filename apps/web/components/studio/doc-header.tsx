"use client";

import type { KeyboardEvent, ReactNode } from "react";
import { Icon } from "./icons";
import { useMediaQuery } from "./use-media-query";
import type { StudioApi } from "./types";

const countLabel = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The `.ovl` block of the card's `.ov` row: `lead` (the phone view's button), the address pill and the document actions. */
export function DocHeader({ api, lead }: { api: StudioApi; lead?: ReactNode }) {
  const narrow = useMediaQuery("(max-width:900px)");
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
      {lead}
      <div className="addr" id="addrD" data-vert="" {...narrowProps}>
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
        <button className="ab wide" id="save2" hidden={!api.canSave} title="Save this drawing" onClick={() => api.setSaveOpen(true)}>
          <span className="ic">
            <Icon name="save" />
          </span>
          Save
        </button>
      </div>
    </div>
  );
}

/** Phone top row (`.mtop`). */
export function MobileTop({ api }: { api: StudioApi }) {
  const toggle = () => api.setDrawer(!api.drawer);
  return (
    <div className="mtop">
      <button className="gb" id="menu" aria-label="Open sidebar" onClick={toggle}>
        <Icon name="marks" />
      </button>
      <button className="addr" id="addrM" onClick={toggle}>
        <span className="ic">
          <Icon name="file" />
        </span>
        <span className="an">{api.docName}</span>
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
