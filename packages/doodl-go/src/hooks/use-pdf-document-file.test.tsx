// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePdfDocumentFile } from "./use-pdf-document-file";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

type Source = string | File | null;

describe("usePdfDocumentFile", () => {
  let container: HTMLDivElement;
  let root: Root;
  let seen: Array<string | null>;
  let live: Set<string>;
  let nextUrl: number;

  function Probe({ source }: { source: Source }) {
    seen.push(usePdfDocumentFile(source));
    return null;
  }

  function lastSeen(): string | null | undefined {
    return seen[seen.length - 1];
  }

  function render(source: Source, strict = false) {
    const probe = <Probe source={source} />;
    act(() => {
      root.render(strict ? <StrictMode>{probe}</StrictMode> : probe);
    });
  }

  const pdf = (name: string) =>
    new File(["%PDF-1.4"], name, { type: "application/pdf" });

  beforeEach(() => {
    container = document.createElement("div");
    root = createRoot(container);
    seen = [];
    live = new Set();
    nextUrl = 0;
    URL.createObjectURL = vi.fn(() => {
      const url = `blob:test/${++nextUrl}`;
      live.add(url);
      return url;
    });
    URL.revokeObjectURL = vi.fn((url: string) => {
      live.delete(url);
    });
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  it("passes a URL string and null through untouched", () => {
    render("/samples/a.pdf");
    expect(lastSeen()).toBe("/samples/a.pdf");
    render(null);
    expect(lastSeen()).toBeNull();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("hands react-pdf an object URL, never the File or its bytes", () => {
    render(pdf("a.pdf"));
    expect(lastSeen()).toBe("blob:test/1");
    // No pass handed the File itself to the document
    expect(seen.every((value) => value === null || typeof value === "string")).toBe(true);
  });

  it("keeps the same URL while the same File is rendered again", () => {
    const file = pdf("a.pdf");
    render(file);
    render(file);
    render(file);
    expect(lastSeen()).toBe("blob:test/1");
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });

  it("revokes the old URL and never shows it for the next File", () => {
    render(pdf("a.pdf"));
    seen.length = 0;
    render(pdf("b.pdf"));
    expect(seen).not.toContain("blob:test/1");
    expect(lastSeen()).toBe("blob:test/2");
    expect([...live]).toEqual(["blob:test/2"]);
  });

  it("revokes the URL when a URL string replaces the File and on unmount", () => {
    render(pdf("a.pdf"));
    render("/samples/a.pdf");
    expect(lastSeen()).toBe("/samples/a.pdf");
    expect(live.size).toBe(0);
    render(pdf("b.pdf"));
    expect(live.size).toBe(1);
    act(() => root.unmount());
    expect(live.size).toBe(0);
    root = createRoot(container);
  });

  it("settles on a live URL under StrictMode's effect replay", () => {
    render(pdf("a.pdf"), true);
    const url = lastSeen();
    expect(typeof url).toBe("string");
    expect(live.has(url as string)).toBe(true);
    expect(live.size).toBe(1);
  });
});
