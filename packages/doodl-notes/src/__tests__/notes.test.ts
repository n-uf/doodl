import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  FORMAT_KEYS,
  NOTES_FORMAT,
  NOTES_VERSION,
  NotesFormatError,
  cleanPageUrl,
  createNotesDocument,
  isKnownSelector,
  knownSelectors,
  migrate,
  parseNotes,
  serializeNotes,
  statusFromSelectors,
} from "../notes";
import type {
  CssSelector,
  Note,
  NoteBox,
  NoteElementFacts,
  NoteTarget,
  NoteViewport,
  NotesDocument,
  NotesPage,
  TextQuoteSelector,
} from "../notes";

const fixtureText = readFileSync(join(__dirname, "fixtures", "example-notes.json"), "utf8");
const fixture = (): Record<string, any> => JSON.parse(fixtureText);

describe("format constants", () => {
  it("defines the format id and version once", () => {
    expect(NOTES_FORMAT).toBe("doodl.notes");
    expect(NOTES_VERSION).toBe(1);
  });
});

describe("parseNotes: round trip", () => {
  it("reads the fixture and returns the same data", () => {
    expect(parseNotes(fixtureText)).toEqual(fixture());
  });

  it("round-trips through serializeNotes", () => {
    const doc = parseNotes(fixtureText);
    const again = parseNotes(serializeNotes(doc));
    expect(again).toEqual(doc);
    expect(JSON.parse(serializeNotes(doc))).toEqual(fixture());
  });

  it("keeps a note's empty comment as an empty string (a note saved with nothing typed)", () => {
    const doc = parseNotes(fixtureText);
    (doc.notes[0] as Note).comment = "";
    const again = parseNotes(serializeNotes(doc));
    expect(again.notes[0]?.comment).toBe("");
    expect(again).toEqual(doc);
  });

  it("accepts an already parsed object", () => {
    expect(parseNotes(fixture()).notes).toHaveLength(3);
  });

  it("keeps the core's shapes untouched, extra fields included", () => {
    const doc = parseNotes(fixtureText);
    expect(doc.notes[0]?.shapes[0]).toEqual(fixture().notes[0].shapes[0]);
  });

  it("accepts a notes document with no notes", () => {
    const doc = createNotesDocument({ url: "https://example.com/", exportedAt: "2026-12-04T10:00:00Z" });
    expect(parseNotes(serializeNotes(doc))).toEqual(doc);
  });
});

