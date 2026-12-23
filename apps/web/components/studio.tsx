"use client";

/**
 * DOODL studio: the home page (app/page.tsx). Its default document is the home body from content/doodl/home.md,
 * server HTML handed in as `siteDoc`, markable in place. Direction "Space": a workspace on a living gradient, a hideable sidebar
 * (documents, PDF pages, shapes), a floating document card and one frosted panel for tools and style.
 * Built on @n-uf/doodl (engine), @n-uf/doodl-react (memo canvas, page layers) and @n-uf/doodl-react-pdf.
 */

import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { BottomPanel, ToolRow } from "./studio/bottom-panel";
import { DocHeader, MobileTop } from "./studio/doc-header";
import { MarkLine } from "./studio/mark-text-views";
import { MemoDoc } from "./studio/memo-doc";
import { PdfBar } from "./studio/pdf-bar";
import { PdfDoc } from "./studio/pdf-doc";
import { PhonePanel } from "./studio/phone-panel";
import { SaveDialog } from "./studio/save-dialog";
import { Sidebar } from "./studio/sidebar";
import { StatusChip } from "./studio/status-chip";
import { StudioPanel } from "./studio/studio-panel";
import { Toast } from "./studio/toast";
import type { StudioApi } from "./studio/types";
import { useFloatingLayout } from "./studio/use-floating-layout";
import { useKeepPlace } from "./studio/use-keep-place";
import { useMarkText } from "./studio/use-mark-text";
import { useLeaveOnChoice, usePhoneView } from "./studio/use-phone-view";
import { SmallPhone } from "./studio/small-phone";
import type { PhoneStageProps } from "./studio/phone-stage";
import { useStudioController, type StudioInternal } from "./studio/use-studio";
import "phone-pocket/small.css";
import "./studio/studio.css";
import "./studio/phone-view.css";

/** The phone frame and its CSS load with the first opening of the phone view. A load that fails leaves the view. */
const PhoneStage = lazy<React.ComponentType<PhoneStageProps>>(() =>
  import("./studio/phone-stage").then(
    (m) => ({ default: m.PhoneStage }),
    () => ({
      default: function NoPhone({ on, onEscape }: PhoneStageProps) {
        useEffect(() => {
          if (on) onEscape();
        }, [on, onEscape]);
        return null;
      },
    }),
  ),
);

/**
 * Applies the saved theme before the first paint (same key and shape as use-studio.ts `PREFS_KEY`), and says whether the
 * page is inside a frame, so a framed page never paints the small phone.
 */
const PREFS_SCRIPT = `(function(){try{var s=document.currentScript.parentElement;if(self!==top)s.setAttribute("data-framed","");var p=JSON.parse(localStorage.getItem("doodl-studio-prefs")||"{}");if(p.theme==="dark"||p.theme==="light")s.setAttribute("data-theme",p.theme);if(p.space==="dusk"||p.space==="ocean"||p.space==="sage")s.setAttribute("data-space",p.space);if(p.collapsed===true)s.classList.add("col");if(typeof p.sbw==="number"&&p.sbw>=220&&p.sbw<=480)s.style.setProperty("--sbw",p.sbw+"px")}catch(e){}})()`;

