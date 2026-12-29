/**
 * Share links, in plain Node (no DOM): making the notes smaller, the payload, the fragment, and what a 20-note page
 * costs in characters. The overlay's own behaviour (the button, the read-only view, the address) is in the e2e tests.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseNotes, serializeNotes } from "../notes";
import { LINK_KEY, MAX_LINK_CHARS, NEAR_LINK_CHARS, compactForLink, decodeLink, encodeLink, linkVerdict, takeFragment } from "../share";
import { pageWith } from "./fixtures/link-notes";

type Points = { x: number; y: number }[];

describe("compactForLink", () => {
  const doc = pageWith(20);
  const compact = compactForLink(doc);

  it("rounds every coordinate to a whole px and keeps the rest of each shape", () => {
    const oval = compact.notes.find((note) => note.shapes[0]?.type === "ellipse")!;
    const shape = oval.shapes[0] as unknown as Record<string, unknown>;
    for (const key of ["cx", "cy", "rx", "ry"]) expect(Number.isInteger(shape[key]), key).toBe(true);
    expect(shape.style).toEqual({ fill: "none", stroke: "#e5484d", strokeWidth: 3, strokeOpacity: 1, blendMode: "normal" });
    const box = oval.target.box;
    for (const value of [box.x, box.y, box.width, box.height]) expect(Number.isInteger(value)).toBe(true);
    const rect = compact.notes.find((note) => note.shapes[0]?.type === "rect")!.shapes[0] as unknown as Record<string, unknown>;
    for (const key of ["x", "y", "width", "height"]) expect(Number.isInteger(rect[key]), key).toBe(true);
  });

  it("simplifies a freehand path at 1 px: far fewer points, whole px, the ends where they were", () => {
    const pen = doc.notes.find((note) => note.shapes[0]?.type === "freehand")!;
    const before = (pen.shapes[0] as unknown as { points: Points }).points;
    const after = (compact.notes.find((note) => note.id === pen.id)!.shapes[0] as unknown as { points: Points }).points;
    expect(before).toHaveLength(120);
    expect(after.length).toBeLessThan(before.length);
    expect(after.length).toBeGreaterThan(8);
    for (const point of after) {
      expect(Number.isInteger(point.x)).toBe(true);
      expect(Number.isInteger(point.y)).toBe(true);
    }
    expect(after[0]).toEqual({ x: Math.round(before[0]!.x), y: Math.round(before[0]!.y) });
    expect(after.at(-1)).toEqual({ x: Math.round(before.at(-1)!.x), y: Math.round(before.at(-1)!.y) });
    // Every original point is near the simplified path: within the 1 px of the simplification, plus the rounding.
    const near = (p: { x: number; y: number }) => {
      let best = Infinity;
      for (let i = 0; i < after.length - 1; i++) {
        const a = after[i]!;
        const b = after[i + 1]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
        best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
      }
      return best;
    };
    expect(Math.max(...before.map(near))).toBeLessThanOrEqual(1.5 + 1e-9);
  });

  it("rounds a polygon's corners but never drops one", () => {
    const corners = [
      { x: 10.4, y: 10.2 },
      { x: 50.6, y: 10.4 },
      { x: 50.5, y: 10.6 }, // within 1 px of the line from the one before: a pen path would lose it
      { x: 90.2, y: 40.7 },
    ];
    const polygon = { id: "p1", type: "polygon", style: {}, points: corners, closed: true };
    const base = pageWith(1);
    const doc = { ...base, notes: [{ ...base.notes[0]!, shapes: [polygon as never] }] };
    const out = compactForLink(doc).notes[0]!.shapes[0] as unknown as { points: Points; closed: boolean };
    expect(out.points).toEqual([
      { x: 10, y: 10 },
      { x: 51, y: 10 },
      { x: 51, y: 11 },
      { x: 90, y: 41 },
    ]);
    expect(out.closed).toBe(true);
  });

  it("is still the v1 document: it validates, with the same fields, ids, comments and anchors", () => {
    const read = parseNotes(serializeNotes(compact, 0));
    expect(read.format).toBe("doodl.notes");
    expect(read.version).toBe(1);
    expect(read.notes.map((note) => note.id)).toEqual(doc.notes.map((note) => note.id));
    expect(read.notes.map((note) => note.comment)).toEqual(doc.notes.map((note) => note.comment));
    expect(read.notes.map((note) => note.target.selectors)).toEqual(doc.notes.map((note) => note.target.selectors));
    // No field was added to, or taken from, anything.
    const keys = (value: unknown) => Object.keys(value as object).sort();
    expect(read.notes.map(keys)).toEqual(doc.notes.map(keys));
    expect(read.notes.map((note) => keys(note.target))).toEqual(doc.notes.map((note) => keys(note.target)));
    expect(read.notes.map((note) => keys(note.target.box))).toEqual(doc.notes.map((note) => keys(note.target.box)));
    expect(keys(read)).toEqual(keys(parseNotes(serializeNotes(doc))));
  });

  it("does not change the document it was given, and leaves notes of a newer kind as they are", () => {
    const before = JSON.stringify(doc);
    compactForLink(doc);
    expect(JSON.stringify(doc)).toBe(before);
    const newer = { ...doc, unsupported: [{ id: "u1", kind: "sticker", mode: "document", comment: "later", x: 1.5 }] };
    expect(compactForLink(newer).unsupported).toEqual(newer.unsupported);
  });
});

describe("the payload", () => {
  /** Base64url in runs of 64 characters with a `/` between them; only the last run may be shorter. */
  function expectRuns(payload: string) {
    expect(payload).toMatch(/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/);
    const runs = payload.split("/");
    expect(runs.at(-1)!.length).toBeLessThanOrEqual(64);
    for (const run of runs.slice(0, -1)) expect(run).toHaveLength(64);
    return runs;
  }

  it("round-trips text, in base64url with no padding", async () => {
    const text = JSON.stringify({ note: "café, 日本語, \u{1f600}", n: [1.5, 2, 3] });
    const payload = await encodeLink(text);
    expectRuns(payload);
    expect(await decodeLink(payload)).toBe(text);
  });

  it("has a `/` after every 64 characters, so iPhones and Macs take a long link whole, and still fits", async () => {
    const text = serializeNotes(compactForLink(pageWith(20)), 0);
    const payload = await encodeLink(text);
    expect(expectRuns(payload).length).toBeGreaterThan(1);
    expect(`https://example.com/pricing${LINK_KEY}${payload}`.length).toBeLessThanOrEqual(MAX_LINK_CHARS);
    expect(await decodeLink(payload)).toBe(text);
  });

  it("puts no `/` at the end, whatever the length", async () => {
    // Text that does not deflate, one character more each time: the payload's length goes past a whole number of runs.
    const noise = Array.from({ length: 200 }, (_, i) => String.fromCharCode(33 + ((i * i * 31 + i * 17) % 94))).join("");
    const lengths = new Set<number>();
    for (let length = 1; length <= noise.length; length++) {
      const text = noise.slice(0, length);
      const payload = await encodeLink(text);
      lengths.add(expectRuns(payload).at(-1)!.length);
      expect(await decodeLink(payload)).toBe(text);
    }
    expect(lengths).toContain(64);
  });

  it("reads the first links, which have no `/`", async () => {
    const text = serializeNotes(compactForLink(pageWith(20)), 0);
    const payload = await encodeLink(text);
    const legacy = payload.replaceAll("/", "");
    expect(legacy).not.toBe(payload);
    // (With both of base64url's own characters in it: a `_` is a `/` in base64, so the order of the two steps shows.)
    expect(legacy).toMatch(/_/);
    expect(legacy).toMatch(/-/);
    expect(await decodeLink(legacy)).toBe(text);
  });

  it("refuses what is not a payload", async () => {
    for (const bad of ["", "///", "!!!", "abc", "abc+def", "abc def", "SGVsbG8", "a".repeat(5000)]) {
      await expect(decodeLink(bad), bad.slice(0, 12)).rejects.toThrow();
    }
    // A good payload with one character that is not base64url's: refused for that, not read without it.
    const good = await encodeLink("a note");
    for (const extra of ["+", " ", "=", "\n"]) await expect(decodeLink(good + extra), JSON.stringify(extra)).rejects.toThrow("invalid share payload");
  });
});