describe("parseNotes: rejects what it cannot read", () => {
  it("rejects text that is not JSON", () => {
    expect(() => parseNotes("{nope")).toThrow(NotesFormatError);
    expect(() => parseNotes("{nope")).toThrow(/not valid JSON/);
  });

  it("rejects a value that is not an object", () => {
    expect(() => parseNotes("[]")).toThrow(/expected a JSON object/);
    expect(() => parseNotes(null)).toThrow(/expected a JSON object/);
  });

  it("rejects an unknown format with a clear message", () => {
    const doc = fixture();
    doc.format = "doodl.web-notes";
    expect(() => parseNotes(doc)).toThrow(NotesFormatError);
    expect(() => parseNotes(doc)).toThrow('expected format "doodl.notes", found "doodl.web-notes"');
  });

  it("rejects a missing format", () => {
    const doc = fixture();
    delete doc.format;
    expect(() => parseNotes(doc)).toThrow(/found none/);
  });

  it("rejects a version above 1 and says what to do", () => {
    const doc = fixture();
    doc.version = 2;
    expect(() => parseNotes(doc)).toThrow(NotesFormatError);
    expect(() => parseNotes(doc)).toThrow(/version 2.*up to 1.*Update the library/);
  });

  it.each([0, -1, 1.5, "1", null])("rejects the version %j", (version) => {
    const doc = fixture();
    doc.version = version;
    expect(() => parseNotes(doc)).toThrow(/version must be a whole number/);
  });

  it("names the path of a bad field", () => {
    const doc = fixture();
    doc.notes[1].target.box.width = "wide";
    expect(() => parseNotes(doc)).toThrow("notes[1].target.box.width must be a finite number");
  });

  it("rejects a note kind or mode that is not a string", () => {
    const kind = fixture();
    kind.notes[0].kind = 5;
    expect(() => parseNotes(kind)).toThrow(/notes\[0\]\.kind must be one of "drawing", "highlight"/);

    const mode = fixture();
    mode.notes[0].mode = ["fixed"];
    expect(() => parseNotes(mode)).toThrow(/notes\[0\]\.mode must be one of/);

    const both = fixture();
    both.notes[0].kind = "sticker";
    both.notes[0].mode = 7;
    expect(() => parseNotes(both)).toThrow(/notes\[0\]\.mode must be a string/);
  });

  it("rejects an unsupported note that has no string id", () => {
    const doc = fixture();
    doc.notes[1].kind = "sticker";
    delete doc.notes[1].id;
    expect(() => parseNotes(doc)).toThrow("notes[1].id must be a string");
  });

  it("rejects a selector with no string type, and a known selector with a bad field", () => {
    const noType = fixture();
    delete noType.notes[0].target.selectors[0].type;
    expect(() => parseNotes(noType)).toThrow("notes[0].target.selectors[0].type must be a string");

    const badValue = fixture();
    badValue.notes[0].target.selectors[0].value = 7;
    expect(() => parseNotes(badValue)).toThrow("notes[0].target.selectors[0].value must be a string");
  });

  it("rejects a shape without id, type or style", () => {
    const doc = fixture();
    delete doc.notes[0].shapes[0].style;
    expect(() => parseNotes(doc)).toThrow("notes[0].shapes[0].style must be an object");
  });

  it("rejects two notes with the same id", () => {
    const doc = fixture();
    doc.notes[1].id = doc.notes[0].id;
    expect(() => parseNotes(doc)).toThrow(/more than one note/);
  });

  it("cuts long file strings in error messages and quotes them", () => {
    const long = `x${"y".repeat(5000)}\n## injected`;
    const format = fixture();
    format.format = long;
    const message = (): string => {
      try {
        parseNotes(format);
      } catch (error) {
        return (error as Error).message;
      }
      return "";
    };
    expect(message().length).toBeLessThan(200);
    expect(message()).not.toContain("\n");

    const ids = fixture();
    ids.notes[0].id = long;
    ids.notes[1].id = long;
    let idMessage = "";
    try {
      parseNotes(ids);
    } catch (error) {
      idMessage = (error as Error).message;
    }
    expect(idMessage).toMatch(/more than one note/);
    expect(idMessage.length).toBeLessThan(200);
    expect(idMessage).not.toContain("\n");

    const attrs = fixture();
    attrs.notes[0].target.element.attributes = { [long]: 5 };
    let attrMessage = "";
    try {
      parseNotes(attrs);
    } catch (error) {
      attrMessage = (error as Error).message;
    }
    expect(attrMessage).toMatch(/must be a string/);
    expect(attrMessage.length).toBeLessThan(200);
  });

  it("rejects a status that is not a string", () => {
    const doc = fixture();
    doc.notes[0].status = 3;
    expect(() => parseNotes(doc)).toThrow("notes[0].status must be a string");
  });
});

describe("status: an export-time snapshot", () => {
  it("is kept by parseNotes and round-trips (the overlay's import path ignores it and resolves again)", () => {
    const doc = parseNotes(fixtureText);
    expect(doc.notes.map((n) => n.status)).toEqual(["exact", "text", "lost"]);
    expect(parseNotes(serializeNotes(doc)).notes.map((n) => n.status)).toEqual(["exact", "text", "lost"]);
  });

  it("is absent when the file has none, and stays absent when written", () => {
    const raw = fixture();
    delete raw.notes[0].status;
    const doc = parseNotes(raw);
    expect("status" in doc.notes[0]!).toBe(false);
    expect(JSON.parse(serializeNotes(doc)).notes[0]).not.toHaveProperty("status");
  });

  it("reads a status it does not know as absent instead of rejecting the file", () => {
    const raw = fixture();
    raw.notes[0].status = "relocated";
    const doc = parseNotes(raw);
    expect(doc.notes).toHaveLength(3);
    expect("status" in doc.notes[0]!).toBe(false);
  });
});

