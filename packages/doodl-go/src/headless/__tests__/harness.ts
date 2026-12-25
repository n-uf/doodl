/** Hooks in a page without a view, and documents to try them on. */
import { createAnnotationDocument } from "@n-uf/doodl-react";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import type { PdfModeHandle, StudioDocument } from "../types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export interface Hooked<TResult, TProps> {
  /** What the hook gave last. */
  readonly now: TResult;
  readonly renders: number;
  render(props: TProps): void;
  unmount(): void;
}

export function renderHook<TResult, TProps>(useHook: (props: TProps) => TResult, props: TProps): Hooked<TResult, TProps> {
  const result = { now: undefined as TResult, renders: 0 };
  const Probe = ({ given }: { readonly given: TProps }): null => {
    const value = useHook(given);
    result.now = value;
    result.renders++;
    return null;
  };
  const root = createRoot(document.createElement("div"));
  const render = (given: TProps): void => act(() => root.render(createElement(Probe, { given })));
  render(props);
  return {
    get now() {
      return result.now;
    },
    get renders() {
      return result.renders;
    },
    render,
    unmount: () => act(() => root.unmount()),
  };
}

export const createPages = (pageIds: readonly string[]): StudioDocument =>
  createAnnotationDocument({ history: { mode: "per-page" }, toolColors: "document", pages: pageIds.map((id) => ({ id })) });

/** A PDF part without a PDF: a document of some pages. */
export function fakePdfMode(pageIds: readonly string[] = ["1", "2", "3"]): PdfModeHandle {
  return {
    adapter: {
      createDocument: (init) => createAnnotationDocument({ ...init, history: { mode: "per-page" }, toolColors: "document", pages: pageIds.map((id) => ({ id })) }),
      Desk: () => null,
    },
    worker: { type: "external" },
  };
}
