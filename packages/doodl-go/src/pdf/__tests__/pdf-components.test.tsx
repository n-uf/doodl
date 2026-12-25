// @vitest-environment jsdom
/** The PDF blocks. `react-pdf` is a stand-in: a document of three pages, each a box with a text layer. */
import { createAnnotationDocument } from "@n-uf/doodl-react";
import React, { act, createRef, StrictMode, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PdfControls, type PdfControlsProps } from "../pdf-controls";
import { PdfDesk, type PdfDeskProps } from "../pdf-desk";
import { PdfFindBar, type PdfFindBarProps } from "../pdf-find-bar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface DocumentProps {
  children: React.ReactNode;
  file: unknown;
  suspense?: boolean;
  onLoadSuccess: (pdf: { numPages: number }) => void;
  onLoadError: (error: Error) => void;
  onPassword: (callback: (password: string | null) => void, reason: number) => void;
}
const fake = vi.hoisted(() => ({
  /** The peers that were imported */
  loads: [] as string[],
  document: vi.fn<(props: unknown) => void>(),
  mode: "load" as "load" | "throw" | "fail" | "wait",
  options: { workerSrc: "pdf.worker.mjs" } as { workerSrc?: string; workerPort?: unknown },
}));
vi.mock("pdfjs-dist", () => (fake.loads.push("pdfjs-dist"), { GlobalWorkerOptions: fake.options }));
vi.mock("react-pdf", () => (fake.loads.push("react-pdf"), {
  pdfjs: { version: "0", GlobalWorkerOptions: fake.options },
  Document: (props: DocumentProps) => {
    fake.document(props);
    if (fake.mode === "throw") throw new Error("react-pdf threw");
    useEffect(() => {
      if (fake.mode === "load") props.onLoadSuccess({ numPages: 3 });
      if (fake.mode === "fail") props.onLoadError(new Error("Invalid PDF structure"));
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return <div className="react-pdf__Document">{props.children}</div>;
  },
  Page: ({ pageNumber, onRenderSuccess }: { pageNumber: number; onRenderSuccess: (page: object) => void }) => {
    useEffect(() => {
      onRenderSuccess({ width: 600, height: 800, originalWidth: 600, originalHeight: 800 });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return (
      <div className="react-pdf__Page" data-page-number={pageNumber}>
        <div className="react-pdf__Page__textContent" />
      </div>
    );
  },
}));

let host: HTMLDivElement;
let root: Root;
/** Lets react-pdf, which comes with the first source, arrive */
const settle = (): Promise<void> => act(() => vi.dynamicImportSettled());
const render = async (element: React.ReactElement): Promise<void> => {
  await act(async () => root.render(element));
  await settle();
};
const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => host.querySelector<T>(selector)!;
const $$ = (selector: string): HTMLElement[] => [...host.querySelectorAll<HTMLElement>(selector)];
const button = (name: string): HTMLButtonElement => $$("button").find((one) => (one.getAttribute("aria-label") ?? one.textContent!).trim() === name) as HTMLButtonElement;
const press = (element: HTMLElement): void => act(() => element.click());
const key = (element: HTMLElement, name: string, init: KeyboardEventInit = {}): KeyboardEvent => {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init });
  act(() => void element.dispatchEvent(event));
  return event;
};
const type = (input: HTMLInputElement, value: string): void =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
/** Every element of the package's own has a class of its own */
const expectClasses = (): void => {
  for (const element of $$("button, input, span, p, svg")) expect(element.getAttribute("class"), element.outerHTML).toMatch(/\bdg-/);
};

beforeEach(() => {
  fake.document.mockClear();
  fake.mode = "load";
  fake.options.workerSrc = "pdf.worker.mjs";
  delete fake.options.workerPort;
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return new Proxy({ canvas: this } as Record<string, unknown>, { get: (target, name: string) => (name in target ? target[name] : name === "write" ? undefined : () => ({ width: 1 })) }) as never;
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("PdfDesk", () => {
  const doc = () => createAnnotationDocument({ history: { mode: "per-page" }, pages: [{ id: "1" }] });
  const desk = <T extends Partial<PdfDeskProps>>(props = {} as T) => ({ doc: doc(), source: "/a.pdf" as PdfDeskProps["source"], scale: 1, worker: "/w.mjs", ...props });
  const pages = () => $$(".dg-paper").map((paper) => paper.dataset.dgPageNumber);
  const frames = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

  // (the first test of this file: a module is imported once)
  it("offers to open a PDF, and loads and sets up nothing before", async () => {
    const onSelectFile = vi.fn();
    const fileInputRef = createRef<HTMLInputElement>();
    await render(<PdfDesk {...desk({ source: null, onSelectFile, fileInputRef })} />);
    expect($(".dg-state-title").textContent).toBe("No PDF open");
    expect(fake.loads).toEqual([]);
    expect(fake.document).not.toHaveBeenCalled();
    expect(fake.options.workerSrc).toBe("pdf.worker.mjs");
    expectClasses();
    const input = $<HTMLInputElement>("input[type=file]");
    expect(fileInputRef.current).toBe(input);
    expect(input).toMatchObject({ accept: "application/pdf,.pdf", hidden: true });
    const picked = vi.spyOn(input, "click").mockImplementation(() => {});
    press(button("Open PDF"));
    expect(picked).toHaveBeenCalledTimes(1);
    const file = new File(["%PDF"], "a.pdf");
    Object.defineProperty(input, "files", { value: [file] });
    act(() => void input.dispatchEvent(new Event("change", { bubbles: true })));
    expect(onSelectFile).toHaveBeenCalledExactlyOnceWith(file);
  });

  it("opens nothing when it is read-only, and shows the host's empty state", async () => {
    await render(<PdfDesk {...desk({ source: null, readOnly: true })} />);
    expect($$("button, input")).toEqual([]);
    await render(<PdfDesk {...desk({ source: null, emptySlot: <em>Drop a file</em> })} />);
    expect($(".dg-desk > em").textContent).toBe("Drop a file");
    expect($(".dg-state")).toBeNull();
    await render(<PdfDesk {...desk({ source: null })}><b>over the desk</b></PdfDesk>);
    expect($(".dg-desk > b")).not.toBeNull();
  });

  it("says that the worker is missing, without a <Document>, and tries again", async () => {
    const onPdfError = vi.fn();
    await render(<PdfDesk {...desk({ worker: { type: "external" }, onPdfError })} />);
    expect($("[role=alert]").textContent).toContain("PDF worker is not configured");
    expect(onPdfError).toHaveBeenCalledTimes(1);
    expect(fake.document).not.toHaveBeenCalled();
    expect(button("Open another PDF")).toBeDefined();
    fake.options.workerSrc = "/host.mjs";
    press(button("Retry"));
    await settle();
    expect($("[role=alert]")).toBeNull();
    expect(pages()).toEqual(["1"]);
  });

  it("shows its own loading state, also while react-pdf itself is loaded", async () => {
    fake.mode = "wait";
    act(() => root.render(<PdfDesk {...desk()} />));
    expect(fake.document).not.toHaveBeenCalled();
    expect($(".dg-state[role=status] .dg-progress")).not.toBeNull();
    await settle();
    expect(fake.loads).toEqual(["pdfjs-dist", "react-pdf"]);
    expect(fake.document).toHaveBeenCalledWith(expect.objectContaining({ suspense: false, file: "/a.pdf" }));
    expect($(".dg-state[role=status] .dg-progress")).not.toBeNull();
    expect($(".dg-scroll").dataset.dgOpen).toBe("false");
  });

  it.each([["fail", "Invalid PDF structure"], ["throw", "react-pdf threw"]] as const)("shows an error of its own when <Document> does %s", async (mode, message) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.mode = mode;
    const onPdfError = vi.fn();
    await render(<><i>host</i><PdfDesk {...desk({ onPdfError })} /></>);
    expect($("i").textContent).toBe("host");
    expect($(".dg-state[role=alert]").textContent).toContain(message);
    expect(onPdfError).toHaveBeenCalledExactlyOnceWith(message);
    expectClasses();
    fake.mode = "load";
    press(button("Retry"));
    await settle();
    expect(pages()).toEqual(["1"]);
  });

  describe("for a PDF with a password", () => {
    const form = () => $<HTMLFormElement>("form.dg-state[role=region][aria-label='PDF password']");
    const field = () => $<HTMLInputElement>("input[type=password].dg-field");
    /** What react-pdf was given last */
    const given = () => fake.document.mock.lastCall![0] as DocumentProps;
    const ask = (callback: (password: string | null) => void, reason: number, by = given()) => act(() => by.onPassword(callback, reason));
    const windowPrompt = vi.fn();
    beforeEach(() => {
      fake.mode = "wait";
      windowPrompt.mockClear();
      vi.stubGlobal("prompt", windowPrompt);
    });
    afterEach(() => expect(windowPrompt).not.toHaveBeenCalled());

    it("asks for it on the desk, again for a wrong one, and is gone once the PDF is open", async () => {
      const callback = vi.fn();
      await render(<PdfDesk {...desk()} />);
      expect(form()).toBeNull();
      ask(callback, 1);
      expect(form().textContent).toContain("Enter the password to open this PDF.");
      expect($(".dg-state[role=status]")).toBeNull();
      expect(field().getAttribute("aria-label")).toBe("PDF password");
      expect(document.activeElement).toBe(field());
      expectClasses();
      for (const one of $$("form, form *")) expect(one.getAttribute("class"), one.outerHTML).toMatch(/\bdg-/);

      type(field(), "guess");
      press(button("Unlock"));
      expect(callback).toHaveBeenCalledExactlyOnceWith("guess");
      const before = field();
      const again = vi.fn();
      ask(again, 2);
      expect(form().textContent).toContain("Incorrect password. Try again.");
      expect($("form [role=alert]")).not.toBeNull();
      // (the same field, with the wrong one selected)
      expect(field()).toBe(before);
      expect(document.activeElement).toBe(field());
      expect([field().selectionStart, field().selectionEnd]).toEqual([0, 5]);
      type(field(), "right");
      press(button("Unlock"));
      expect(again).toHaveBeenCalledExactlyOnceWith("right");
      expect(callback).toHaveBeenCalledTimes(1);
      act(() => given().onLoadSuccess({ numPages: 3 }));
      expect(form()).toBeNull();
      expect(pages()).toEqual(["1"]);
    });

    it("takes Cancel for an answer, and asks again after Retry", async () => {
      const callback = vi.fn();
      const onPdfError = vi.fn();
      await render(<PdfDesk {...desk({ onPdfError })} />);
      const first = given();
      ask(callback, 1);
      press(button("Cancel"));
      expect(callback).toHaveBeenCalledExactlyOnceWith(null);
      expect(form()).toBeNull();
      expect($(".dg-state[role=alert]").textContent).toContain("Password required to open this PDF.");
      expect(onPdfError).toHaveBeenCalledExactlyOnceWith("Password required to open this PDF.");
      // (pdf.js takes `null` for a password, and asks once more)
      ask(vi.fn(), 1, first);
      expect(form()).toBeNull();
      expect($(".dg-state[role=alert]")).not.toBeNull();

      press(button("Retry"));
      await settle();
      ask(vi.fn(), 1, first);
      expect(form()).toBeNull();
      ask(vi.fn(), 1);
      expect(form()).not.toBeNull();
    });

    it("forgets the question with its file", async () => {
      const shown = desk();
      await render(<PdfDesk {...shown} />);
      const first = given();
      ask(vi.fn(), 1);
      await render(<PdfDesk {...shown} source="/b.pdf" />);
      expect(form()).toBeNull();
      ask(vi.fn(), 1, first);
      expect(form()).toBeNull();
      expect($(".dg-state[role=status]")).not.toBeNull();
    });
  });

  it("shows one page or all of them, and gives the document its pages", async () => {
    const given = desk({ currentPage: 2, onPdfLoad: vi.fn(), scrollRef: createRef<HTMLDivElement>() });
    await render(<PdfDesk {...given} />);
    expect(given.doc.pageIds).toEqual(["1", "2", "3"]);
    expect(given.onPdfLoad).toHaveBeenCalledExactlyOnceWith(3, { numPages: 3 });
    expect((given.scrollRef as React.RefObject<HTMLDivElement>).current).toBe($(".dg-scroll"));
    expect($(".dg-pdf-pages").dataset.dgView).toBe("single");
    expect(pages()).toEqual(["2"]);
    expect($(".dg-state")).toBeNull();
    await render(<PdfDesk {...given} currentPage={9} />);
    expect(pages()).toEqual(["3"]);
    await render(<PdfDesk {...given} viewMode="scroll" />);
    expect($(".dg-pdf-pages").dataset.dgView).toBe("scroll");
    expect(pages()).toEqual(["1", "2", "3"]);
    expect($$(".dg-pdf-page-number").map((one) => one.textContent)).toEqual(["Page 1", "Page 2", "Page 3"]);
    expect($$(".dg-paper[data-doodl-page] canvas")).toHaveLength(3);
  });

  it("holds a page at its size, and tells of its size and its text layer", async () => {
    const given = desk({ onDimensionsChange: vi.fn(), onTextLayerChange: vi.fn() });
    await render(<PdfDesk {...given} />);
    await frames();
    expect(given.onDimensionsChange).toHaveBeenCalledWith({ width: 600, height: 800 }, 1);
    expect(given.onTextLayerChange).toHaveBeenLastCalledWith(1, $(".react-pdf__Page__textContent"));
    await render(<PdfDesk {...given} scale={2} />);
    expect($(".dg-paper").style).toMatchObject({ position: "relative", minWidth: "1200px", minHeight: "1600px" });
    await render(<PdfDesk {...given} source={null} />);
    expect(given.onTextLayerChange).toHaveBeenLastCalledWith(1, null);
  });

  it("frames a place on its page, at the scale", async () => {
    const locatePulse = { pageNumber: 2, bounds: { x: 10, y: 20, width: 30, height: 40 }, token: 1 };
    const given = desk({ scale: 1.5, viewMode: "scroll", locatePulse });
    await render(<PdfDesk {...given} />);
    const frame = $('[data-dg-page-number="2"] > .dg-locate');
    expect(frame.style).toMatchObject({ left: "15px", top: "30px", width: "45px", height: "60px" });
    expect($$(".dg-locate")).toHaveLength(1);
    await render(<PdfDesk {...given} locatePulse={{ ...locatePulse, token: 2 }} />);
    expect($(".dg-locate")).not.toBe(frame);
  });

  it("ends each worker it made, also in strict mode, and makes none for a new render", async () => {
    const made: { terminate: ReturnType<typeof vi.fn> }[] = [];
    const create = () => {
      const port = { terminate: vi.fn() };
      made.push(port);
      return port as unknown as Worker;
    };
    const given = desk();
    const show = (source: string | null) => render(<StrictMode><PdfDesk {...given} source={source} worker={{ type: "port", create }} /></StrictMode>);
    await show("/a.pdf");
    const first = made.length;
    expect(fake.options.workerPort).toBe(made.at(-1));
    await show("/a.pdf");
    expect(made).toHaveLength(first);
    await show("/b.pdf");
    expect(made).toHaveLength(first + 1);
    expect(fake.options.workerPort).toBe(made.at(-1));
    expect(fake.document).toHaveBeenLastCalledWith(expect.objectContaining({ file: "/b.pdf" }));
    await show(null);
    for (const { terminate } of made) expect(terminate).toHaveBeenCalledTimes(1);
    expect(fake.options.workerPort).toBeNull();
  });
});

describe("a desk that goes while its PDF is being opened", () => {
  it("makes no worker, and says nothing", async () => {
    const create = vi.fn(() => ({ terminate: vi.fn() }) as unknown as Worker);
    const onPdfError = vi.fn();
    const doc = createAnnotationDocument({ history: { mode: "per-page" }, pages: [{ id: "1" }] });
    act(() => root.render(<PdfDesk doc={doc} source="/a.pdf" scale={1} worker={{ type: "port", create }} onPdfError={onPdfError} />));
    act(() => root.render(null));
    await settle();
    expect(create).not.toHaveBeenCalled();
    expect(fake.options.workerPort).toBeUndefined();
    expect(onPdfError).not.toHaveBeenCalled();
  });
});

describe("PdfControls", () => {
  const calls = () => ({ onPageChange: vi.fn(), onViewModeChange: vi.fn(), onZoomIn: vi.fn(), onZoomOut: vi.fn(), onZoomReset: vi.fn(), onFitCycle: vi.fn() });
  const controls = (props: Pick<PdfControlsProps, "disabled"> = {}) =>
    ({ currentPage: 2, numPages: 3, viewMode: "scroll", scale: 1.254, fitMode: "width", fitActive: true, ...calls(), ...props }) satisfies PdfControlsProps;
  const off = (name: string) => button(name).getAttribute("aria-disabled") === "true";

  it("steps through the pages, and stops at both ends", async () => {
    const given = controls();
    await render(<PdfControls {...given} />);
    expectClasses();
    press(button("Previous page"));
    press(button("Next page"));
    expect(given.onPageChange.mock.calls).toEqual([[1], [3]]);
    for (const [currentPage, name] of [[1, "Previous page"], [3, "Next page"]] as const) {
      given.onPageChange.mockClear();
      await render(<PdfControls {...given} currentPage={currentPage} />);
      expect(off(name)).toBe(true);
      expect(button(name).disabled).toBe(false);
      press(button(name));
      expect(given.onPageChange).not.toHaveBeenCalled();
    }
  });

  it("goes to the page that is typed, within the PDF", async () => {
    const given = controls();
    await render(<PdfControls {...given} />);
    const input = $<HTMLInputElement>(".dg-page-input");
    expect(input.value).toBe("2");
    expect($(".dg-page-count").textContent).toBe("of 3");
    type(input, "99");
    expect(given.onPageChange).not.toHaveBeenCalled();
    key(input, "Enter");
    expect(given.onPageChange).toHaveBeenLastCalledWith(3);
    type(input, "0");
    act(() => {
      input.focus();
      input.blur();
    });
    expect(given.onPageChange).toHaveBeenLastCalledWith(1);
    type(input, "two");
    key(input, "Enter");
    expect(given.onPageChange).toHaveBeenCalledTimes(2);
    expect(input.value).toBe("2");
    type(input, "1");
    await render(<PdfControls {...given} currentPage={3} />);
    expect(input.value).toBe("3");
  });

  it("switches the view, and zooms within the limits", async () => {
    const given = controls();
    await render(<PdfControls {...given} />);
    expect($$(".dg-seg > .dg-seg-item").map((one) => one.getAttribute("aria-pressed"))).toEqual(["true", "false"]);
    press(button("Single page"));
    expect(given.onViewModeChange).toHaveBeenCalledExactlyOnceWith("single");
    expect($(".dg-zoom-value").textContent).toBe("125%");
    press($(".dg-zoom-value"));
    expect(given.onZoomReset).toHaveBeenCalledTimes(1);
    for (const [scale, name, call] of [[0.5, "Zoom out", given.onZoomOut], [3, "Zoom in", given.onZoomIn]] as const) {
      press(button(name));
      await render(<PdfControls {...given} scale={scale} />);
      expect(off(name)).toBe(true);
      press(button(name));
      expect(call).toHaveBeenCalledTimes(1);
    }
  });

  it("names the fit in full, and lights it while it holds", async () => {
    const given = controls();
    for (const [fitMode, label] of [["width", "Width"], ["height", "Height"], ["page", "Page"]] as const) {
      await render(<PdfControls {...given} fitMode={fitMode} fitActive={fitMode === "page"} />);
      expect($(".dg-fit").textContent).toBe(label);
      expect($(".dg-fit").dataset.dgOn).toBe(String(fitMode === "page"));
      expect($(".dg-fit > .dg-led").getAttribute("aria-hidden")).toBe("true");
    }
    press($(".dg-fit"));
    expect(given.onFitCycle).toHaveBeenCalledTimes(1);
  });

  it("does nothing while it is disabled", async () => {
    const given = controls({ disabled: true });
    await render(<PdfControls {...given} />);
    for (const one of $$("button")) {
      expect(one.getAttribute("aria-disabled")).toBe("true");
      press(one);
    }
    expect($<HTMLInputElement>(".dg-page-input").readOnly).toBe(true);
    await render(<PdfControls {...given} currentPage={1} numPages={0} />);
    expect($<HTMLInputElement>(".dg-page-input").value).toBe("");
    for (const call of [given.onPageChange, given.onViewModeChange, given.onZoomIn, given.onZoomOut, given.onZoomReset, given.onFitCycle]) expect(call).not.toHaveBeenCalled();
  });
});

describe("PdfFindBar", () => {
  const bar = (props: { open?: boolean } = {}) =>
    ({ open: true, query: "word", activeIndex: 0, totalMatches: 12, caseSensitive: false, onQueryChange: vi.fn(), onCaseSensitiveChange: vi.fn(), onNext: vi.fn(), onPrev: vi.fn(), onClose: vi.fn(), ...props }) satisfies PdfFindBarProps;
  const input = () => $<HTMLInputElement>(".dg-find-input");

  it("takes the focus, with its text selected, when it opens", async () => {
    const given = bar({ open: false });
    await render(<PdfFindBar {...given} />);
    expect($(".dg-float.dg-find[role=search]").dataset.dgOpen).toBe("false");
    expect(document.activeElement).toBe(document.body);
    await render(<PdfFindBar {...given} open />);
    expect($(".dg-find").dataset.dgOpen).toBe("true");
    expect(document.activeElement).toBe(input());
    expect([input().selectionStart, input().selectionEnd]).toEqual([0, 4]);
    expectClasses();
  });

  it("goes on with Enter, back with Shift+Enter, and closes with Escape alone", async () => {
    const given = bar();
    const behind = vi.fn();
    window.addEventListener("keydown", behind);
    await render(<PdfFindBar {...given} />);
    key(input(), "Enter");
    expect(given.onNext).toHaveBeenCalledTimes(1);
    key(input(), "Enter", { shiftKey: true });
    expect(given.onPrev).toHaveBeenCalledTimes(1);
    key(input(), "Enter", { isComposing: true });
    expect(given.onNext).toHaveBeenCalledTimes(1);
    behind.mockClear();
    key(input(), "Escape");
    key(button("Next match"), "Escape");
    expect(given.onClose).toHaveBeenCalledTimes(2);
    expect(behind).not.toHaveBeenCalled();
    window.removeEventListener("keydown", behind);
    type(input(), "words");
    expect(given.onQueryChange).toHaveBeenLastCalledWith("words");
  });

  it("steps with its buttons only where there are matches", async () => {
    const given = bar();
    await render(<PdfFindBar {...given} />);
    expect($(".dg-find-count").textContent).toBe("1/12");
    press(button("Next match"));
    press(button("Previous match"));
    await render(<PdfFindBar {...given} totalMatches={0} activeIndex={-1} />);
    expect($(".dg-find-count").textContent).toBe("No match");
    for (const name of ["Next match", "Previous match"]) {
      expect(button(name).getAttribute("aria-disabled")).toBe("true");
      press(button(name));
    }
    expect(given.onNext).toHaveBeenCalledTimes(1);
    expect(given.onPrev).toHaveBeenCalledTimes(1);
    press(button("Match case"));
    expect(given.onCaseSensitiveChange).toHaveBeenCalledExactlyOnceWith(true);
    press(button("Close find"));
    expect(given.onClose).toHaveBeenCalledTimes(1);
  });
});