describe("color: an optional colour per note", () => {
  it("is absent in a file without one (older files and links), and stays absent when written", () => {
    const doc = parseNotes(fixtureText);
    expect(doc.notes.every((note) => !("color" in note))).toBe(true);
    expect(JSON.parse(serializeNotes(doc)).notes[0]).not.toHaveProperty("color");
  });

  it("is kept as #rrggbb and round-trips", () => {
    const raw = fixture();
    raw.notes[1].color = "#3e63dd";
    const doc = parseNotes(raw);
    expect(doc.notes.map((note) => note.color)).toEqual([undefined, "#3e63dd", undefined]);
    expect(parseNotes(serializeNotes(doc)).notes[1]!.color).toBe("#3e63dd");
  });

  it("reads anything that is not #rrggbb (a name, a function, a number, markup) as absent, never as an extra field", () => {
    for (const bad of ["red", "#fff", "rgb(1,2,3)", "#e5484d;x:y", "url(javascript:1)", 7, null, {}]) {
      const raw = fixture();
      raw.notes[0].color = bad;
      const note = parseNotes(raw).notes[0]!;
      expect("color" in note, String(bad)).toBe(false);
      expect(JSON.parse(serializeNotes(parseNotes(raw))).notes[0]).not.toHaveProperty("color");
    }
  });
});

describe("pin: an optional offset of the pin from its mark", () => {
  it("is absent in a file without one (older files and links), and stays absent when written", () => {
    const doc = parseNotes(fixtureText);
    expect(doc.notes.every((note) => !("pin" in note))).toBe(true);
    expect(JSON.parse(serializeNotes(doc)).notes[0]).not.toHaveProperty("pin");
  });

  it("is kept as two numbers and round-trips, in the file and through a second read", () => {
    const raw = fixture();
    raw.notes[1].pin = { dx: 12.5, dy: -30 };
    const doc = parseNotes(raw);
    expect(doc.notes.map((note) => note.pin)).toEqual([undefined, { dx: 12.5, dy: -30 }, undefined]);
    expect(parseNotes(serializeNotes(doc)).notes[1]!.pin).toEqual({ dx: 12.5, dy: -30 });
  });

  it("drops anything that is not two sane numbers without throwing, and keeps no leftover of it as an extra field", () => {
    const bad: unknown[] = [
      "left", 7, null, [], {}, { dx: 1 }, { dy: 1 }, { dx: "1", dy: 2 }, { dx: null, dy: 2 }, { dx: NaN, dy: 0 }, { dx: Infinity, dy: 0 },
      { dx: 1e9, dy: 0 }, { dx: 0, dy: -1e9 }, { dx: true, dy: false },
    ];
    for (const value of bad) {
      const raw = fixture();
      raw.notes[0].pin = value;
      const note = parseNotes(JSON.stringify(raw)).notes[0]!;
      expect("pin" in note, JSON.stringify(value)).toBe(false);
      expect(JSON.parse(serializeNotes(parseNotes(raw))).notes[0]).not.toHaveProperty("pin");
    }
  });

  it("writes only dx and dy of a pin read with more", () => {
    const raw = fixture();
    raw.notes[0].pin = { dx: 3, dy: 4, spin: 90 };
    expect(parseNotes(raw).notes[0]!.pin).toEqual({ dx: 3, dy: 4 });
  });
});

