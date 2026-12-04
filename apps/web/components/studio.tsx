"use client";

/**
 * DOODL studio: the interactive part of the home page (app/page.tsx, which also renders the About text
 * as server HTML below it). Direction "Space": a workspace on a living gradient, a hideable sidebar
 * (documents, PDF pages, shapes), a floating document card and one frosted panel for tools and style.
 * Built on @n-uf/doodl (engine), @n-uf/doodl-react (memo canvas, page layers) and @n-uf/doodl-react-pdf.
 */

import React, { useCallback, useState } from "react";
import { BottomPanel, ToolRow } from "./studio/bottom-panel";
import { DocHeader, MobileTop } from "./studio/doc-header";
import { MemoDoc } from "./studio/memo-doc";
import { PdfBar } from "./studio/pdf-bar";
import { PdfDoc } from "./studio/pdf-doc";
import { SaveDialog } from "./studio/save-dialog";
import { Sidebar } from "./studio/sidebar";
import { StatusChip } from "./studio/status-chip";
import { StudioPanel } from "./studio/studio-panel";
import { Toast } from "./studio/toast";
import { useStudioController } from "./studio/use-studio";
import "./studio/studio.css";

export function Studio(): React.ReactElement {
  const { api, internal } = useStudioController();
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);

  // pointer position in page units, for the status chip
  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const t = e.target as Element;
      const pdfPage = t.closest?.<HTMLElement>(".pcont");
      const origin = pdfPage ?? t.closest?.<HTMLElement>("#memo");
      if (!origin) return setPointer(null);
      const r = origin.getBoundingClientRect();
      const z = pdfPage ? internal.pdfScale : 1;
      setPointer({ x: Math.round((e.clientX - r.left) / z), y: Math.round((e.clientY - r.top) / z) });
    },
    [internal.pdfScale],
  );

  const bar = <BottomPanel api={api} />;

  return (
    <section
      className={"dl app" + (api.collapsed ? " col" : "") + (api.drawer ? " dr" : "")}
      id="studio"
      data-theme={api.theme}
      data-space={api.space}
      data-doc={api.doc}
      aria-label="doodl studio"
    >
      <div className="scrim" id="scrim" onClick={() => api.setDrawer(false)} />
      <Sidebar api={api} />

      <div className="main">
        <MobileTop api={api} />
        <div className="card" id="card" ref={internal.cardRef}>
          <div className="ov">
            <DocHeader api={api} />
            <PdfBar api={api} />
          </div>
          <div
            className="desk"
            id="desk"
            ref={internal.deskRef}
            onPointerMove={onPointerMove}
            onPointerLeave={() => setPointer(null)}
          >
            <div className="stage" id="stage">
              <MemoDoc api={api} internal={internal} />
              <PdfDoc api={api} internal={internal} />
            </div>
          </div>
          <div
            id="flash"
            hidden={!api.flash}
            style={api.flash ? { left: api.flash.x, top: api.flash.y, width: api.flash.w, height: api.flash.h } : undefined}
          />
          <StatusChip api={api} pointer={pointer} />
          {!internal.isPhone && bar}
        </div>
        <div className="tray" id="tray">
          {internal.isPhone && (
            <>
              {bar}
              <ToolRow api={api} />
            </>
          )}
        </div>
      </div>

      <StudioPanel api={api} />
      <SaveDialog api={api} />
      <Toast api={api} />
      <input
        ref={internal.fileInputRef}
        type="file"
        accept="application/pdf"
        hidden
        onChange={(e) => internal.onFile(e.target.files?.[0])}
      />
    </section>
  );
}
