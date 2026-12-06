/**
 * find's host test, `accept(text, start, end)` (i1323): asked per candidate, before the overlap merge and before any
 * box. Properties over generated pages and phrases (find-cases.ts), on the real find, and the examples the ruling
 * names. Red controls: scripts/find-accept-mutants.mjs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  __testOnly,
  findTextInTextLayer,
  findTextInTextLayerDetailed,
  type FindTextAccept,
  type FindTextOptions,
} from "../text-bounds-finder";
import baseline from "./fixtures/find-baseline.json";
import {
  type FakeText,
  type FindCase,
  generateCases,
  layerOf,
  optionsOf,
  plain,
  type PlainResult,
  stubDom,
} from "./find-cases";

const { buildTextLayerMap, normalizeWithMap, normalizeQuery } = __testOnly;

beforeEach(() => stubDom());
afterEach(() => vi.unstubAllGlobals());

/** Today's results, made by the find before accept existed (8ce6491), with the cases they were made from */
const BASELINE = baseline.cases as (FindCase & { result: PlainResult })[];
const CASES = generateCases(2323, 400);

/** A pure host test that drops about a third of the candidates, chosen by their offsets and a salt */
function someRejected(salt: number): FindTextAccept {
  return (_text, start, end) => (start * 31 + end * 17 + salt) % 3 !== 0;
}

/** Wraps a test so every call and its answer are kept */
function recorded(test: FindTextAccept) {
  const calls: { text: string; start: number; end: number; kept: boolean }[] = [];
  const accept: FindTextAccept = (text, start, end) => {
    const kept = test(text, start, end);
    calls.push({ text, start, end, kept });
    return kept;
  };
  return { accept, calls };
}