describe("label: an optional place and size of the note's text", () => {
  it("is absent in a file without one (older files and links), and stays absent when written", () => {
    const doc = parseNotes(fixtureText);
    expect(doc.notes.every((note) => !("label" in note))).toBe(true);
    expect(JSON.parse(serializeNotes(doc)).notes[0]).not.toHaveProperty("label");
  });

  it("is kept as three numbers and round-trips, in the file and through a second read", () => {
    const raw = fixture();
    raw.notes[1].label = { dx: 12.5, dy: -30, scale: 1.5 };
    const doc = parseNotes(raw);
    expect(doc.notes.map((note) => note.label)).toEqual([undefined, { dx: 12.5, dy: -30, scale: 1.5 }, undefined]);
    expect(parseNotes(serializeNotes(doc)).notes[1]!.label).toEqual({ dx: 12.5, dy: -30, scale: 1.5 });
  });

  it("reads a field that is not a sane number as its default, and drops a value with none, without throwing or leaving an extra field", () => {
    const readable: [unknown, unknown][] = [
      [{ scale: 2 }, { dx: 0, dy: 0, scale: 2 }],
      [{ dx: 4 }, { dx: 4, dy: 0, scale: 1 }],
      [{ dx: "far", dy: 3, scale: 2 }, { dx: 0, dy: 3, scale: 2 }],
      [{ dx: 1, dy: 2, scale: 0 }, { dx: 1, dy: 2, scale: 1 }],
      [{ dx: 1, dy: 2, scale: 9 }, { dx: 1, dy: 2, scale: 1 }],
      [{ dx: 1, dy: 2, scale: -3 }, { dx: 1, dy: 2, scale: 1 }],
      [{ dx: 1e9, dy: 2, scale: NaN }, { dx: 0, dy: 2, scale: 1 }],
      [{ dx: 1, dy: 2, scale: 2, spin: 90 }, { dx: 1, dy: 2, scale: 2 }],
    ];
    for (const [value, want] of readable) {
      const raw = fixture();
      raw.notes[0].label = value;
      expect(parseNotes(JSON.stringify(raw)).notes[0]!.label, JSON.stringify(value)).toEqual(want);
      expect(JSON.parse(serializeNotes(parseNotes(raw))).notes[0].label).toEqual(want);
    }
    const bad: unknown[] = ["left", 7, null, [], {}, { dx: "1", dy: null, scale: "2" }, { dx: NaN, dy: Infinity }, { scale: 100 }, true];
    for (const value of bad) {
      const raw = fixture();
      raw.notes[0].label = value;
      const note = parseNotes(JSON.stringify(raw)).notes[0]!;
      expect("label" in note, JSON.stringify(value)).toBe(false);
      expect(JSON.parse(serializeNotes(parseNotes(raw))).notes[0]).not.toHaveProperty("label");
    }
  });
});

