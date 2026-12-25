"use client";

import { useDocument } from "@n-uf/doodl-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode, type Ref, type RefObject } from "react";
import { downloadBlob } from "../headless/export-page";
import { guardAriaDisabled } from "../headless/shortcuts";
import type { DoodleGoMode, StudioController, StudioMenuItem, StudioPdfSlice, StudioTheme } from "../headless/types";
import { CopyIcon, DownloadIcon, MarginsIcon, MoreIcon, RedoIcon, SearchIcon, ThemeAutoIcon, ThemeMoonIcon, ThemeSunIcon, TrashIcon, UndoIcon, UploadIcon } from "./icons";
import { Popover } from "./popover";

export interface StudioBarProps {
  readonly controller: StudioController;
  /** The studio's shell: menus stay inside it. */
  readonly shellRef: RefObject<HTMLElement | null>;
  /** Default `"Untitled"`. */
  readonly title?: ReactNode;
  /** In place of the title. */
  readonly titleSlot?: ReactNode;
  readonly startSlot?: ReactNode;
  readonly endSlot?: ReactNode;
  /** Pages and zoom of the PDF mode. They come from outside, as nothing here knows of a PDF package. */
  readonly pdfControls?: ReactNode;
  /** Whether the margins are shown now (`controller.marginsOpen` can be `null`). */
  readonly isMarginsOpen: boolean;
  /** Default `true`. `false`: there are none, and no button for them. */
  readonly hasMargins?: boolean;
  /** The button of the margins, which takes the focus back when they close. */
  readonly marginsButtonRef?: Ref<HTMLButtonElement>;
  readonly markCount: number;
  /** The host's own items at the end of the menu. With some, the menu is there at every width. */
  readonly overflowMenuItems?: readonly StudioMenuItem[];
  /** Says what came of a copy or an export: for a toast. `tone` is there when it failed. */
  readonly onNotify?: (message: string, tone?: "error") => void;
  readonly className?: string;
}

const MODE_LABELS: Readonly<Record<DoodleGoMode, string>> = { pdf: "PDF", text: "Text" };
const THEMES = {
  light: { next: "dark", Icon: ThemeSunIcon },
  dark: { next: "system", Icon: ThemeMoonIcon },
  system: { next: "light", Icon: ThemeAutoIcon },
} as const satisfies Record<StudioTheme, { readonly next: StudioTheme; readonly Icon: typeof ThemeSunIcon }>;

const ariaDisabled = (isDisabled: boolean): "true" | undefined => (isDisabled ? "true" : undefined);

// ---------------------------------------------------------------------------
// Menus
// ---------------------------------------------------------------------------

interface MenuProps {
  readonly label: string;
  readonly isOpen: boolean;
  readonly setOpen: (isOpen: boolean) => void;
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
  readonly shellRef: RefObject<HTMLElement | null>;
  readonly children: ReactNode;
}

/** The focus goes into the menu, moves by the arrow keys, and back to the button when it closes. */
function Menu({ label, isOpen, setOpen, triggerRef, shellRef, children }: MenuProps): ReactElement {
  const listRef = useRef<HTMLDivElement>(null);
  /** The next item that can have the focus: one that is not shown at this width cannot. */
  const focusFrom = (at: number, step: 1 | -1): void => {
    const items = [...listRef.current!.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    for (let i = 0, index = at; i < items.length; i++, index += step) {
      const item = items[(index + items.length) % items.length]!;
      item.focus({ preventScroll: true });
      if (item.matches(":focus")) return item.scrollIntoView?.({ block: "nearest" });
    }
  };
  useEffect(() => {
    if (!isOpen) return;
    const [list, trigger] = [listRef.current!, triggerRef.current];
    focusFrom(0, 1);
    return () => {
      if (list.querySelector(":focus")) trigger?.focus({ preventScroll: true });
    };
  }, [isOpen, triggerRef]);
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Tab") return setOpen(false);
    const items = [...listRef.current!.querySelectorAll('[role="menuitem"]')];
    const at = items.findIndex((item) => item.matches(":focus"));
    const move = { ArrowDown: [at + 1, 1], ArrowUp: [at < 0 ? -1 : at - 1, -1], Home: [0, 1], End: [items.length - 1, -1] }[event.key] as [number, 1 | -1] | undefined;
    if (!move) return;
    event.preventDefault();
    focusFrom(...move);
  };
  return (
    <Popover role="menu" ariaLabel={label} open={isOpen} onOpenChange={setOpen} anchorRef={triggerRef} shellRef={shellRef} placement="bottom-end">
      <div ref={listRef} className="dg-menu" role="none" onKeyDown={onKeyDown}>
        {children}
      </div>
    </Popover>
  );
}

