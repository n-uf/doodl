/**
 * Generated find cases and a fake DOM text layer for the find tests (node env, no jsdom).
 *
 * The pages are built from a few short tokens so phrases repeat into themselves ("a a" in "a a a"), sit next to
 * digits and signs ("$10" in "US$10") and cross span gaps, which the overlap merge and a host's test both care about.
 * The fake layer can record every character the glyph measurement touches (a spy on the box step).
 */
import { vi } from "vitest";

import type { FindTextOptions, FindTextResult } from "../text-bounds-finder";

export const LINE_H = 20;

/** One generated case: the page's spans (left to right on one line), the gap after each, the phrase and options */
export interface FindCase {
  spans: string[];
  /** Gap in px after each span but the last: 0 joins, 10 (half the line height) inserts a separator */
  gaps: number[];
  query: string;
  ignoreCase: boolean;
  matchMode: "substring" | "word";
  maxMatches: number;
}

/** A result in plain data, for comparing two runs or a run with a stored one */
export type PlainResult = {
  matches: { text: string; startIndex: number; endIndex: number; bounds: { x: number; y: number; width: number; height: number }[] }[];
  truncated: boolean;
};

export function plain(result: FindTextResult): PlainResult {
  return {
    matches: result.matches.map((m) => ({ text: m.text, startIndex: m.startIndex, endIndex: m.endIndex, bounds: m.bounds.map((b) => ({ ...b })) })),
    truncated: result.truncated,
  };
}

/** mulberry32: a small seeded generator, so a failing case can be found again */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TOKENS = ["a", "a", "a", "A", "a a", "aa", "b", "ba", "$10", "US$10", "1", "0", "x"];
const PHRASES = ["a a", "a", "aa", "a a a", "$10", "1 0", "ba", "A"];

/** `count` cases from `seed` */
export function generateCases(seed: number, count: number): FindCase[] {
  const r = rng(seed);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(r() * list.length)]!;
  const cases: FindCase[] = [];
  while (cases.length < count) {
    const tokens = Array.from({ length: 3 + Math.floor(r() * 6) }, () => pick(TOKENS));
    const page = tokens.reduce((acc, t, i) => (i === 0 ? t : acc + (r() < 0.75 ? " " : "") + t), "");
    // 1 to 3 spans, cut at random places
    const cuts = new Set<number>();
    const spanCount = 1 + Math.floor(r() * 3);
    while (cuts.size < spanCount - 1 && page.length > spanCount) cuts.add(1 + Math.floor(r() * (page.length - 1)));
    const at = [0, ...[...cuts].sort((x, y) => x - y), page.length];
    const spans = at.slice(1).map((end, i) => page.slice(at[i], end)).filter((s) => s.length > 0);
    const gaps = spans.slice(1).map(() => (r() < 0.5 ? 0 : LINE_H / 2));
    let query: string;
    if (r() < 0.5) {
      query = pick(PHRASES);
    } else {
      const start = Math.floor(r() * page.length);
      query = page.slice(start, start + 1 + Math.floor(r() * 5)).trim();
    }
    if (query.length === 0) continue;
    cases.push({
      spans,
      gaps,
      query,
      ignoreCase: r() < 0.7,
      matchMode: r() < 0.5 ? "substring" : "word",
      maxMatches: r() < 0.8 ? 50 : 2,
    });
  }
  return cases;
}

export function optionsOf(c: FindCase): FindTextOptions {
  return { scale: 1, ignoreCase: c.ignoreCase, matchMode: c.matchMode, maxMatches: c.maxMatches };
}

function rectOf(left: number, top: number, width: number, height: number) {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top };
}

/** A fake text node: what the finder reads of a DOM Text */
export interface FakeText {
  textContent: string;
  parentNode: { nodeType: number; getBoundingClientRect: () => ReturnType<typeof rectOf> };
}

/** The layer of a case: one span per string on one line, 10 px per character */
export function layerOf(c: Pick<FindCase, "spans" | "gaps">): HTMLElement {
  const charW = LINE_H / 2;
  let x = 0;
  const nodes: FakeText[] = c.spans.map((text, i) => {
    const left = x;
    const width = text.length * charW;
    x += width + (c.gaps[i] ?? 0);
    return { textContent: text, parentNode: { nodeType: 1, getBoundingClientRect: () => rectOf(left, 0, width, LINE_H) } };
  });
  let i = 0;
  const layer = {
    getBoundingClientRect: () => rectOf(0, 0, 1000, 1000),
    __reset: () => {
      i = 0;
    },
    __next: () => nodes[i++] ?? null,
  };
  return layer as unknown as HTMLElement;
}

/**
 * Stubs the DOM globals the finder reads. With `measured`, `document.createRange` records every character the glyph
 * measurement asks for (as `[node, index]`) and reports an empty box, so the finder falls back to the span slice
 * exactly as without a Range API: the spy watches the box step without changing its result.
 */
export function stubDom(measured?: [FakeText, number][]): void {
  vi.stubGlobal("Node", { ELEMENT_NODE: 1 });
  vi.stubGlobal("NodeFilter", { SHOW_TEXT: 4 });
  vi.stubGlobal("document", {
    createTreeWalker: (root: { __reset: () => void; __next: () => unknown }) => {
      root.__reset();
      return { nextNode: () => root.__next() };
    },
    ...(measured
      ? {
          createRange: () => ({
            setStart: (node: FakeText, index: number) => measured.push([node, index]),
            setEnd: () => {},
            getBoundingClientRect: () => rectOf(0, 0, 0, 0),
          }),
        }
      : {}),
  });
}