describe("unknown fields", () => {
  /** A copy of the fixture with an unknown field at every level the reader builds. */
  function withExtras(): Record<string, any> {
    const doc = fixture();
    doc.generator = { name: "other-tool", version: "3" };
    doc.page.referrerPolicy = "origin";
    const note = doc.notes[0];
    note.priority = "high";
    note.viewport.orientation = "landscape";
    note.target.confidence = 0.9;
    note.target.box.unit = "css-px";
    note.target.element.landmark = "main";
    note.target.selectors[0].scope = "document";
    note.target.selectors[1].lang = "en";
    return doc;
  }

  it("accepts unknown fields at every level and writes them back", () => {
    const doc = withExtras();
    const parsed = parseNotes(doc);
    expect(JSON.parse(serializeNotes(parsed))).toEqual(doc);
    expect(parseNotes(serializeNotes(parsed))).toEqual(parsed);
  });

  it("keeps the envelope first, then the known fields, then the unknown ones", () => {
    const keys = Object.keys(JSON.parse(serializeNotes(parseNotes(withExtras()))));
    expect(keys).toEqual(["format", "version", "shapeVersion", "page", "notes", "generator"]);
  });

  it("lets the validated value win over the raw one, and never re-adds a field it dropped", () => {
    const doc = fixture();
    doc.page.url = "https://example.com/pricing?token=abc#top";
    doc.notes[0].status = "relocated";
    doc.notes[1].viewport.dpr = 2;
    const parsed = parseNotes(doc);
    expect(parsed.format).toBe(NOTES_FORMAT);
    expect(parsed.page.url).toBe("https://example.com/pricing");
    // An unknown status is dropped, not carried back as an "unknown field".
    expect("status" in parsed.notes[0]!).toBe(false);
    expect(JSON.parse(serializeNotes(parsed)).notes[0]).not.toHaveProperty("status");
    expect(JSON.stringify(parsed)).not.toContain("token=abc");
  });

  it("lets nothing replace the envelope", () => {
    const parsed = parseNotes(fixture());
    expect(parsed.format).toBe(NOTES_FORMAT);
    expect(parsed.version).toBe(NOTES_VERSION);
    expect(parsed.shapeVersion).toBe(1);
  });

  describe("__proto__, constructor and prototype keys", () => {
    const P = '"__proto__": {"polluted": true, "title": "INHERITED"}, "constructor": {"prototype": {"polluted2": true}}, "prototype": {"polluted3": true}, ';
    const poisoned = (): NotesDocument => {
      const text = JSON.stringify(fixture())
        .replace('{"format"', `{${P}"format"`)
        .replace('"page":{', `"page":{${P}`)
        .replace('"notes":[{', `"notes":[{${P}`)
        .replace('"viewport":{', `"viewport":{${P}`)
        .replace('"target":{', `"target":{${P}`)
        .replace('"box":{', `"box":{${P}`)
        .replace('"element":{', `"element":{${P}`)
        // A known selector and an unknown one.
        .replace('"selectors":[{', `"selectors":[{${P}`)
        .replace('"selectors":[', `"selectors":[{"type":"XPathSelector", ${P}"value":"//a"},`);
      return parseNotes(text);
    };

    it("are left out of every object the reader builds", () => {
      const doc = poisoned();
      const note = doc.notes[0]!;
      const levels: Record<string, object> = {
        document: doc,
        page: doc.page,
        note,
        viewport: note.viewport,
        target: note.target,
        box: note.target.box,
        element: note.target.element!,
        unknownSelector: note.target.selectors[0]!,
        knownSelector: note.target.selectors[1]!,
      };
      for (const [name, object] of Object.entries(levels)) {
        for (const key of ["__proto__", "constructor", "prototype"]) {
          expect(Object.hasOwn(object, key), `${name} has own ${key}`).toBe(false);
        }
        expect(Object.getPrototypeOf(object), name).toBe(Object.prototype);
      }
    });

    it("do not pollute Object.prototype or leak into a copy", () => {
      const doc = poisoned();
      expect(({} as any).polluted).toBeUndefined();
      expect(({} as any).polluted2).toBeUndefined();
      expect(({} as any).polluted3).toBeUndefined();
      expect(Object.assign({}, doc.page).title).toBe("Pricing");
      const text = serializeNotes(doc);
      expect(text).not.toContain("polluted");
      expect(text).not.toContain("INHERITED");
    });
  });

  it("keeps each extras list in step with its interface", () => {
    // A fully populated object per interface: `Required<…>` makes the compiler
    // demand every field, and the list must name exactly those.
    const css: Required<CssSelector> = { type: "CssSelector", value: "a" };
    const quote: Required<TextQuoteSelector> = { type: "TextQuoteSelector", exact: "a", prefix: "b", suffix: "c" };
    const box: Required<NoteBox> = { x: 0, y: 0, width: 1, height: 1 };
    const viewport: Required<NoteViewport> = { width: 1, height: 1, dpr: 1, scrollY: 0 };
    const element: Required<NoteElementFacts> = {
      tag: "a", role: "link", name: "n", path: "a", attributes: {}, classes: [], nearbyText: "t",
    };
    const target: Required<NoteTarget> = { selectors: [], fingerprint: "f", box, element };
    const note: Required<Note> = {
      id: "a", kind: "drawing", comment: "", createdAt: "", viewport, mode: "document", target,
      shapes: [], words: "w", status: "exact", color: "#e5484d", pin: { dx: 1, dy: 2 },
      label: { dx: 1, dy: 2, scale: 1 }, endTarget: target,
    };
    const page: Required<NotesPage> = { url: "u", title: "t", exportedAt: "e" };
    const doc: Required<NotesDocument> = {
      format: "doodl.notes", version: 1, shapeVersion: 1, page, notes: [], unsupported: [],
    };
    const keys = (object: object): string[] => Object.keys(object).sort();
    const listed = (list: readonly string[]): string[] => [...list].sort();
    expect(listed(FORMAT_KEYS.document)).toEqual(keys(doc));
    expect(listed(FORMAT_KEYS.page)).toEqual(keys(page));
    expect(listed(FORMAT_KEYS.note)).toEqual(keys(note));
    expect(listed(FORMAT_KEYS.viewport)).toEqual(keys(viewport));
    expect(listed(FORMAT_KEYS.target)).toEqual(keys(target));
    expect(listed(FORMAT_KEYS.box)).toEqual(keys(box));
    expect(listed(FORMAT_KEYS.element)).toEqual(keys(element));
    expect(listed(FORMAT_KEYS.cssSelector)).toEqual(keys(css));
    expect(listed(FORMAT_KEYS.textQuoteSelector)).toEqual(keys(quote));
  });
});

