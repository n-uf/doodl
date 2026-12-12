import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseNotes } from "../notes";
import { STORAGE_PREFIX, loadNotes, pagePath, saveNotes, storageKey } from "../storage";

const notesText = readFileSync(join(__dirname, "fixtures", "example-notes.json"), "utf8");

/** A window with just a localStorage. */
function fakeWindow(options: { throwOnSet?: boolean; blocked?: boolean } = {}): { win: Window; data: Map<string, string> } {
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
  return { win: win as unknown as Window, data };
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
    const { win, data } = fakeWindow();
    const doc = parseNotes(notesText);
    const withStatus = { ...doc, notes: doc.notes.map((note) => ({ ...note, status: "exact" as const })) };
    expect(saveNotes(win, "/pricing", withStatus)).toBe(true);
    expect(data.get("doodl-notes:notes:/pricing")).not.toMatch(/"status"/);

    const loaded = loadNotes(win, "/pricing");
    expect(loaded.kind).toBe("ok");
    if (loaded.kind !== "ok") return;
    expect(loaded.document.notes.map((note) => note.id)).toEqual(doc.notes.map((note) => note.id));
    expect(loaded.document.notes.every((note) => note.status === undefined)).toBe(true);

    // A status written by hand into the stored text is dropped on the way in.
    data.set("doodl-notes:notes:/other", JSON.stringify({ ...JSON.parse(notesText), notes: JSON.parse(notesText).notes.map((n: object) => ({ ...n, status: "lost" })) }));
    const other = loadNotes(win, "/other");
    expect(other.kind === "ok" && other.document.notes.every((note) => note.status === undefined)).toBe(true);
  });

  it("keeps each path apart", () => {
    const { win } = fakeWindow();
    saveNotes(win, "/a", parseNotes(notesText));
    expect(loadNotes(win, "/a").kind).toBe("ok");
    expect(loadNotes(win, "/b").kind).toBe("none");
  });

  it("reports full or blocked storage as false, and loads nothing from blocked storage", () => {
    expect(saveNotes(fakeWindow({ throwOnSet: true }).win, "/a", parseNotes(notesText))).toBe(false);
    const blocked = fakeWindow({ blocked: true }).win;
    expect(saveNotes(blocked, "/a", parseNotes(notesText))).toBe(false);
    expect(loadNotes(blocked, "/a").kind).toBe("none");
  });

  it("does not load text that is not a notes document, and keeps a copy of it", () => {
    const { win, data } = fakeWindow();
    data.set("doodl-notes:notes:/a", "{not json");
    expect(loadNotes(win, "/a").kind).toBe("unreadable");
    expect(data.get("doodl-notes:unreadable:/a")).toBe("{not json");
    // A path that happens to end in ":unreadable" cannot collide with a saved copy.
    expect(data.has("doodl-notes:notes:/a:unreadable")).toBe(false);
    expect(data.get("doodl-notes:notes:/a")).toBe("{not json");
  });
});
