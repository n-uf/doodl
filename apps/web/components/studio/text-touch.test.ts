// @vitest-environment jsdom
// A finger marks and erases text on every surface of the site: the studio's two documents and the two live demos.
import { createAnnotationDocument } from "@n-uf/doodl-react";
import { act, createElement as h, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DemoPdf from "../site/demo-pdf";
import { DoodlBoard } from "../site/demo-parts";
import { MemoDoc } from "./memo-doc";
import { PdfDoc } from "./pdf-doc";
import type { StudioApi } from "./types";
import type { StudioInternal } from "./use-studio";

/** What each `<PdfAnnotationPage>` was given. (react-pdf is left out: it draws nothing here.) */
const pages = vi.hoisted(() => [] as { textTouch?: boolean }[]);
vi.mock("@n-uf/doodl-react-pdf/components", () => ({
  PdfDocument: ({ children }: { children: ReactNode }) => children,
  PdfAnnotationPage: (props: { textTouch?: boolean }) => (pages.push(props), null),
  configureDefaultPdfWorker() {},
  pdfWorkerCdnUrl: () => "",
  pdfjs: { GlobalWorkerOptions: {} },
}));
vi.mock("@/lib/pdf-runtime", () => ({ configurePdfWorker() {}, installPdfRuntimePolyfills() {} }));

let host: HTMLElement;
let root: Root;
const show = async (ui: ReactNode) => {
  await act(async () => root.render(ui));
  await act(async () => void (await new Promise((done) => setTimeout(done, 20)))); // (the parts of a PDF are loaded)
};
/** What the browser may do itself with a finger on the text. */
const touchAction = (words: string) => host.querySelector(words)!.parentElement!.style.getPropertyValue("touch-action");

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", (media: string) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const context: unknown = new Proxy({}, { get: (_, name) => (name === "measureText" ? () => ({ width: 10 }) : () => context), set: () => true });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as null);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  pages.length = 0;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a finger on the text", () => {
  it("marks and erases it on the studio's web page, and scrolls with the other tools", async () => {
    const memoDoc = createAnnotationDocument({ tool: "text-highlight" });
    const api = { doc: "memo", tool: "text-highlight" } as StudioApi;
    await show(h(MemoDoc, { api, internal: { memoDoc, doodlRef: { current: null } } as unknown as StudioInternal, siteDoc: "Some words" }));
    expect(touchAction(".memo-in")).toBe("pinch-zoom");
    await act(async () => memoDoc.setTool("text-erase"));
    expect(touchAction(".memo-in")).toBe("pinch-zoom");
    await act(async () => memoDoc.setTool("select"));
    expect(touchAction(".memo-in")).toBe("");
  });

  it("marks it on the demo's sample text", async () => {
    await show(h(DoodlBoard));
    expect(touchAction(".ds-demo-text")).toBe("");
    await act(async () => host.querySelector<HTMLElement>('[aria-label="Highlight text"]')!.click());
    expect(touchAction(".ds-demo-text")).toBe("pinch-zoom");
  });

  it("marks it on the pages of the studio's PDF and of the demo's", async () => {
    const api = { doc: "pdf", pdf: { pageCount: 2, view: "scroll", page: 1, scale: 1 } } as StudioApi;
    const internal = { pdfMounted: true, pdfScale: 1, pdfDims: null, pdfDoc: createAnnotationDocument(), deskRef: { current: null } } as unknown as StudioInternal;
    await show(h(PdfDoc, { api, internal }));
    expect(new Set(pages.map(({ textTouch }) => textTouch))).toEqual(new Set([true]));
    pages.length = 0;
    await show(h(DemoPdf));
    expect(new Set(pages.map(({ textTouch }) => textTouch))).toEqual(new Set([true]));
  });
});