describe("nesting depth", () => {
  const deep = (depth: number): string => "[".repeat(depth) + "]".repeat(depth);
  const nested = /nested too deeply/;

  it("rejects a 100,000-level array in an unknown field, so it cannot fail later in serialize or the brief", () => {
    const text = fixtureText.replace('"format"', `"deep": ${deep(100_000)}, "format"`);
    expect(() => parseNotes(text)).toThrow(NotesFormatError);
    expect(() => parseNotes(text)).toThrow("Invalid notes file: nested too deeply");
  });

  it("rejects a deep array in a shape", () => {
    const doc = fixture();
    let value: unknown[] = [];
    for (let i = 0; i < 100_000; i++) value = [value];
    doc.notes[0].shapes[0].points = value;
    expect(() => parseNotes(doc)).toThrow(nested);
  });

  it("rejects deep objects in an unknown selector and in an unsupported note", () => {
    let value: Record<string, unknown> = {};
    for (let i = 0; i < 20_000; i++) value = { a: value };
    const selector = fixture();
    selector.notes[0].target.selectors.push({ type: "Nested", value });
    expect(() => parseNotes(selector)).toThrow(nested);

    const unsupported = fixture();
    unsupported.notes[0].kind = "sticker";
    unsupported.notes[0].extra = value;
    expect(() => parseNotes(unsupported)).toThrow(nested);
  });

  it("accepts nesting right up to the limit and rejects one level more", () => {
    // The document is level 1 and the unknown field's array is level 2, so `n` nested arrays reach level n + 1.
    const at = (levels: number): string => fixtureText.replace('"format"', `"deep": ${deep(levels - 1)}, "format"`);
    expect(() => parseNotes(at(64))).not.toThrow();
    expect(() => parseNotes(at(65))).toThrow(nested);
  });

  it("accepts a shared object (not a cycle) referenced twice", () => {
    const doc = fixture();
    const shared = { a: { b: 1 } };
    doc.x = shared;
    doc.y = shared;
    expect(() => parseNotes(doc)).not.toThrow();
  });

});

describe("unsupported notes", () => {
  const withUnsupported = (): Record<string, any> => {
    const doc = fixture();
    doc.notes.push({
      id: "n_future",
      kind: "sticker",
      mode: "document",
      comment: "from a later doodl",
      sticker: { emoji: "x" },
    });
    doc.notes.push({ id: "n_future2", kind: "drawing", mode: "sticky", extra: [1, 2] });
    return doc;
  };

  it("moves a note of an unknown kind or mode to `unsupported`, in file order, and keeps the others", () => {
    const parsed = parseNotes(withUnsupported());
    expect(parsed.notes.map((n) => n.id)).toEqual(fixture().notes.map((n: Note) => n.id));
    expect(parsed.unsupported?.map((n) => n.id)).toEqual(["n_future", "n_future2"]);
    expect(parsed.unsupported?.[0]).toEqual(withUnsupported().notes[3]);
  });

  it("writes them back into `notes` on serialize, so the file round-trips", () => {
    const doc = withUnsupported();
    const parsed = parseNotes(doc);
    expect(JSON.parse(serializeNotes(parsed))).toEqual(doc);
    const again = parseNotes(serializeNotes(parsed));
    expect(again).toEqual(parsed);
    expect(serializeNotes(parsed)).not.toContain('"unsupported"');
  });

  it("sets no `unsupported` field when every note is supported", () => {
    expect("unsupported" in parseNotes(fixture())).toBe(false);
  });

  it("does not take part in the unique-id check or in `notes`", () => {
    const doc = withUnsupported();
    doc.notes[4].id = doc.notes[0].id;
    expect(parseNotes(doc).notes).toHaveLength(3);
  });
});

describe("writer types", () => {
  it("createNotesDocument takes only known selectors", () => {
    const note = parseNotes(fixtureText).notes[0]!;
    const known = { ...note, target: { ...note.target, selectors: knownSelectors(note.target) } };
    expect(createNotesDocument({ url: "https://example.com/" }, [known]).notes).toHaveLength(1);
    const unknown = { ...note, target: { ...note.target, selectors: [{ type: "XPathSelector" }] } };
    // @ts-expect-error a writer cannot emit an unknown selector
    createNotesDocument({ url: "https://example.com/" }, [unknown]);
  });
});