function MenuItem({ item: { label, icon, isDisabled = false, isDanger, onSelect }, close, className }: { readonly item: StudioMenuItem; readonly close: () => void; readonly className?: string }): ReactElement {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className={["dg-menu-item", isDanger && "dg-btn-danger", className].filter(Boolean).join(" ")}
      aria-disabled={ariaDisabled(isDisabled)}
      onClick={guardAriaDisabled(() => {
        close();
        onSelect();
      })}
    >
      {icon}
      <span className="dg-menu-label">{label}</span>
    </button>
  );
}

/** Pages, view, zoom and fit, for a bar that has no room for them. The menu stays open: one presses these more than once. */
function PdfMenuLines({ pdf }: { readonly pdf: StudioPdfSlice }): ReactElement {
  const { page, pageCount, viewMode, scale, fitMode, isFitActive } = pdf;
  const step = (label: string, sign: string, onStep: () => void, isDisabled = false): ReactElement => (
    <button type="button" role="menuitem" tabIndex={-1} className="dg-btn dg-btn-icon" aria-label={label} title={label} aria-disabled={ariaDisabled(isDisabled)} onClick={guardAriaDisabled(onStep)}>
      {sign}
    </button>
  );
  return (
    <>
      <div className="dg-menu-line" role="group" aria-label="Page">
        <span className="dg-menu-label">
          Page {page} / {pageCount}
        </span>
        {step("Previous page", "‹", () => pdf.goToPage(page - 1), page <= 1)}
        {step("Next page", "›", () => pdf.goToPage(page + 1), page >= pageCount)}
      </div>
      <div className="dg-menu-line" role="group" aria-label="View">
        <span className="dg-menu-label">View</span>
        <div className="dg-seg">
          {(["scroll", "single"] as const).map((view) => (
            <button key={view} type="button" role="menuitem" tabIndex={-1} className="dg-seg-item" aria-pressed={viewMode === view} onClick={() => pdf.setViewMode(view)}>
              {view === "scroll" ? "Scroll" : "Single"}
            </button>
          ))}
        </div>
      </div>
      <div className="dg-menu-line" role="group" aria-label="Zoom">
        <span className="dg-menu-label">Zoom</span>
        {step("Zoom out", "−", pdf.zoomOut)}
        <button type="button" role="menuitem" tabIndex={-1} className="dg-btn" aria-label="Reset zoom" title="Reset zoom" onClick={pdf.resetZoom}>
          <span className="dg-value">{Math.round(scale * 100)}%</span>
        </button>
        {step("Zoom in", "+", pdf.zoomIn)}
      </div>
      <div className="dg-menu-line" role="group" aria-label="Fit">
        <span className="dg-menu-label">Fit</span>
        <button type="button" role="menuitem" tabIndex={-1} className="dg-btn dg-btn-outline" aria-pressed={isFitActive} onClick={pdf.cycleFit}>
          {{ width: "Width", height: "Height", page: "Page" }[fitMode]}
        </button>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// The bar
// ---------------------------------------------------------------------------

export function StudioBar({
  controller,
  shellRef,
  title,
  titleSlot,
  startSlot,
  endSlot,
  pdfControls,
  isMarginsOpen,
  hasMargins = true,
  marginsButtonRef,
  markCount,
  overflowMenuItems = [],
  onNotify,
  className,
}: StudioBarProps): ReactElement {
  const { doc, mode, modes, history, theme, setTheme, pdf } = controller;
  const { readOnly } = useDocument(doc);
  const exportButton = useRef<HTMLButtonElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const [openMenu, setOpenMenu] = useState<"export" | "more" | null>(null);
  const close = (): void => setOpenMenu(null);

  const isPdf = mode === "pdf";
  const isPdfReady = isPdf && pdf?.status === "ready";
  const { next: nextTheme, Icon: ThemeIcon } = THEMES[theme];
  const themeLabel = `Theme: ${theme}`;

  const run = async (job: () => void | Promise<void>, done: string, failed: string): Promise<void> => {
    try {
      await job();
      onNotify?.(done);
    } catch (error) {
      console.warn(`[doodl-go] ${failed}:`, error);
      onNotify?.(failed, "error");
    }
  };
  const exportAs = (format: "svg" | "png") => (): void =>
    void run(async () => downloadBlob(await controller.exportPage(format), `doodl.${format}`), `${format.toUpperCase()} exported`, `Could not export the ${format.toUpperCase()}`);
  const exportItems: readonly StudioMenuItem[] = [
    { id: "copy-json", label: "Copy JSON", icon: <CopyIcon />, onSelect: () => void run(() => navigator.clipboard.writeText(controller.exportJSON()), "JSON copied", "Could not copy the JSON") },
    {
      id: "download-json",
      label: "Download JSON",
      icon: <DownloadIcon />,
      onSelect: () => void run(() => downloadBlob(new Blob([controller.exportJSON()], { type: "application/json" }), "doodl.json"), "JSON downloaded", "Could not download the JSON"),
    },
    { id: "export-svg", label: "Export SVG", icon: <DownloadIcon />, onSelect: exportAs("svg") },
    { id: "export-png", label: "Export PNG", icon: <DownloadIcon />, onSelect: exportAs("png") },
  ];
  const clearItem: StudioMenuItem = { id: "clear", label: "Clear", icon: <TrashIcon />, isDanger: true, isDisabled: readOnly, onSelect: () => void controller.clear() };
  const openItem: StudioMenuItem | false = isPdf && !!pdf && { id: "open-pdf", label: "Open PDF", icon: <UploadIcon />, isDisabled: readOnly, onSelect: pdf.openPicker };
  const themeItem: StudioMenuItem = { id: "theme", label: themeLabel, icon: <ThemeIcon />, onSelect: () => setTheme(nextTheme) };

  return (
    <>
      <header className={className ? `dg-bar ${className}` : "dg-bar"}>
        <div className="dg-bar-start">
          {titleSlot ?? <span className="dg-title dg-hide-sm">{title ?? "Untitled"}</span>}
          {startSlot}
          {modes.length > 1 && (
            <div className="dg-seg" role="group" aria-label="Mode">
              {modes.map((one) => (
                <button key={one} type="button" className="dg-seg-item" aria-pressed={mode === one} onClick={() => controller.setMode(one)}>
                  {MODE_LABELS[one]}
                </button>
              ))}
            </div>
          )}
        </div>
        {/* (where there is no room for them, the menu has them) */}
        <div className="dg-bar-center dg-hide-md dg-hide-short">{isPdf && pdfControls}</div>
        {/* (at the right also where the centre, which fills the bar, is hidden) */}
        <div className="dg-bar-end" style={{ marginLeft: "auto" }}>
          {isPdfReady && (
            <button type="button" className="dg-btn dg-btn-icon" aria-label="Find" title="Find" aria-pressed={pdf.find.isOpen} onClick={() => pdf.setFindOpen(!pdf.find.isOpen)}>
              <SearchIcon />
            </button>
          )}
          {/* Before the history: what comes and goes with the mode moves none of the buttons after it. */}
          {openItem && (
            <button type="button" className="dg-btn dg-hide-md" aria-disabled={ariaDisabled(readOnly)} onClick={guardAriaDisabled(openItem.onSelect)}>
              Open PDF
            </button>
          )}
          <div className="dg-set" role="group" aria-label="History">
            {/* (the history of a read-only document still says that there are steps, and takes none) */}
            <button type="button" className="dg-btn dg-btn-icon" aria-label="Undo" title="Undo" aria-disabled={ariaDisabled(readOnly || !history.canUndo)} onClick={guardAriaDisabled(() => controller.undo())}>
              <UndoIcon />
            </button>
            <button type="button" className="dg-btn dg-btn-icon" aria-label="Redo" title="Redo" aria-disabled={ariaDisabled(readOnly || !history.canRedo)} onClick={guardAriaDisabled(() => controller.redo())}>
              <RedoIcon />
            </button>
          </div>
          <button type="button" className="dg-btn dg-hide-lg" aria-disabled={ariaDisabled(readOnly)} onClick={guardAriaDisabled(clearItem.onSelect)}>
            Clear
          </button>
          <button ref={exportButton} type="button" className="dg-btn dg-hide-lg" aria-haspopup="menu" aria-expanded={openMenu === "export"} onClick={() => setOpenMenu(openMenu === "export" ? null : "export")}>
            Export
          </button>
          <button type="button" className="dg-btn dg-btn-icon dg-hide-sm" aria-label={themeLabel} title={themeLabel} onClick={themeItem.onSelect}>
            <ThemeIcon />
          </button>
          {hasMargins && (
            <button ref={marginsButtonRef} type="button" className="dg-btn dg-btn-outline" aria-label={`Margins, ${markCount}`} title="Margins" aria-pressed={isMarginsOpen} onClick={() => controller.setMarginsOpen(!isMarginsOpen)}>
              <MarginsIcon />
              <span className="dg-hide-sm">Margins</span>
              <span className="dg-count">{markCount}</span>
            </button>
          )}
          {endSlot}
          {/* `dg-only-lg`, as Clear and Export leave the bar at `lg`: with `dg-only-md` they would be nowhere in between. */}
          <button
            ref={moreButton}
            type="button"
            className={overflowMenuItems.length ? "dg-btn dg-btn-icon" : "dg-btn dg-btn-icon dg-only-lg"}
            aria-label="More"
            title="More"
            aria-haspopup="menu"
            aria-expanded={openMenu === "more"}
            onClick={() => setOpenMenu(openMenu === "more" ? null : "more")}
          >
            <MoreIcon />
          </button>
        </div>
      </header>
      {/* Beside the bar, not in it: over the margins, where these lie over the document. */}
      <Menu label="Export" isOpen={openMenu === "export"} setOpen={(isOpen) => setOpenMenu(isOpen ? "export" : null)} triggerRef={exportButton} shellRef={shellRef}>
        {exportItems.map((item) => (
          <MenuItem key={item.id} item={item} close={close} />
        ))}
      </Menu>
      <Menu label="More" isOpen={openMenu === "more"} setOpen={(isOpen) => setOpenMenu(isOpen ? "more" : null)} triggerRef={moreButton} shellRef={shellRef}>
        <div className="dg-menu-part dg-only-lg" role="none">
          {isPdfReady && (
            <>
              <PdfMenuLines pdf={pdf} />
              <div className="dg-menu-rule" role="separator" />
            </>
          )}
          {openItem && <MenuItem item={openItem} close={close} />}
          {exportItems.map((item) => (
            <MenuItem key={item.id} item={item} close={close} />
          ))}
          <MenuItem item={themeItem} close={close} className="dg-only-sm" />
          <MenuItem item={clearItem} close={close} />
          {overflowMenuItems.length > 0 && <div className="dg-menu-rule" role="separator" />}
        </div>
        {overflowMenuItems.map((item) => (
          <MenuItem key={item.id} item={item} close={close} />
        ))}
      </Menu>
    </>
  );
}
