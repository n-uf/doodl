import { describe, expect, it } from "vitest";
import { PREVIEW_FRAME_NAME, PREVIEW_FRAME_SRC, hasOwnParent, isPreviewFrame, lookFrom, visitStorage, type StudioStorage } from "./preview-frame";

describe("which page is the framed copy", () => {
  const search = PREVIEW_FRAME_SRC.slice(1);

  it("is a frame with the marker or with the frame's name (kept while links are followed inside)", () => {
    expect(isPreviewFrame({ inOwnPage: true, name: "", search })).toBe(true);
    expect(isPreviewFrame({ inOwnPage: true, name: PREVIEW_FRAME_NAME, search: "" })).toBe(true);
  });

  it("is not another frame of ours, nor a hand-typed marker at top level", () => {
    expect(isPreviewFrame({ inOwnPage: true, name: "", search: "" })).toBe(false);
    expect(isPreviewFrame({ inOwnPage: false, name: PREVIEW_FRAME_NAME, search })).toBe(false);
  });

  it("is never switched on by a page of another origin, whatever name and address it gives the frame", () => {
    // the browser gives null there, and at top level
    expect(hasOwnParent({ frameElement: null })).toBe(false);
    const closed = {
      get frameElement(): unknown {
        throw new DOMException("Blocked a frame", "SecurityError");
      },
    };
    expect(hasOwnParent(closed)).toBe(false);
    expect(hasOwnParent({ frameElement: {} })).toBe(true);
  });
});

function memory(start: Record<string, string>): { data: Map<string, string>; storage: StudioStorage } {
  const data = new Map(Object.entries(start));
  return {
    data,
    storage: {
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => void data.set(k, v),
      removeItem: (k) => void data.delete(k),
    },
  };
}

describe("the framed copy's storage", () => {
  it("reads what the desktop saved and never writes it", () => {
    const desktop = memory({ prefs: "desktop", layout: "desktop" });
    const visit = visitStorage(() => desktop.storage);
    expect(visit.getItem("prefs")).toBe("desktop");
    visit.setItem("prefs", "phone");
    visit.setItem("drawings", "phone");
    visit.removeItem("layout");
    expect(visit.getItem("prefs")).toBe("phone");
    expect(visit.getItem("drawings")).toBe("phone");
    expect(visit.getItem("layout")).toBeNull();
    expect(Object.fromEntries(desktop.data)).toEqual({ prefs: "desktop", layout: "desktop" });
  });

  it("follows the desktop for keys it has not written", () => {
    const desktop = memory({ prefs: "one" });
    const visit = visitStorage(() => desktop.storage);
    desktop.data.set("prefs", "two");
    expect(visit.getItem("prefs")).toBe("two");
  });
});

describe("the desktop's look", () => {
  const root = (attributes: Record<string, string>) => ({ getAttribute: (n: string) => attributes[n] ?? null });

  it("takes the named attributes only, so the other choice of the copy stays", () => {
    const source = root({ "data-theme": "dark", "data-space": "sage" });
    expect(lookFrom(source, ["data-theme", "data-space"])).toEqual({ theme: "dark", space: "sage" });
    expect(lookFrom(source, ["data-space"])).toEqual({ space: "sage" });
  });

  it("ignores values it does not know", () => {
    expect(lookFrom(root({ "data-theme": "sepia" }), ["data-theme", "data-space"])).toEqual({});
  });
});