describe("tolerant selectors", () => {
  const xpath = { type: "XPathSelector", value: "//main/section[2]/a", refinedBy: { type: "TextPositionSelector", start: 4, end: 9 } };

  it("keeps an unknown selector type and round-trips it, in file order", () => {
    const doc = fixture();
    doc.notes[0].target.selectors.splice(1, 0, xpath);
    const parsed = parseNotes(doc);
    expect(parsed.notes[0]?.target.selectors).toHaveLength(3);
    expect(parsed.notes[0]?.target.selectors[1]).toEqual(xpath);
    expect(JSON.parse(serializeNotes(parsed))).toEqual(doc);
    expect(parseNotes(serializeNotes(parsed))).toEqual(parsed);
  });

  it("tells known from unknown selectors, and resolution sees only the known ones", () => {
    const doc = fixture();
    doc.notes[0].target.selectors.splice(1, 0, xpath);
    const target = parseNotes(doc).notes[0]!.target;
    expect(target.selectors.map(isKnownSelector)).toEqual([true, false, true]);
    expect(knownSelectors(target).map((s) => s.type)).toEqual(["CssSelector", "TextQuoteSelector"]);
    expect(statusFromSelectors(target)).toBeUndefined();
  });

  it("treats a note whose only selectors are unknown as lost", () => {
    const doc = fixture();
    doc.notes[0].target.selectors = [xpath, { type: "RangeSelector" }];
    const target = parseNotes(doc).notes[0]!.target;
    expect(target.selectors).toHaveLength(2);
    expect(knownSelectors(target)).toEqual([]);
    expect(statusFromSelectors(target)).toBe("lost");
  });

  it("treats a note with no selectors as lost", () => {
    expect(statusFromSelectors({ selectors: [] })).toBe("lost");
  });

  it("still checks the fields of a known selector type", () => {
    const doc = fixture();
    doc.notes[0].target.selectors[1] = { type: "TextQuoteSelector" };
    expect(() => parseNotes(doc)).toThrow("selectors[1].exact must be a string");
  });
});

describe("endTarget", () => {
  const withEnd = (endTarget: unknown): Record<string, any> => {
    const doc = fixture();
    doc.notes[0].endTarget = endTarget;
    return doc;
  };
  const drawing = fixture().notes[0];

  it("is read like a target, and written back as it was", () => {
    expect(drawing.kind).toBe("drawing");
    const end = { ...drawing.target, extra: { kept: true } };
    const doc = parseNotes(withEnd(end));
    expect(doc.notes[0]!.endTarget).toEqual(end);
    expect(JSON.parse(serializeNotes(doc)).notes[0].endTarget).toEqual(end);
  });

  it.each([null, 5, "x", [], {}, { selectors: [] }, { ...drawing.target, box: { x: 0, y: 0, width: -1, height: 1 } }, { ...drawing.target, selectors: [{ type: "CssSelector" }] }])(
    "is dropped when it is no target, and the note stays: %j",
    (endTarget) => {
      const doc = parseNotes(withEnd(endTarget));
      expect(doc.notes).toEqual(parseNotes(fixtureText).notes);
      expect(doc.notes[0]).not.toHaveProperty("endTarget");
    },
  );

  it("is nothing for a highlight", () => {
    const doc = fixture();
    const highlight = doc.notes.find((note: Record<string, unknown>) => note.kind === "highlight") ?? Object.assign(doc.notes[0], { kind: "highlight", shapes: [] });
    highlight.endTarget = highlight.target;
    expect(parseNotes(doc).notes.every((note) => note.endTarget === undefined)).toBe(true);
  });

  it("a file without one reads and writes as ever", () => {
    expect(JSON.parse(serializeNotes(parseNotes(fixtureText)))).toEqual(JSON.parse(fixtureText));
  });
});

