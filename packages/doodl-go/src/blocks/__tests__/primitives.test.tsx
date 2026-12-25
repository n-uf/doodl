// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ANNOTATION_TOOL_DEFINITIONS, formatShortcut, type AnnotationToolId } from "@n-uf/doodl-react";
import React, { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ArrangeBackIcon,
  ArrangeBackwardIcon,
  ArrangeForwardIcon,
  ArrangeFrontIcon,
  CheckIcon,
  ChevronIcon,
  CloseIcon,
  CollapseAllIcon,
  CopyIcon,
  DownloadIcon,
  ExpandAllIcon,
  LocateIcon,
  MarginsIcon,
  MarkerFxIcon,
  MoreIcon,
  NoteIcon,
  RailToggleIcon,
  RedoIcon,
  RotateCcwIcon,
  RotateCwIcon,
  SearchIcon,
  ThemeAutoIcon,
  ThemeMoonIcon,
  ThemeSunIcon,
  ToolIcon,
  TouchIcon,
  TrashIcon,
  UndoIcon,
  UploadIcon,
} from "../icons";
import { DEFAULT_MARKER_SETTINGS, MarkerLook } from "../marker-look";
import { createEscapeStack, type EscapeStack } from "../../headless/shortcuts";
import { computePopoverPosition, EscapeStackProvider, Popover } from "../popover";
import { ShortcutsPanel } from "../shortcuts-panel";
import { ToastRegion, type ToastItem } from "../toast-region";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    disconnect() {}
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("icons", () => {
  it("renders all 15 annotation tool icons with 16x16 viewBox, dg-icon class, and tint/ink hooks", () => {
    const allTools: readonly AnnotationToolId[] = [
      "select",
      "text-highlight",
      "text-underline",
      "text-strikeout",
      "text-squiggly",
      "text-erase",
      "rect",
      "ellipse",
      "polygon",
      "line",
      "arrow",
      "text",
      "freehand",
      "highlighter",
      "eraser",
    ];

    act(() => {
      root.render(
        <div className="dg-root">
          {allTools.map((tool) => (
            <ToolIcon key={tool} tool={tool} data-tool={tool} />
          ))}
        </div>
      );
    });

    const svgs = host.querySelectorAll("svg.dg-icon");
    expect(svgs).toHaveLength(15);
    for (const svg of svgs) {
      expect(svg.getAttribute("viewBox")).toBe("0 0 16 16");
      expect(svg.getAttribute("aria-hidden")).toBe("true");
      expect(svg.getAttribute("focusable")).toBe("false");
    }
    expect(host.querySelectorAll(".dg-tool-ink").length).toBeGreaterThanOrEqual(10);
    expect(host.querySelectorAll(".dg-tool-tint").length).toBeGreaterThanOrEqual(2);
  });

  it("renders all studio chrome icons with dg-icon class", () => {
    const chromeIcons = [
      UndoIcon,
      RedoIcon,
      SearchIcon,
      CloseIcon,
      ChevronIcon,
      CopyIcon,
      LocateIcon,
      TrashIcon,
      MarginsIcon,
      MoreIcon,
      ThemeSunIcon,
      ThemeMoonIcon,
      ThemeAutoIcon,
      RailToggleIcon,
      TouchIcon,
      UploadIcon,
      DownloadIcon,
      MarkerFxIcon,
      ArrangeFrontIcon,
      ArrangeForwardIcon,
      ArrangeBackwardIcon,
      ArrangeBackIcon,
      RotateCcwIcon,
      RotateCwIcon,
      CheckIcon,
      ExpandAllIcon,
      CollapseAllIcon,
      NoteIcon,
    ];

    act(() => {
      root.render(
        <div className="dg-root">
          {chromeIcons.map((Icon, index) => (
            <Icon key={index} />
          ))}
        </div>
      );
    });

    expect(host.querySelectorAll("svg.dg-icon")).toHaveLength(chromeIcons.length);
  });
});

