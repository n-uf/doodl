import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UsePdfTextLayerReturn } from "../types";
import { usePdfTextLayer } from "./use-pdf-text-layer";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Animation frames that run only when the test says so. */
interface FrameQueue {
  pending: Map<number, FrameRequestCallback>;
  cancel: ReturnType<typeof vi.fn>;
  flush(): void;
}

function installFrames(): FrameQueue {
  const pending = new Map<number, FrameRequestCallback>();
  let next = 1;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback): number => {
    const id = next++;
    pending.set(id, cb);
    return id;
  });
  const cancel = vi.fn((id: number): void => {
    pending.delete(id);
  });
  vi.stubGlobal("cancelAnimationFrame", cancel);
  return {
    pending,
    cancel,
    flush() {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const cb of callbacks) cb(0);
    },
  };
}

let host: HTMLDivElement;
let root: Root;
let frames: FrameQueue;
let api: UsePdfTextLayerReturn;
const captured: Array<HTMLElement | null> = [];

function Probe(): React.ReactElement {
  api = usePdfTextLayer();
  captured.push(api.textLayerElement);
  return (
    <div ref={api.containerRef}>
      <div className="react-pdf__Page__textContent" data-testid="layer" />
    </div>
  );
}

beforeEach(() => {
  frames = installFrames();
  captured.length = 0;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  host.remove();
  vi.unstubAllGlobals();
});

describe("usePdfTextLayer", () => {
  it("captures the text layer on the next animation frame", async () => {
    await act(async () => root.render(<Probe />));
    expect(api.textLayerElement).toBeNull();

    act(() => api.refresh());
    expect(frames.pending.size).toBe(1);
    await act(async () => frames.flush());

    expect(api.textLayerElement?.className).toBe("react-pdf__Page__textContent");
  });

  it("cancels the pending animation frame when it unmounts", async () => {
    await act(async () => root.render(<Probe />));
    const cancel = frames.cancel;
    const renders = captured.length;

    act(() => api.refresh());
    expect(frames.pending.size).toBe(1);
    const [pendingId] = [...frames.pending.keys()];

    await act(async () => root.unmount());

    expect(cancel).toHaveBeenCalledWith(pendingId);
    expect(frames.pending.size).toBe(0);
    // nothing runs afterwards: no capture, no render
    frames.flush();
    expect(captured.length).toBe(renders);
  });

  it("schedules nothing when refresh is called after it unmounted", async () => {
    await act(async () => root.render(<Probe />));
    const { refresh } = api;
    await act(async () => root.unmount());

    refresh();

    expect(frames.pending.size).toBe(0);
  });

  it("a burst of refreshes keeps one pending frame", async () => {
    await act(async () => root.render(<Probe />));

    act(() => {
      api.refresh();
      api.refresh();
      api.refresh();
    });

    expect(frames.pending.size).toBe(1);
  });
});