describe("a page with 20 notes", () => {
  it("fits in a link, and the link reads back as the same notes", async () => {
    const doc = pageWith(20);
    const raw = serializeNotes(doc, 0);
    const compact = serializeNotes(compactForLink(doc), 0);
    const payload = await encodeLink(compact);
    const url = `https://example.com/pricing${LINK_KEY}${payload}`;
    // The figure the stage report quotes.
    console.info(`20 notes: ${raw.length} chars of JSON, ${compact.length} made smaller, ${payload.length} in the payload, ${url.length} in the link (limit ${MAX_LINK_CHARS})`);
    expect(url.length).toBeLessThanOrEqual(MAX_LINK_CHARS);
    expect(payload.length).toBeLessThan((await encodeLink(raw)).length);
    const read = parseNotes(await decodeLink(payload));
    expect(read.notes).toHaveLength(20);
    expect(read.notes.map((note) => note.comment)).toEqual(doc.notes.map((note) => note.comment));
  });

  it("is over the limit for a page with far more", async () => {
    const payload = await encodeLink(serializeNotes(compactForLink(pageWith(80)), 0));
    expect(payload.length + LINK_KEY.length + 30).toBeGreaterThan(MAX_LINK_CHARS);
  });
});

describe("a note's pin offset", () => {
  it("goes through a link in whole pixels and comes back; a note without one stays without", async () => {
    const doc = pageWith(2);
    doc.notes[0]!.pin = { dx: 12.4, dy: -30.6 };
    const read = parseNotes(await decodeLink(await encodeLink(serializeNotes(compactForLink(doc), 0))));
    expect(read.notes.map((note) => note.pin)).toEqual([{ dx: 12, dy: -31 }, undefined]);
  });
});