describe("shapeVersion", () => {
  it("is written by createNotesDocument and serializeNotes, right after format and version", () => {
    const doc = createNotesDocument({ url: "https://example.com/", exportedAt: "2026-12-04T10:00:00Z" });
    expect(doc.shapeVersion).toBe(1);
    expect(Object.keys(JSON.parse(serializeNotes(doc))).slice(0, 3)).toEqual(["format", "version", "shapeVersion"]);
  });

  it("is written by serializeNotes even when the document object lacks it", () => {
    const doc = parseNotes(fixtureText) as Record<string, any>;
    delete doc.shapeVersion;
    const written = JSON.parse(serializeNotes(doc as any));
    expect(written.shapeVersion).toBe(1);
    expect(Object.keys(written).slice(0, 3)).toEqual(["format", "version", "shapeVersion"]);
  });

  it("is read from the file", () => {
    expect(parseNotes(fixtureText).shapeVersion).toBe(1);
  });

  it("reads a file without it as shape version 1, and writes it back", () => {
    const doc = fixture();
    delete doc.shapeVersion;
    const parsed = parseNotes(doc);
    expect(parsed.shapeVersion).toBe(1);
    expect(JSON.parse(serializeNotes(parsed)).shapeVersion).toBe(1);
  });

  it("rejects a shapeVersion above what the library knows, and says to update", () => {
    const doc = fixture();
    doc.shapeVersion = 2;
    expect(() => parseNotes(doc)).toThrow(NotesFormatError);
    expect(() => parseNotes(doc)).toThrow(/newer doodl.*shape version 2.*up to 1.*Update the library/);
  });

  it.each([0, -1, 1.5, "1", null])("rejects the shapeVersion %j", (shapeVersion) => {
    const doc = fixture();
    doc.shapeVersion = shapeVersion;
    expect(() => parseNotes(doc)).toThrow(/shapeVersion must be a whole number/);
  });
});

describe("page URL clean-up", () => {
  it.each([
    ["https://example.com/pricing?token=abc#top", "https://example.com/pricing"],
    ["https://example.com/pricing#doodl=eJxLz", "https://example.com/pricing"],
    ["https://example.com/pricing?x=1", "https://example.com/pricing"],
    ["https://user:secret@example.com/a/b?q=1#h", "https://example.com/a/b"],
    ["http://localhost:3000/app?session=1", "http://localhost:3000/app"],
    ["https://example.com/pricing", "https://example.com/pricing"],
    ["/pricing?x=1#y", "/pricing"],
    ["pricing#top", "pricing"],
    ["//user:pw@host.example/p?q#h", "//host.example/p"],
    ["//host.example:8080/p/q?x=1", "//host.example:8080/p/q"],
    ["file:///Users/someone/site/index.html?x=1#top", "file:///…/index.html"],
    ["file:///C:/Users/someone/site/a.html", "file:///…/a.html"],
    ["file://nas.local/share/someone/b.html", "file:///…/b.html"],
    ["file:///…/index.html", "file:///…/index.html"],
  ])("cleanPageUrl(%s) = %s", (input, expected) => {
    expect(cleanPageUrl(input)).toBe(expected);
  });

  it("leaves no local path or user name from a file: URL in a notes file", () => {
    const doc = fixture();
    doc.page.url = "file:///Users/someone/secret-project/index.html?x=1";
    const text = serializeNotes(parseNotes(doc));
    expect(text).not.toContain("someone");
    expect(text).not.toContain("secret-project");
    expect(JSON.parse(text).page.url).toBe("file:///…/index.html");
  });

  it("strips query and fragment when a file is read", () => {
    const doc = fixture();
    doc.page.url = "https://example.com/pricing?token=abc&utm=x#doodl=zzz";
    expect(parseNotes(doc).page.url).toBe("https://example.com/pricing");
  });

  it("strips query and fragment when a file is written", () => {
    const doc = parseNotes(fixtureText);
    doc.page.url = "https://example.com/pricing?token=abc#top";
    expect(JSON.parse(serializeNotes(doc)).page.url).toBe("https://example.com/pricing");
  });

  it("strips query and fragment in createNotesDocument", () => {
    expect(createNotesDocument({ url: "https://example.com/a?b=1#c" }).page.url).toBe("https://example.com/a");
  });
});

describe("migrate", () => {
  it("passes a version 1 document through unchanged", () => {
    const doc = fixture();
    expect(migrate(doc)).toEqual(fixture());
  });
});