/** The status chip with the pointer position in page units. It owns the pointer state, so a mouse move re-renders only the chip. */
function PointerChip({ api, internal }: { api: StudioApi; internal: StudioInternal }): React.ReactElement {
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const scaleRef = useRef(internal.pdfScale);
  useEffect(() => {
    scaleRef.current = internal.pdfScale;
  });
  useEffect(() => {
    const desk = internal.deskRef.current;
    if (!desk) return;
    let raf = 0;
    let last: PointerEvent | null = null;
    const update = () => {
      raf = 0;
      const e = last;
      if (!e) return;
      const t = e.target as Element | null;
      const pdfPage = t?.closest?.<HTMLElement>(".pcont");
      const origin = pdfPage ?? t?.closest?.<HTMLElement>("#memo");
      if (!origin) return setPointer(null);
      const r = origin.getBoundingClientRect();
      const z = pdfPage ? scaleRef.current : 1;
      setPointer({ x: Math.round((e.clientX - r.left) / z), y: Math.round((e.clientY - r.top) / z) });
    };
    const move = (e: PointerEvent) => {
      last = e;
      if (!raf) raf = requestAnimationFrame(update);
    };
    const leave = () => {
      last = null;
      setPointer(null);
    };
    desk.addEventListener("pointermove", move, { passive: true });
    desk.addEventListener("pointerleave", leave);
    return () => {
      desk.removeEventListener("pointermove", move);
      desk.removeEventListener("pointerleave", leave);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [internal.deskRef]);
  return <StatusChip api={api} pointer={pointer} />;
}

export function Studio({ siteDoc }: { siteDoc: React.ReactNode }): React.ReactElement {
  const smallPhone = useRef<HTMLAnchorElement | null>(null);
  const phone = usePhoneView(smallPhone);
  const { api, internal } = useStudioController({ covered: phone.on });
  const rootRef = useRef<HTMLElement | null>(null);
  useFloatingLayout(rootRef, internal.cardRef);
  useKeepPlace(rootRef, internal.deskRef);
  const sideways = internal.isSideways;
  const handheld = internal.isPhone || sideways;
  // the text under the mark has one place at a time: the open sidebar where it has room, else a line over the document;
  // a phone has its own row in the bottom panel, or a line between the rails
  const mark = useMarkText(api);
  const sidebarOpen = !internal.isNarrow && !api.collapsed;
  const [sidebarRoom, setSidebarRoom] = useState(true);
  // The phone view changes none of this: what it covers it only makes invisible (phone-view.css), so the text's place,
  // the list's scroll and the room at the document's end are as they were on leaving.
  const sidebarApi = useLeaveOnChoice(phone, api);
  const { leave } = phone;
  const leaveFromPhone = useCallback(() => leave(true), [leave]);

  const bar = <BottomPanel api={api} />;

  return (
    <section
      ref={rootRef}
      className={"dl app" + (api.collapsed ? " col" : "") + (api.drawer ? " dr" : "")}
      id="studio"
      data-theme={api.theme}
      data-space={api.space}
      data-doc={api.doc}
      data-pv={phone.on ? "" : undefined}
      data-framed={phone.framed ? "" : undefined}
      aria-label="doodl studio"
      suppressHydrationWarning
    >
      {/* A dark-theme visitor must not see a light frame: this runs while the page is parsed, before the first paint,
          and sets the stored theme and colour theme on the section (React keeps the attributes it is given, the
          same values, once it has read the prefs after hydration). */}
      <script dangerouslySetInnerHTML={{ __html: PREFS_SCRIPT }} />
      <div className="scrim" id="scrim" onClick={() => api.setDrawer(false)} />
      <Sidebar api={sidebarApi} mark={mark} open={sidebarOpen} onTextRoom={setSidebarRoom} />

      <div className="main">
        {!sideways && <MobileTop api={api} />}
        <div className="card" id="card" ref={internal.cardRef}>
          {/* a phone held sideways has the tools in a rail before the document and the actions in one after it, also for the
              Tab key; studio.css has both in place from the first paint on */}
          {sideways && bar}
          <SmallPhone view={phone} linkRef={smallPhone} />
          {/* after the small phone in the tab order, and above the document that stays mounted under it */}
          {phone.opened && (
            <Suspense fallback={null}>
              <PhoneStage on={phone.on} onEscape={leaveFromPhone} small={smallPhone} />
            </Suspense>
          )}
          <div className="ov">
            <DocHeader api={api} />
            <PdfBar api={api} />
          </div>
          <div className="desk" id="desk" ref={internal.deskRef}>
            <div className="stage" id="stage">
              <MemoDoc api={api} internal={internal} siteDoc={siteDoc} />
              <PdfDoc api={api} internal={internal} />
            </div>
          </div>
          <div
            id="flash"
            hidden={!api.flash}
            style={api.flash ? { left: api.flash.x, top: api.flash.y, width: api.flash.w, height: api.flash.h } : undefined}
          />
          <PointerChip api={api} internal={internal} />
          {!handheld && <MarkLine mark={mark} on={mark.hasText && !(sidebarOpen && sidebarRoom)} />}
          {!handheld && bar}
        </div>
        <div className="tray" id="tray">
          {/* the box grows upwards out of the tray's fixed height, so the document never resizes */}
          <div className="tbox">
            {handheld && <PhonePanel api={api} mark={mark} sideways={sideways} styles={sideways ? null : bar} tools={<ToolRow api={api} />} />}
          </div>
        </div>
        {sideways && <MobileTop api={api} sideways />}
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
