/**
 * A page of notes for the share-link checks: pen loops, ovals, boxes and highlights, each on its own element, made
 * the way a person's hand and the overlay make them (ids like UUIDs, fractional coordinates, ~120 points a stroke,
 * fingerprints, quotes with their surroundings). Seeded, so every run has the same notes.
 */
import { createNotesDocument } from "../../notes";
import type { Note, NotesDocument } from "../../notes";

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const hex = (next: () => number, length: number): string => Array.from({ length }, () => Math.floor(next() * 16).toString(16)).join("");

const WORDS = ["pricing", "plan", "trial", "start", "free", "button", "card", "month", "team", "seats", "reading", "notes", "sync", "export"];
const sentence = (next: () => number, count: number): string =>
  Array.from({ length: count }, () => WORDS[Math.floor(next() * WORDS.length)]).join(" ");

const STYLE = { fill: "none", stroke: "#e5484d", strokeWidth: 3, strokeOpacity: 1, blendMode: "normal" };

/** A pen stroke around a box: a loop of ~120 points the way a mouse makes them, with fractional coordinates. */
function stroke(next: () => number, id: string, cx: number, cy: number, rx: number, ry: number) {
  const points = Array.from({ length: 120 }, (_, i) => {
    const angle = (i / 119) * Math.PI * 2;
    return { x: cx + rx * Math.cos(angle) + (next() - 0.5) * 1.6, y: cy + ry * Math.sin(angle) + (next() - 0.5) * 1.6 };
  });
  return { id, type: "freehand", style: STYLE, points, closed: false };
}

/** `count` notes in the mix a person makes: a pen loop, an oval, a box and a highlight, over and over. */
export function pageWith(count: number): NotesDocument {
  const next = random(7);
  const notes: Note[] = Array.from({ length: count }, (_, i) => {
    const kind = i % 4;
    const x = 40 + next() * 900;
    const y = 200 + next() * 2800;
    const exact = sentence(next, 3);
    const id = `${hex(next, 8)}-${hex(next, 4)}-4${hex(next, 3)}-a${hex(next, 3)}-${hex(next, 12)}`;
    const shapes =
      kind === 0
        ? [stroke(next, `s${i}`, 100 + next() * 20, 30 + next() * 5, 90 + next() * 30, 24 + next() * 10)]
        : kind === 1
          ? [{ id: `s${i}`, type: "ellipse", style: STYLE, cx: 108 + next() * 3, cy: 24.4 + next(), rx: 120 + next() * 4, ry: 34 + next() * 3 }]
          : kind === 2
            ? [{ id: `s${i}`, type: "rect", style: STYLE, x: 4 + next(), y: 4 + next(), width: 392 + next() * 9, height: 112 + next() * 9 }]
            : [];
    const path = `main > section:nth-of-type(${(i % 5) + 1}) > div.plan:nth-of-type(${(i % 3) + 1}) > p`;
    return {
      id,
      kind: kind === 3 ? "highlight" : "drawing",
      comment: `${sentence(next, 6)}. ${sentence(next, 8)}.`,
      createdAt: new Date(1796400000000 + i * 61_000).toISOString(),
      viewport: { width: 1440, height: 900, dpr: 2, scrollY: Math.floor(next() * 2800) },
      mode: "document",
      status: "exact",
      target: {
        selectors: [
          { type: "CssSelector", value: path },
          { type: "TextQuoteSelector", exact, prefix: `${sentence(next, 4)} `, suffix: ` ${sentence(next, 4)}` },
        ],
        fingerprint: `t:${hex(next, 6)}`,
        box: { x, y, width: 200 + next() * 300, height: 40 + next() * 60 },
        element: { tag: "p", path, classes: ["plan-copy"], nearbyText: sentence(next, 12) },
      },
      shapes,
      ...(kind === 3 ? { words: exact } : {}),
    } as Note;
  });
  const doc = createNotesDocument({ url: "https://example.com/pricing", title: "Pricing", exportedAt: "2026-12-04T10:00:00.000Z" });
  return { ...doc, notes };
}
