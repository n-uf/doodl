import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseNotes } from "../notes";
import { STORAGE_PREFIX, loadNotes, pagePath, saveNotes, storageKey } from "../storage";

const notesText = readFileSync(join(__dirname, "fixtures", "example-notes.json"), "utf8");

afterEach(() => void vi.unstubAllGlobals());

/** The window has just a localStorage: what is in it. */
function fakeWindow(options: { throwOnSet?: boolean; blocked?: boolean } = {}): Map<string, string> {
  const data = new Map<string, string>();
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (options.throwOnSet) throw new Error("QuotaExceededError");
      data.set(key, value);
    },
  };
  const win = {} as Record<string, unknown>;
  Object.defineProperty(win, "localStorage", {
    get() {
      if (options.blocked) throw new Error("SecurityError");
      return storage;
    },
  });
  vi.stubGlobal("window", win);
  return data;
}

describe("the storage key and the path", () => {
  it("is one key per path, under doodl-notes:", () => {
    expect(STORAGE_PREFIX).toBe("doodl-notes:notes:");
    expect(storageKey("/pricing")).toBe("doodl-notes:notes:/pricing");
  });

  it("uses the pathname, plus the hash only when it is a route", () => {
    expect(pagePath({ pathname: "/pricing", hash: "" })).toBe("/pricing");
    expect(pagePath({ pathname: "/pricing", hash: "#plans" })).toBe("/pricing");
    expect(pagePath({ pathname: "/app/", hash: "#/team" })).toBe("/app/#/team");
    expect(pagePath({ pathname: "/app/", hash: "#!/team?tab=2" })).toBe("/app/#!/team");
    // (An add-on's link at its end is no part of the route.)
    expect(pagePath({ pathname: "/app/", hash: "#/team#doodl-far=abc" })).toBe("/app/#/team");
  });
});

describe("loading and saving notes", () => {
  it("round-trips a document, with no status saved and none restored", () => {
    const data = fakeWindow();
    const doc = parseNotes(notesText);
    const withStatus = { ...doc, notes: doc.notes.map((note) => ({ ...note, status: "exact" as const })) };
    expect(saveNotes("/pricing", withStatus)).toBe(true);
    expect(data.get("doodl-notes:notes:/pricing")).not.toMatch(/"status"/);

    const loaded = loadNotes("/pricing");
    expect(loaded.kind).toBe("ok");
    if (loaded.kind !== "ok") return;
    expect(loaded.document.notes.map((note) => note.id)).toEqual(doc.notes.map((note) => note.id));
    expect(loaded.document.notes.every((note) => note.status === undefined)).toBe(true);

    // A status written by hand into the stored text is dropped on the way in.
    data.set("doodl-notes:notes:/other", JSON.stringify({ ...JSON.parse(notesText), notes: JSON.parse(notesText).notes.map((n: object) => ({ ...n, status: "lost" })) }));
    const other = loadNotes("/other");
    expect(other.kind === "ok" && other.document.notes.every((note) => note.status === undefined)).toBe(true);
  });

  it("keeps each path apart", () => {
    fakeWindow();
    saveNotes("/a", parseNotes(notesText));
    expect(loadNotes("/a").kind).toBe("ok");
    expect(loadNotes("/b").kind).toBe("none");
  });

  it("reports full or blocked storage as false, and loads nothing from blocked storage", () => {
    fakeWindow({ throwOnSet: true });
    expect(saveNotes("/a", parseNotes(notesText))).toBe(false);
    fakeWindow({ blocked: true });
    expect(saveNotes("/a", parseNotes(notesText))).toBe(false);
    expect(loadNotes("/a").kind).toBe("none");
  });

  it("does not load text that is not a notes document, and keeps a copy of it", () => {
    const data = fakeWindow();
    data.set("doodl-notes:notes:/a", "{not json");
    expect(loadNotes("/a").kind).toBe("unreadable");
    expect(data.get("doodl-notes:unreadable:/a")).toBe("{not json");
    // A path that happens to end in ":unreadable" cannot collide with a saved copy.
    expect(data.has("doodl-notes:notes:/a:unreadable")).toBe(false);
    expect(data.get("doodl-notes:notes:/a")).toBe("{not json");
  });
});
