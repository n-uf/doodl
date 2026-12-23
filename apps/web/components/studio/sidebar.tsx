"use client";

import { memo, useEffect, useMemo } from "react";
import { Icon, Logo } from "./icons";
import { ShapesExplorer } from "./shapes-explorer";
import { SidebarGrip } from "./sidebar-grip";
import { SidebarSplit } from "./sidebar-text";
import { SPACES, type PanelTab, type StudioApi } from "./types";
import type { MarkText } from "./use-mark-text";

interface PageRailProps {
  pageCount: number;
  page: number;
  shapeCounts: Record<number, number>;
  onGo: (page: number) => void;
}

/** One cheap chip per page; memoized so a 122-page PDF does not re-render on every shape or hover. */
const PageRail = memo(function PageRail({ pageCount, page, shapeCounts, onGo }: PageRailProps) {
  const chips = useMemo(
    () =>
      Array.from({ length: pageCount }, (_, i) => {
        const n = i + 1;
        const k = shapeCounts[n] ?? 0;
        return (
          <button
            type="button"
            key={n}
            className={"pgc" + (n === page ? " on" : "")}
            data-pg={n}
            aria-current={n === page ? "page" : undefined}
            tabIndex={n === page ? 0 : -1}
            title={`Page ${n}${k ? ` · ${k} shape${k === 1 ? "" : "s"}` : ""}`}
          >
            <b>{n}</b>
            {k ? <i /> : null}
          </button>
        );
      }),
    [pageCount, page, shapeCounts],
  );
  return (
    <div
      className="prail"
      id="prail"
      role="group"
      aria-label="Pages"
      style={{ maxHeight: 148, overflowY: "auto" }}
      onClick={(e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("[data-pg]");
        if (b) onGo(Number(b.dataset.pg));
      }}
      // one tab stop for the whole rail (the current page); the arrow keys, Home and End move between the chips
      onKeyDown={(e) => {
        const cur = (e.target as HTMLElement).closest<HTMLElement>("[data-pg]");
        if (!cur) return;
        const n = Number(cur.dataset.pg);
        const to =
          e.key === "ArrowRight" ? n + 1 : e.key === "ArrowLeft" ? n - 1 : e.key === "ArrowDown" ? n + 4 : e.key === "ArrowUp" ? n - 4 : e.key === "Home" ? 1 : e.key === "End" ? pageCount : 0;
        if (!to) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.querySelector<HTMLElement>(`[data-pg="${Math.max(1, Math.min(pageCount, to))}"]`)?.focus();
      }}
    >
      {chips}
    </div>
  );
});