describe("Popover and computePopoverPosition", () => {
  it("normalizes CSS transform scale, clamps within [8, shell - pop - 8], and auto-flips on overflow", () => {
    // 2x CSS scale on shell: offset 600x400, bounding rect 1200x800 at (100, 50)
    const scaled = computePopoverPosition({
      anchorRect: { left: 100 + 20 * 2, top: 50 + 30 * 2, width: 40 * 2, height: 30 * 2 },
      shellRect: { left: 100, top: 50, width: 1200, height: 800 },
      shellOffsetWidth: 600,
      shellOffsetHeight: 400,
      popoverWidth: 200,
      popoverHeight: 120,
      placement: "bottom-start",
    });
    expect(scaled).toEqual({ left: 20, top: 66, placement: "bottom-start" });

    // Overflowing bottom -> flips to top-start
    const flippedUp = computePopoverPosition({
      anchorRect: { left: 100, top: 340, width: 40, height: 30 },
      shellRect: { left: 0, top: 0, width: 600, height: 400 },
      shellOffsetWidth: 600,
      shellOffsetHeight: 400,
      popoverWidth: 200,
      popoverHeight: 120,
      placement: "bottom-start",
    });
    expect(flippedUp.placement).toBe("top-start");
    expect(flippedUp.top).toBe(214);

    // Overflowing right edge -> clamped strictly to shellW - popW - 8
    const clampedRight = computePopoverPosition({
      anchorRect: { left: 560, top: 40, width: 30, height: 30 },
      shellRect: { left: 0, top: 0, width: 600, height: 400 },
      shellOffsetWidth: 600,
      shellOffsetHeight: 400,
      popoverWidth: 200,
      popoverHeight: 120,
      placement: "bottom-start",
    });
    expect(clampedRight.left).toBe(392);
    expect(clampedRight.top).toBe(76);

    // Safe fallback when offsetWidth === 0
    const zeroFallback = computePopoverPosition({
      anchorRect: { left: 10, top: 10, width: 30, height: 20 },
      shellRect: { left: 0, top: 0, width: 500, height: 400 },
      shellOffsetWidth: 0,
      shellOffsetHeight: 0,
      popoverWidth: 180,
      popoverHeight: 100,
      placement: "bottom-start",
    });
    expect(zeroFallback.left).toBe(10);
    expect(zeroFallback.top).toBe(36);
  });

  const escapeOn = (target: EventTarget): void =>
    act(() => void target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, composed: true })));

  it("closes through an escape stack, the last one opened first, and listens to no key itself", () => {
    const shellRef = createRef<HTMLDivElement>();
    const stack = createEscapeStack();
    const closed: string[] = [];
    const listen = vi.spyOn(window, "addEventListener");
    const popover = (name: string, open: boolean, escapeStack?: EscapeStack) => (
      <Popover open={open} onOpenChange={(next) => closed.push(`${name} ${next}`)} anchorRef={shellRef} shellRef={shellRef} ariaLabel={name} escapeStack={escapeStack}>
        <button type="button">{name}</button>
      </Popover>
    );
    // (one gets the stack from the studio it is in, and one is given it)
    const render = (first: boolean, second: boolean): void =>
      act(() =>
        root.render(
          <div ref={shellRef}>
            <EscapeStackProvider value={stack}>{popover("first", first)}</EscapeStackProvider>
            {popover("second", second, stack)}
          </div>
        )
      );
    render(false, false);
    expect(stack.run()).toBe(false);
    // The second in the page is opened first
    render(false, true);
    render(true, true);
    expect(listen.mock.calls.filter(([type]) => type === "keydown")).toEqual([]);
    escapeOn(host.querySelector("button")!);
    expect(closed).toEqual([]);
    expect(stack.run(["popover"])).toBe(true);
    expect(closed).toEqual(["first false"]);
    render(false, true);
    expect(stack.run(["findBar", "overlayMarginsSheet"])).toBe(false);
    expect(stack.run()).toBe(true);
    expect(closed).toEqual(["first false", "second false"]);
    render(false, false);
    expect(stack.run()).toBe(false);
  });

  it("without a stack takes Escape in its shell, on its anchor and in itself, and from nowhere else", () => {
    const shells = [createRef<HTMLDivElement>(), createRef<HTMLDivElement>()];
    const anchor = createRef<HTMLButtonElement>();
    const closed: number[] = [];
    act(() =>
      root.render(
        <>
          <button ref={anchor} type="button" />
          {shells.map((shellRef, at) => (
            <div key={at} ref={shellRef}>
              <input />
              <Popover open onOpenChange={() => closed.push(at)} anchorRef={at ? shellRef : anchor} shellRef={shellRef}>
                <i />
              </Popover>
            </div>
          ))}
        </>
      )
    );
    const heard = vi.fn();
    document.addEventListener("keydown", heard);
    for (const target of [document.body, window]) escapeOn(target);
    expect([closed, heard.mock.calls.length]).toEqual([[], 1]);
    escapeOn(shells[1]!.current!.querySelector("input")!);
    expect(closed).toEqual([1]);
    escapeOn(shells[0]!.current!.querySelector("i")!);
    escapeOn(anchor.current!);
    expect([closed, heard.mock.calls.length]).toEqual([[1, 0, 0], 1]);
    document.removeEventListener("keydown", heard);
  });

  it("dismisses on outside pointerdown and Escape (stopPropagation only when open)", () => {
    const shellRef = createRef<HTMLDivElement>();
    const anchorRef = createRef<HTMLButtonElement>();
    const onOpenChange = vi.fn();

    function Harness({ open }: { open: boolean }) {
      return (
        <div ref={shellRef} className="dg-shell">
          <button ref={anchorRef} type="button" className="dg-btn">
            Trigger
          </button>
          <Popover
            open={open}
            onOpenChange={onOpenChange}
            anchorRef={anchorRef}
            shellRef={shellRef}
            padded
            ariaLabel="Test popover"
          >
            <button type="button" className="dg-btn" data-inside="true">
              Inside
            </button>
          </Popover>
        </div>
      );
    }

    act(() => {
      root.render(<Harness open={false} />);
    });

    const pop = host.querySelector(".dg-float.dg-popover.dg-popover-pad") as HTMLDivElement;
    expect(pop).not.toBeNull();
    expect(pop.getAttribute("data-dg-open")).toBe("false");
    expect(pop.style.position).toBe("absolute");

    // Escape while closed must NOT stop propagation
    const docEscapeSpy = vi.fn();
    document.addEventListener("keydown", docEscapeSpy);
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(docEscapeSpy).toHaveBeenCalledTimes(1);
    expect(onOpenChange).not.toHaveBeenCalled();

    // Open popover and verify clicks inside anchor or popover do NOT dismiss
    act(() => {
      root.render(<Harness open={true} />);
    });
    expect(pop.getAttribute("data-dg-open")).toBe("true");

    act(() => {
      anchorRef.current!.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      host.querySelector('[data-inside="true"]')!.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    expect(onOpenChange).not.toHaveBeenCalled();

    // Outside pointerdown dismisses
    act(() => {
      document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);

    // Escape while open stops propagation and dismisses
    onOpenChange.mockClear();
    docEscapeSpy.mockClear();
    act(() => {
      host.querySelector('[data-inside="true"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(docEscapeSpy).not.toHaveBeenCalled();

    document.removeEventListener("keydown", docEscapeSpy);
  });
});

describe("MarkerLook", () => {
  it("renders 6 labeled sliders, emits updates, and restores DEFAULT_MARKER_SETTINGS on Reset", () => {
    const onChange = vi.fn();
    const custom = { ...DEFAULT_MARKER_SETTINGS, waveAmplitude: 4, edgeSegments: 14 };

    act(() => {
      root.render(<MarkerLook value={custom} onChange={onChange} />);
    });

    const head = host.querySelector(".dg-popover-head")!;
    expect(head.textContent).toContain("Marker look");

    const sliders = [...host.querySelectorAll("label.dg-slider")];
    expect(sliders).toHaveLength(6);
    expect(sliders.map((s) => s.querySelector(".dg-slider-label")?.textContent)).toEqual([
      "Wave",
      "Edge",
      "Taper",
      "Capsule",
      "Glow",
      "Main",
    ]);

    const waveInput = sliders[0]!.querySelector("input.dg-range") as HTMLInputElement;
    expect(waveInput.value).toBe("4");
    expect(sliders[0]!.querySelector(".dg-value")?.textContent).toBe("4.0");

    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(waveInput, "2.5");
      waveInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).toHaveBeenCalledWith({ ...custom, waveAmplitude: 2.5 });

    onChange.mockClear();
    const resetBtn = head.querySelector("button.dg-btn") as HTMLButtonElement;
    act(() => resetBtn.click());
    expect(onChange).toHaveBeenCalledWith(DEFAULT_MARKER_SETTINGS);
  });
});

describe("ShortcutsPanel", () => {
  it("reads canonical tool shortcuts from ANNOTATION_TOOL_DEFINITIONS and adapts by platform and mode", () => {
    act(() => {
      root.render(<ShortcutsPanel mode="text" isMac={true} />);
    });

    const panel = host.querySelector("div.dg-pane.dg-keys")!;
    expect(panel).not.toBeNull();

    const expectedTools = ANNOTATION_TOOL_DEFINITIONS.filter((t) => Boolean(t.shortcut));
    for (const tool of expectedTools) {
      expect(panel.textContent).toContain(tool.label);
      expect(panel.textContent).toContain(formatShortcut(tool.shortcut!));
    }

    expect(panel.textContent).toContain("⌘Z");
    expect(panel.textContent).toContain("⇧⌘Z");
    expect(panel.textContent).not.toContain("Find in PDF");

    // Windows / non-Mac in PDF mode
    act(() => {
      root.render(<ShortcutsPanel mode="pdf" isMac={false} />);
    });
    expect(panel.textContent).toContain("Ctrl+Z");
    expect(panel.textContent).toContain("Ctrl+Y");
    expect(panel.textContent).toContain("Document");
    expect(panel.textContent).toContain("Find in PDF");
    expect(panel.textContent).toContain("Ctrl+F");
    // Each letter is said once: M is the text highlighter's, and nothing else has it
    const letters = [...panel.querySelectorAll("kbd")].map((key) => key.textContent!).filter((key) => /^[A-Z]$/.test(key));
    expect(letters.length).toBe(new Set(letters).size);
  });
});

describe("ToastRegion", () => {
  it("sets polite vs assertive ARIA roles, fires action/dismiss, and auto-dismisses with hover pause", () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    const onUndo = vi.fn();

    const infoToast: ToastItem = {
      id: "t1",
      message: "Deleted annotation",
      tone: "info",
      action: { label: "Undo", onClick: onUndo },
    };

    act(() => {
      root.render(<ToastRegion toast={infoToast} onDismiss={onDismiss} durationMs={3000} />);
    });

    const region = host.querySelector("div.dg-float.dg-toast")!;
    expect(region.getAttribute("data-dg-open")).toBe("true");
    expect(region.getAttribute("role")).toBe("status");
    expect(region.getAttribute("aria-live")).toBe("polite");

    // Hover pauses auto-dismiss (React synthesizes onMouseEnter from mouseover)
    act(() => {
      region.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    // Pointer leave resumes auto-dismiss
    act(() => {
      region.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    });
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);

    // Focus pauses auto-dismiss and blur resumes it
    onDismiss.mockClear();
    act(() => {
      root.render(
        <ToastRegion
          toast={{ id: "t2", message: "Copied", tone: "success" }}
          onDismiss={onDismiss}
          durationMs={3000}
        />
      );
    });
    const dismissBtnForFocus = region.querySelector("button.dg-btn.dg-btn-icon") as HTMLButtonElement;
    act(() => {
      dismissBtnForFocus.focus();
    });
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => {
      dismissBtnForFocus.blur();
    });
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);

    // Re-render infoToast to test Action button callback
    act(() => {
      root.render(<ToastRegion toast={infoToast} onDismiss={onDismiss} durationMs={3000} />);
    });
    const actionBtn = [...region.querySelectorAll("button.dg-btn")].find((b) => b.textContent === "Undo") as HTMLButtonElement;
    act(() => actionBtn.click());
    expect(onUndo).toHaveBeenCalledTimes(1);

    // Error toast uses assertive role="alert" and does NOT auto-dismiss
    onDismiss.mockClear();
    act(() => {
      root.render(
        <ToastRegion
          toast={{ id: "e1", message: "Import failed", tone: "error" }}
          onDismiss={onDismiss}
          durationMs={2000}
        />
      );
    });
    expect(region.getAttribute("role")).toBe("alert");
    expect(region.getAttribute("aria-live")).toBe("assertive");
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onDismiss).not.toHaveBeenCalled();

    // Dismiss button triggers onDismiss
    const closeBtn = region.querySelector("button.dg-btn.dg-btn-icon") as HTMLButtonElement;
    act(() => closeBtn.click());
    expect(onDismiss).toHaveBeenCalledTimes(1);

    // Closed state when toast is null
    act(() => {
      root.render(<ToastRegion toast={null} onDismiss={onDismiss} />);
    });
    expect(region.getAttribute("data-dg-open")).toBe("false");
  });
});

