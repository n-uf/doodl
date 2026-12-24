/**
 * Test helpers: a minimal hook/component renderer (react-dom + act, no
 * testing-library) and fake PDF text layers for jsdom.
 */
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

export interface RenderedHook<Result, Props> {
  /** Latest return value of the hook */
  readonly current: Result;
  rerender: (props: Props) => void;
  unmount: () => void;
}

/** Render `useHook(props)` in a throwaway root. */
export function renderHookLite<Result, Props>(
  useHook: (props: Props) => Result,
  initialProps: Props
): RenderedHook<Result, Props> {
  let latest: Result;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);

  function Probe({ hookProps }: { hookProps: Props }): null {
    latest = useHook(hookProps);
    return null;
  }

  const render = (props: Props): void => {
    act(() => {
      root.render(<Probe hookProps={props} />);
    });
  };
  render(initialProps);

  return {
    get current() {
      return latest;
    },
    rerender: render,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

export interface RenderedUi {
  container: HTMLElement;
  rerender: (ui: ReactElement) => void;
  unmount: () => void;
}

/** Render an element into the document. */
export function renderUi(ui: ReactElement): RenderedUi {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  const render = (element: ReactElement): void => {
    act(() => {
      root.render(element);
    });
  };
  render(ui);
  return {
    container,
    rerender: render,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

const LINE_HEIGHT = 20;
const CHAR_WIDTH = 10;

/** The box of a stretch of a span's text: jsdom has no layout, so it is made up from the span's own box. */
Range.prototype.getClientRects = function (this: Range): DOMRectList {
  const { left, top, height } = this.startContainer.parentElement!.getBoundingClientRect();
  const width = (this.endOffset - this.startOffset) * CHAR_WIDTH;
  return [{ left: left + this.startOffset * CHAR_WIDTH, top, width, height }] as unknown as DOMRectList;
};

/**
 * Append a text span laid out on its own line (jsdom has no layout, so the
 * rect is faked from the span's position among its siblings).
 */
export function addSpan(layer: HTMLElement, text: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.textContent = text;
  const line = layer.querySelectorAll("span").length;
  span.getBoundingClientRect = () =>
    ({
      left: 0,
      top: line * LINE_HEIGHT,
      width: text.length * CHAR_WIDTH,
      height: LINE_HEIGHT,
      right: text.length * CHAR_WIDTH,
      bottom: (line + 1) * LINE_HEIGHT,
      x: 0,
      y: line * LINE_HEIGHT,
      toJSON: () => ({}),
    }) as DOMRect;
  layer.appendChild(span);
  return span;
}

/** A text layer with one span per string (an empty list gives an empty layer). */
export function makeTextLayer(...lines: string[]): HTMLElement {
  const layer = document.createElement("div");
  layer.className = "react-pdf__Page__textContent";
  document.body.appendChild(layer);
  for (const line of lines) addSpan(layer, line);
  return layer;
}