export function Sidebar({ api, mark, open, onTextRoom }: { api: StudioApi; mark: MarkText; open: boolean; onTextRoom: (room: boolean) => void }) {
  const isPdf = api.doc === "pdf";
  // the list of documents scrolls: keep the one in the viewer in sight
  useEffect(() => {
    document.querySelector<HTMLElement>("#docs .dlist button.on")?.scrollIntoView({ block: "nearest" });
  }, [api.activePdfId, api.doc]);
  const { setDrawer, setPanel, panel } = api;
  const goToPage = api.pdf.goToPage;

  const togglePanel = (tab: PanelTab) => (e: React.MouseEvent) => {
    e.stopPropagation();
    if (panel === tab) setPanel(null);
    else {
      setPanel(tab);
      setDrawer(false);
    }
  };

  const openDoc = (kind: "memo" | "pdf") => {
    api.openDoc(kind);
    setDrawer(false);
  };

  return (
    <aside className="sb" id="sb" aria-label="Documents, tools and marks">
      <div className="sbtop">
        <a className="wm" href="#">
          <Logo />
          doodl
        </a>
        <button
          type="button"
          className="gb"
          id="undo"
          aria-label="Undo"
          title="Undo last change (⌘Z)"
          disabled={!api.canUndo}
          onClick={api.undo}
        >
          <Icon name="undo" />
        </button>
        <button
          type="button"
          className="gb"
          id="redo"
          aria-label="Redo"
          title="Redo (⇧⌘Z)"
          disabled={!api.canRedo}
          onClick={api.redo}
        >
          <Icon name="redo" />
        </button>
        <button
          type="button"
          className="gb"
          id="collapse"
          aria-label="Hide sidebar"
          title="Hide sidebar ( \ )"
          onClick={() => api.setCollapsed(true)}
        >
          <Icon name="sidebar" />
        </button>
      </div>

      <div className="exrow">
        <button type="button" className="expb" id="export" title="Copy the state as JSON" onClick={api.exportJson}>
          <span className="ic">
            <Icon name="export" />
          </span>
          <span>Export JSON</span>
        </button>
        <button
          type="button"
          className="expb sv"
          id="save"
          hidden={!api.canSave}
          title="Save this drawing"
          onClick={() => {
            setDrawer(false);
            api.setSaveOpen(true);
          }}
        >
          <span className="ic">
            <Icon name="save" />
          </span>
          <span>Save</span>
        </button>
      </div>

      <div>
        <div className="sh">Documents</div>
        <div className="docs" id="docs">
          {/* the list scrolls inside its own box, so many open documents never take the whole sidebar */}
          <div className="dlist">
            <button type="button" className={api.doc === "memo" ? "on" : undefined} onClick={() => openDoc("memo")}>
              <span className="ic">
                <Icon name="file" />
              </span>
              <span className="dn">doodl.n-uf.com</span>
              <span className="tag">WEB</span>
            </button>
            {api.pdfDocs.map((d) => (
              <div className="dprow" key={d.id}>
                <button
                  type="button"
                  className={isPdf && d.id === api.activePdfId ? "on" : undefined}
                  title={d.label ? `${d.name} · ${d.label}` : d.name}
                  onClick={() => {
                    api.openPdf(d.id);
                    setDrawer(false);
                  }}
                >
                  <span className="ic">
                    <Icon name="file" />
                  </span>
                  <span className="dn">{d.name}</span>
                  <span className="tag">PDF</span>
                </button>
                {d.own && (
                  <button type="button" className="dx" aria-label={`Close ${d.name}`} title="Close this PDF" onClick={() => api.closePdf(d.id)}>
                    <Icon name="close" />
                  </button>
                )}
              </div>
            ))}
          </div>
          <button
            type="button"
            className="add"
            id="openPdf"
            onClick={() => {
              api.pdf.openPicker();
              setDrawer(false);
            }}
          >
            <span className="ic">
              <Icon name="plus" />
            </span>
            Open PDF…
          </button>
        </div>
      </div>

      <div id="pagesec" hidden={!isPdf}>
        <div className="sh">
          <span className="sl">
            Pages <b id="pgn">{api.pdf.pageCount}</b>
          </span>
          <span className="ph">dot = has marks</span>
        </div>
        {isPdf && (
          <PageRail
            pageCount={api.pdf.pageCount}
            page={api.pdf.page}
            shapeCounts={api.pdf.shapeCounts}
            onGo={(n) => {
              goToPage(n);
              setDrawer(false);
            }}
          />
        )}
      </div>

      <SidebarSplit mark={mark} open={open} onRoom={onTextRoom} selected={api.selected?.shape.id ?? null}>
        <div className="msec">
          <div className="sh">
            <span className="sl">
              Shapes <b id="count">{api.count}</b>
            </span>
            <button
              type="button"
              className="clr"
              id="clearT"
              title="Clear all shapes on this document"
              disabled={api.count === 0}
              onClick={api.clear}
            >
              Clear
            </button>
          </div>
          <div className="mlist" id="mlist">
            <div className="mlist-in">
              <ShapesExplorer api={api} />
            </div>
          </div>
        </div>
      </SidebarSplit>

      <nav className="sblinks" aria-label="doodl links">
        <a href="/docs">Docs</a>
        <a href="https://github.com/n-uf/doodl" rel="noopener" target="_blank">
          GitHub
        </a>
        <a href="https://www.npmjs.com/package/@n-uf/doodl" rel="noopener" target="_blank">
          npm
        </a>
        <a href="https://n-uf.com" rel="noopener" target="_blank">
          n-uf
        </a>
      </nav>

      <div className="sbbot">
        <button
          type="button"
          className="gb"
          id="clear"
          aria-label="Clear all shapes"
          title="Clear all shapes"
          disabled={api.count === 0}
          onClick={api.clear}
        >
          <Icon name="trash" />
        </button>
        <div className="dots" id="dots" role="radiogroup" aria-label="Colour theme">
          {SPACES.map((s) => (
            <button
              type="button"
              key={s.id}
              className={"spd" + (api.space === s.id ? " on" : "")}
              style={{ "--c": s.color } as React.CSSProperties}
              role="radio"
              aria-checked={api.space === s.id}
              aria-label={s.name}
              title={s.name}
              onClick={() => api.setSpace(s.id)}
            />
          ))}
        </div>
        <button type="button" className="gb" id="theme" aria-label="Switch theme" onClick={api.toggleTheme}>
          <Icon name={api.theme === "dark" ? "sun" : "moon"} />
        </button>
        <button
          type="button"
          className="gb"
          id="bFx"
          aria-label="Marker FX"
          title="Marker FX"
          onClick={togglePanel("fx")}
        >
          <Icon name="fx" />
        </button>
        <button
          type="button"
          className="gb"
          id="bData"
          aria-label="Data"
          title="Data (JSON)"
          onClick={togglePanel("data")}
        >
          <Icon name="data" />
        </button>
        <button
          type="button"
          className="gb"
          id="bKeys"
          aria-label="Shortcuts"
          title="Shortcuts"
          onClick={togglePanel("keys")}
        >
          <Icon name="keys" />
        </button>
      </div>
      <SidebarGrip />
    </aside>
  );
}