describe("Stage 3C-base static structural invariants", () => {
  it("contains zero forbidden imports or banned styling/runtime primitives in src/blocks/*.tsx", () => {
    const blocksDir = dirname(dirname(fileURLToPath(import.meta.url)));
    const sourceFiles = readdirSync(blocksDir).filter((name) => name.endsWith(".tsx"));
    expect(sourceFiles.length).toBeGreaterThanOrEqual(6);

    const forbiddenImportPatterns = [
      /from\s+["'][^"']*doodl-react-pdf/,
      /from\s+["'][^"']*react-pdf/,
      /from\s+["'][^"']*pdfjs-dist/,
      /from\s+["'][^"']*\/pdf\b/,
      /import\s+[^;\n]*\.css["']/,
    ];
    const baseOnlyFiles = new Set([
      "icons.tsx",
      "popover.tsx",
      "leader-line.tsx",
      "marker-look.tsx",
      "shortcuts-panel.tsx",
      "toast-region.tsx",
    ]);
    const forbiddenPrimitives = [
      /position:\s*["']?fixed\b/,
      /outline:\s*["']?(none|0)\b/,
      /\b100d?vh\b/,
      /window\.alert\b/,
      /\btransitionend\b/,
    ];

    for (const file of sourceFiles) {
      const content = readFileSync(join(blocksDir, file), "utf8");
      for (const pattern of forbiddenImportPatterns) {
        expect(content, `${file} matched forbidden import ${pattern}`).not.toMatch(pattern);
      }
      if (baseOnlyFiles.has(file)) {
        expect(content, `${file} matched forbidden import headless`).not.toMatch(/from\s+["'][^"']*headless/);
      }
      for (const pattern of forbiddenPrimitives) {
        expect(content, `${file} matched forbidden primitive ${pattern}`).not.toMatch(pattern);
      }
    }
  });
});