describe("a note's text place and size", () => {
  it("goes through a link (offsets in whole pixels, the size to two decimals) and comes back; a note without one stays without", async () => {
    const doc = pageWith(2);
    doc.notes[0]!.label = { dx: 12.4, dy: -30.6, scale: 1.4567 };
    const read = parseNotes(await decodeLink(await encodeLink(serializeNotes(compactForLink(doc), 0))));
    expect(read.notes.map((note) => note.label)).toEqual([{ dx: 12, dy: -31, scale: 1.46 }, undefined]);
  });

  it("leaves out what is the default (a missing field is read as its default), and a text that is all default altogether", async () => {
    const doc = pageWith(3);
    doc.notes[0]!.label = { dx: 12, dy: 0, scale: 1 };
    doc.notes[1]!.label = { dx: 0.2, dy: -0.4, scale: 1.001 };
    doc.notes[2]!.label = { dx: 0, dy: 5, scale: 2 };
    const compact = compactForLink(doc);
    expect(compact.notes.map((note) => note.label)).toEqual([{ dx: 12 }, undefined, { dy: 5, scale: 2 }]);
    expect(Object.keys(compact.notes[1]!)).not.toContain("label");
    const read = parseNotes(await decodeLink(await encodeLink(serializeNotes(compact, 0))));
    expect(read.notes.map((note) => note.label)).toEqual([{ dx: 12, dy: 0, scale: 1 }, undefined, { dx: 0, dy: 5, scale: 2 }]);
  });
});

describe("a note's colour", () => {
  it("goes through a link and comes back; a note without one stays without", async () => {
    const doc = pageWith(2);
    doc.notes[0]!.color = "#8e4ec6";
    const read = parseNotes(await decodeLink(await encodeLink(serializeNotes(compactForLink(doc), 0))));
    expect(read.notes.map((note) => note.color)).toEqual(["#8e4ec6", undefined]);
  });
});