/** Accepted candidates, in the order asked (ascending start), merged as the finder merges overlaps */
function unionsOf(ranges: { start: number; end: number }[]): [number, number][] {
  const out: [number, number][] = [];
  for (const { start, end } of ranges) {
    const last = out[out.length - 1];
    if (last && start < last[1]) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

const find = (c: FindCase, extra: Partial<FindTextOptions> = {}) =>
  findTextInTextLayerDetailed(c.query, layerOf(c), { ...optionsOf(c), ...extra });

describe("find accept: properties over generated pages and phrases", () => {
  it("(a) no accept gives today's results", () => {
    expect(BASELINE.length).toBeGreaterThan(300);
    for (const c of BASELINE) {
      expect(plain(find(c)), `default unchanged: ${JSON.stringify(c.spans)} / ${c.query}`).toEqual(c.result);
    }
  });

  it("(b) an accept that always says yes equals the same call without it", () => {
    for (const c of [...BASELINE, ...CASES]) {
      expect(plain(find(c, { accept: () => true })), `always-true is no accept: ${JSON.stringify(c.spans)} / ${c.query}`).toEqual(
        plain(find(c)),
      );
    }
  });

  it("(c) a rejected candidate never reaches box computation", () => {
    let sharpCases = 0;
    let measuredTotal = 0;
    CASES.forEach((c, n) => {
      const measured: [FakeText, number][] = [];
      stubDom(measured);
      const layer = layerOf(c);
      // The finder's own map of the searched string to text nodes; a run is a text node, in layer order
      const { charPositions } = buildTextLayerMap(layer);
      const runs: unknown[] = [];
      for (const p of charPositions) if (p.textNode && !runs.includes(p.textNode)) runs.push(p.textNode);
      const { accept, calls } = recorded(someRejected(n));
      findTextInTextLayerDetailed(c.query, layer, { ...optionsOf(c), accept });

      const charsOf = (start: number, end: number) => {
        const keys: string[] = [];
        for (let i = start; i < end; i++) {
          const p = charPositions[i];
          if (p && !p.synthetic && p.textNode) keys.push(`${runs.indexOf(p.textNode)}:${p.charIndex}`);
        }
        return keys;
      };
      const allowed = new Set(calls.filter((k) => k.kept).flatMap((k) => charsOf(k.start, k.end)));
      if (calls.some((k) => !k.kept && charsOf(k.start, k.end).some((key) => !allowed.has(key)))) sharpCases++;
      measuredTotal += measured.length;
      for (const [node, index] of measured) {
        const run = runs.indexOf(node);
        expect(allowed.has(`${run}:${index}`), `measured only accepted: ${JSON.stringify(c.spans)} / ${c.query}, char ${run}:${index}`).toBe(true);
      }
    });
    // The property has teeth: the spy saw measurements, and many cases had a rejected candidate outside every accepted one
    expect(measuredTotal).toBeGreaterThan(0);
    expect(sharpCases).toBeGreaterThan(20);
  });

  it("(d) the offsets passed to accept slice the searched string to the candidate", () => {
    let callsTotal = 0;
    CASES.forEach((c, n) => {
      const layer = layerOf(c);
      const searched = buildTextLayerMap(layer).fullText;
      const { accept, calls } = recorded(someRejected(n));
      const result = findTextInTextLayerDetailed(c.query, layer, { ...optionsOf(c), accept });
      const query = normalizeQuery(c.query, c.ignoreCase);
      for (const { text, start, end } of calls) {
        expect(text, "accept gets the page's searched string").toBe(searched);
        expect(0 <= start && start < end && end <= text.length, "slice is the candidate: offsets inside the string").toBe(true);
        expect(normalizeWithMap(text.slice(start, end), c.ignoreCase).text, `slice is the candidate: ${JSON.stringify(c.spans)} / ${c.query}`).toBe(
          query,
        );
      }
      // The string accept sees is the one the matches index
      for (const m of result.matches) expect(searched.slice(m.startIndex, m.endIndex)).toBe(m.text);
      callsTotal += calls.length;
    });
    expect(callsTotal).toBeGreaterThan(200);
  });

  it("(e) the matches are exactly the unions of the accepted candidates", () => {
    CASES.forEach((c, n) => {
      const { accept, calls } = recorded(someRejected(n));
      const result = find(c, { accept });
      const unions = unionsOf(calls.filter((k) => k.kept));
      expect(
        result.matches.map((m) => [m.startIndex, m.endIndex]),
        `unions of accepted: ${JSON.stringify(c.spans)} / ${c.query}`,
      ).toEqual(unions.slice(0, c.maxMatches));
      expect(result.truncated, "truncated counts unions").toBe(unions.length > c.maxMatches);
    });
  });
});

describe("find accept: examples", () => {
  const OPTS: FindTextOptions = { scale: 1 };
  const page = (text: string) => layerOf({ spans: [text], gaps: [] });
  const spans = (text: string, accept?: FindTextAccept, extra: Partial<FindTextOptions> = {}) =>
    findTextInTextLayer(text.split("|")[1]!, page(text.split("|")[0]!), { ...OPTS, ...extra, ...(accept ? { accept } : {}) }).map((m) => [
      m.startIndex,
      m.endIndex,
    ]);

  /** A host's same-term test with an edge rule of its own: no letter right before the candidate */
  const noLetterBefore: FindTextAccept = (text, start) => !/\p{L}/u.test(text[start - 1] ?? "");

  it('"a a" in "a a a": accepted candidates merge into one place; a rejected one drops out', () => {
    expect(spans("a a a|a a"), "today: one union").toEqual([[0, 5]]);
    expect(spans("a a a|a a", () => true), "both accepted: one union").toEqual([[0, 5]]);
    expect(spans("a a a|a a", (_t, s) => s !== 0), "a rejected candidate drops out (first)").toEqual([[2, 5]]);
    expect(spans("a a a|a a", (_t, s) => s !== 2), "a rejected candidate drops out (second)").toEqual([[0, 3]]);
    expect(spans("a a a|a a", () => false), "a rejected candidate drops out (all)").toEqual([]);
  });

  it('"a a" in "ba a a": the candidate the host rejects does not swallow the one after it', () => {
    expect(spans("ba a a|a a"), "today: one union from the b").toEqual([[1, 6]]);
    expect(spans("ba a a|a a", noLetterBefore), "host edge rule keeps the later candidate").toEqual([[3, 6]]);
  });

  it('"$10" in "US$10": word mode drops it before accept; substring mode lets the host keep it', () => {
    const { accept, calls } = recorded(() => true);
    expect(spans("US$10|$10", accept, { matchMode: "word" }), "word mode drops it").toEqual([]);
    expect(calls, "word mode asks no accept for it").toEqual([]);

    // A host's own amount rule: no digit right before, no letter or digit right after
    const amount: FindTextAccept = (text, start, end) => !/\d/.test(text[start - 1] ?? "") && !/[\p{L}\p{N}]/u.test(text[end] ?? "");
    const found = findTextInTextLayer("$10", page("US$10"), { ...OPTS, accept: amount });
    expect(found.map((m) => [m.text, m.startIndex, m.endIndex]), "host keeps $10 in US$10").toEqual([["$10", 2, 5]]);
    expect(findTextInTextLayer("$10", page("US$100"), { ...OPTS, accept: amount }), "host's rule still drops $10 in $100").toEqual([]);
  });
});