describe("linkVerdict", () => {
  it("says nothing of the size up to the near mark", () => {
    for (const length of [1, 3000, NEAR_LINK_CHARS]) expect(linkVerdict(length)).toEqual({ size: "ok", message: "Copied the link." });
  });

  it("says how near a link is to the limit once it is over 6,000 characters (it is still made)", () => {
    for (const length of [NEAR_LINK_CHARS + 1, 7000, MAX_LINK_CHARS]) {
      const verdict = linkVerdict(length);
      expect(verdict.size).toBe("near");
      expect(verdict.message).toBe(
        `Copied the link. It's ${length.toLocaleString("en-US")} of the 8,000 characters a link may have; some chat and email apps cut long links.`,
      );
    }
  });

  it("names both numbers over the limit", () => {
    expect(linkVerdict(9214)).toEqual({
      size: "over",
      message: "This link would be 9,214 characters; links are limited to 8,000 so chat and email apps don't cut them.",
    });
    expect(linkVerdict(MAX_LINK_CHARS + 1).size).toBe("over");
  });
});

describe("takeFragment", () => {
  /** The window has just this address and a history: the calls it gets with a new one. */
  function windowAt(href: string, state: unknown = { s: 1 }) {
    const calls: Array<[unknown, string, string]> = [];
    vi.stubGlobal("window", {
      location: { href, hash: new URL(href).hash },
      history: { state, replaceState: (...args: [unknown, string, string]) => void calls.push(args) },
    });
    return calls;
  }
  afterEach(() => void vi.unstubAllGlobals());

  it("returns the payload and removes only the fragment, keeping the path, the query and the state", () => {
    const calls = windowAt(`https://example.com/a/b?x=1&y=2${LINK_KEY}abc_-123`);
    expect(takeFragment()).toBe("abc_-123");
    expect(calls).toEqual([[{ s: 1 }, "", "https://example.com/a/b?x=1&y=2"]]);
  });

  it("keeps a hash route or an anchor that comes before it", () => {
    const route = windowAt(`https://example.com/app?x=1#/pricing${LINK_KEY}zzz`);
    expect(takeFragment()).toBe("zzz");
    expect(route[0]![2]).toBe("https://example.com/app?x=1#/pricing");
    const anchor = windowAt(`https://example.com/#pricing${LINK_KEY}zzz`);
    expect(takeFragment()).toBe("zzz");
    expect(anchor[0]![2]).toBe("https://example.com/#pricing");
  });

  it("keeps the `/` inside the payload, after a hash route too", () => {
    const plain = windowAt(`https://example.com/a?x=1${LINK_KEY}aaa/bbb`);
    expect(takeFragment()).toBe("aaa/bbb");
    expect(plain[0]![2]).toBe("https://example.com/a?x=1");
    const route = windowAt(`https://example.com/app#/pricing${LINK_KEY}aaa/bbb`);
    expect(takeFragment()).toBe("aaa/bbb");
    expect(route[0]![2]).toBe("https://example.com/app#/pricing");
  });

  it("does nothing to an address without it", () => {
    for (const href of ["https://example.com/a", "https://example.com/a#/pricing", "https://example.com/a#doodl", "https://example.com/a?doodl=1"]) {
      const calls = windowAt(href);
      expect(takeFragment()).toBeUndefined();
      expect(calls).toEqual([]);
    }
  });

  it("hands Next a copy of its state without the __NA mark (so Next adopts the address), and leaves the state it was given alone", () => {
    const state = { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: [1, 2], other: "kept" };
    const calls = windowAt(`https://example.com/a?x=1${LINK_KEY}abc`, state);
    expect(takeFragment()).toBe("abc");
    expect(calls).toEqual([[{ __PRIVATE_NEXTJS_INTERNALS_TREE: [1, 2], other: "kept" }, "", "https://example.com/a?x=1"]]);
    expect(calls[0]![0]).not.toBe(state);
    expect(state).toEqual({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: [1, 2], other: "kept" });
    // Another state (and no state at all) goes through as it is.
    const plain = windowAt(`https://example.com/a${LINK_KEY}abc`, null);
    takeFragment();
    expect(plain[0]![0]).toBeNull();
    const pages = { _N: true, url: "/a" };
    const other = windowAt(`https://example.com/a${LINK_KEY}abc`, pages);
    takeFragment();
    expect(other[0]![0]).toBe(pages);
  });

  it("still returns the payload when the page may not change its address", () => {
    windowAt(`https://example.com/a${LINK_KEY}abc`);
    window.history.replaceState = () => {
      throw new Error("SecurityError");
    };
    expect(takeFragment()).toBe("abc");
  });
});
