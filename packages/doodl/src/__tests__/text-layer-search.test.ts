// @vitest-environment jsdom
/**
 * Search in a text layer. Property 8 of the council's list: the host's `accept` is asked for each place of the
 * query, before it is joined with one it overlaps and before any box is measured. Red controls:
 * scripts/find-accept-mutants.mjs.
 */
import * as fc from "fast-check";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { FindTextOptions, TextLayerIndex } from "../contracts";
import { findTextInLayer, findTextInLayerDetailed, hasTextInLayer } from "../text-layer/search";
import { createTextLayerIndex } from "../text-layer/text-layer-index";
import baseline from "./fixtures/text-layer/find-baseline.json";
import jonathanWhitman from "./fixtures/text-layer/jonathan-whitman.json";
import { CHAR, element, installLayout, mountCaptured, mountLayer, pdfLines, row } from "./fixtures/text-layer/layout";
import registeredAddress from "./fixtures/text-layer/registered-address.json";
import softwareDevelopment from "./fixtures/text-layer/software-development.json";

type Accept = NonNullable<FindTextOptions["accept"]>;
type Range = readonly [start: number, end: number];
type Event = { readonly asked: Range; readonly kept: boolean; readonly text: string } | { readonly measured: Range };

/** A property's failure says which assertion it was: the mutants are told apart by it. */
const NAMED = { noDefaultPlugins: true, plugins: [fc.defaultReporter({ includeErrorInReport: true })] };

beforeAll(installLayout);
afterEach(() => document.body.replaceChildren());

/** An index and a host's test that write down what is asked of them, in order. */
function spyOn(index: TextLayerIndex, accept: Accept) {
  const events: Event[] = [];
  return {
    events,
    index: {
      ...index,
      getRects(start: number, end: number) {
        events.push({ measured: [start, end] });
        return index.getRects(start, end);
      },
    },
    accept: ((text, start, end) => {
      const kept = accept(text, start, end);
      events.push({ asked: [start, end], kept, text });
      return kept;
    }) satisfies Accept,
  };
}

/** What find has to do, in the plainest form: every place, then the host's test, then the join. */
function referenceScan(text: string, query: string, accept: Accept) {
  const places: Range[] = [];
  for (let at = 0; at + query.length <= text.length; at++) {
    if (text.slice(at, at + query.length).toLowerCase() === query.toLowerCase()) places.push([at, at + query.length]);
  }
  const joined: [number, number][] = [];
  for (const [start, end] of places.filter(([start, end]) => accept(text, start, end))) {
    const last = joined[joined.length - 1];
    if (last && start < last[1]) last[1] = end;
    else joined.push([start, end]);
  }
  return { places, joined };
}

/** Drops about a third of the places, by where they are. */
const someOf =
  (salt: number): Accept =>
  (_text, start, end) =>
    (start * 31 + end * 17 + salt) % 3 !== 0;

function checkOrder(index: TextLayerIndex, query: string, salt: number, maxMatches: number): number {
  const { places, joined } = referenceScan(index.text, query, someOf(salt));
  const spy = spyOn(index, someOf(salt));
  const found = findTextInLayerDetailed(spy.index, query, { accept: spy.accept, maxMatches });

  expect(found.matches.map(({ start, end }) => [start, end]), "joined from accepted places only").toEqual(joined.slice(0, maxMatches));
  expect(found.truncated, "truncated counts joined matches").toBe(joined.length > maxMatches);
  for (const match of found.matches) {
    expect(index.text.slice(match.start, match.end)).toBe(match.text);
    expect(match.rects.length).toBeGreaterThan(0);
  }

  const asked = spy.events.flatMap((event) => ("asked" in event ? [event.asked] : []));
  expect(asked, "each place is asked once, with its own offsets").toEqual(places.slice(0, asked.length));
  if (!found.truncated) expect(asked, "no place is left out").toHaveLength(places.length);

  const measured = spy.events.flatMap((event) => ("measured" in event ? [event.measured] : []));
  expect(measured, "only joined accepted places are measured").toEqual(joined.slice(0, maxMatches + 1));
  spy.events.forEach((event, i) => {
    if ("asked" in event) return void expect(event.text, "accept gets the index's text").toBe(index.text);
    const before = spy.events.slice(0, i).flatMap((one) => ("asked" in one ? [one.asked[0]] : []));
    const inside = places.filter(([start]) => start >= event.measured[0] && start < event.measured[1]);
    expect(before, "asked before measured").toEqual(expect.arrayContaining(inside.map(([start]) => start)));
  });
  return asked.length;
}

describe("property 8: accept before the join and before any box", () => {
  it("on any text and query, find is the plain scan with accept in front of the join", async () => {
    let askedTotal = 0;
    const word = fc.string({ unit: fc.constantFrom("a", "b", "A", "ab", "."), minLength: 1, maxLength: 8 });
    await fc.assert(
      fc.property(
        fc.array(fc.array(word, { minLength: 1, maxLength: 4 }), { minLength: 1, maxLength: 4 }),
        fc.nat(),
        fc.integer({ min: 1, max: 6 }),
        fc.nat(2),
        fc.constantFrom(1, 2, 50),
        (lines, from, length, salt, maxMatches) => {
          document.body.replaceChildren();
          const index = createTextLayerIndex(pdfLines(lines.map((words) => words.join(" "))));
          const start = from % index.text.length;
          const query = index.text.slice(start, start + length).trim();
          if (query) askedTotal += checkOrder(index, query, salt, maxMatches);
        }
      ),
      { numRuns: 300, ...NAMED }
    );
    expect(askedTotal).toBeGreaterThan(300);
  });

  it.each([
    ["registered-address", registeredAddress],
    ["software-development", softwareDevelopment],
    ["jonathan-whitman", jonathanWhitman],
  ])("on the captured PDF line %s", async (_name, fixture) => {
    const index = createTextLayerIndex(mountCaptured(fixture), { scale: fixture.scale });
    await fc.assert(
      fc.property(fc.nat(index.text.length - 1), fc.integer({ min: 1, max: 8 }), fc.nat(2), (start, length, salt) => {
        const query = index.text.slice(start, start + length).trim();
        if (query) checkOrder(index, query, salt, 50);
      }),
      NAMED
    );
  });

  it('"abab" in "ababab": both places accepted are one match, a dropped one leaves the other whole', () => {
    const index = createTextLayerIndex(mountLayer(row("ababab")));
    const ranges = (accept?: Accept) => findTextInLayer(index, "abab", { accept }).map(({ start, end, rects }) => [start, end, rects]);
    const box = (from: number, to: number) => [{ x: from * CHAR, y: 0, width: (to - from) * CHAR, height: 20 }];
    expect(ranges(), "places that overlap are one match").toEqual([[0, 6, box(0, 6)]]);
    expect(ranges((_text, start) => start !== 0), "a dropped place does not swallow the next").toEqual([[2, 6, box(2, 6)]]);
    expect(ranges((_text, start) => start !== 2)).toEqual([[0, 4, box(0, 4)]]);
    expect(ranges(() => false)).toEqual([]);
  });

  it("a host's edge rule keeps the later place", () => {
    const index = createTextLayerIndex(mountLayer(row("ba a a")));
    const accept: Accept = (text, start) => !/\p{L}/u.test(text[start - 1] ?? "");
    expect(findTextInLayer(index, "a a").map(({ start, end }) => [start, end])).toEqual([[1, 6]]);
    expect(findTextInLayer(index, "a a", { accept }).map(({ start, end }) => [start, end])).toEqual([[3, 6]]);
  });

  it("has asks the host too, and measures nothing", () => {
    const { index, accept, events } = spyOn(createTextLayerIndex(mountLayer(row("one two one"))), (_text, start) => start > 0);
    expect(hasTextInLayer(index, "one", { accept })).toBe(true);
    expect(hasTextInLayer(index, "two", { accept: () => false })).toBe(false);
    expect(hasTextInLayer(index, " ")).toBe(false);
    expect(events, "the offsets are the place's own").toEqual([
      { asked: [0, 3], kept: false, text: "one two one" },
      { asked: [8, 11], kept: true, text: "one two one" },
    ]);
  });
});

describe("find as v1 did it", () => {
  // Made by v1's find before it had `accept`. A gap of half a line made v1 put a space between two spans; in v2 the
  // markup says so, as PDF.js writes it: a `<br>`.
  it("gives v1's results for its 400 generated pages", () => {
    expect(baseline.cases.length).toBeGreaterThan(300);
    for (const { spans, gaps, query, ignoreCase, matchMode, maxMatches, result } of baseline.cases) {
      document.body.replaceChildren();
      let x = 0;
      const layer = mountLayer(
        ...spans.flatMap((text, i) => {
          const span = element("span", row(text, x));
          x += text.length * CHAR + (gaps[i] ?? 0);
          return gaps[i] ? [span, element("br")] : [span];
        })
      );
      const found = findTextInLayerDetailed(createTextLayerIndex(layer), query, {
        ignoreCase,
        matchMode: matchMode as "substring" | "word",
        maxMatches,
      });
      const label = `${JSON.stringify(spans)} / ${query}`;
      expect(found.truncated, label).toBe(result.truncated);
      expect(found.matches.map(({ text, start, end }) => ({ text, startIndex: start, endIndex: end })), label).toEqual(
        result.matches.map(({ text, startIndex, endIndex }) => ({ text, startIndex, endIndex }))
      );
      found.matches.forEach(({ rects }, i) => {
        const { bounds } = result.matches[i]!;
        expect(rects, label).toHaveLength(bounds.length);
        rects.forEach((rect, k) => {
          expect(rect.x, label).toBeCloseTo(bounds[k]!.x);
          expect(rect.width, label).toBeCloseTo(bounds[k]!.width);
        });
      });
    }
  });

  it.each([registeredAddress, softwareDevelopment, jonathanWhitman])("finds $phrase in its captured PDF line, as one box in page units", (fixture) => {
    const { phrase, scale, chars } = fixture;
    const index = createTextLayerIndex(mountCaptured(fixture), { scale });
    const [match, ...others] = findTextInLayer(index, phrase.toLowerCase());
    expect(others).toEqual([]);
    expect(match!.text).toBe(phrase);
    expect(match!.rects).toHaveLength(1);
    expect(match!.rects[0]!.x).toBeCloseTo(chars[match!.start]!.r[0]! / scale);
    expect(match!.rects[0]!.x + match!.rects[0]!.width).toBeCloseTo(chars[match!.end - 1]!.r[2]! / scale);
  });

  const find = (text: string, query: string, options?: FindTextOptions): string[] => {
    document.body.replaceChildren();
    return findTextInLayer(createTextLayerIndex(mountLayer(row(text))), query, options).map((match) => match.text);
  };

  it("compares text in one form: ligatures, accents, spaces, soft hyphens, case", () => {
    expect(find("the o\uFB03ce", "office")).toEqual(["o\uFB03ce"]);
    expect(find("caf\u0065\u0301 noir", "CAFÉ")).toEqual(["caf\u0065\u0301"]);
    expect(find("a \u00A0\t b", "a b")).toEqual(["a \u00A0\t b"]);
    expect(find("confi\u00ADdential", "confidential")).toEqual(["confi\u00ADdential"]);
    expect(find("ΟΔΟΣ", "οδος")).toEqual(["ΟΔΟΣ"]);
    expect(find("Total", "total", { ignoreCase: false })).toEqual([]);
    expect(find("İstanbul x", "x")).toEqual(["x"]);
  });

  it("a character that holds the query twice is asked for once", () => {
    const { index, accept, events } = spyOn(createTextLayerIndex(mountLayer(row("o\uFB00"))), () => true);
    expect(findTextInLayer(index, "f", { accept })).toHaveLength(1);
    expect(events.filter((event) => "asked" in event)).toHaveLength(1);
  });

  it("word mode: only whole words, and a script without spaces has them anywhere", () => {
    const word = { matchMode: "word" } as const;
    expect(find("STANDARD STD", "std", word)).toEqual(["STD"]);
    expect(find("US$10", "$10", word)).toEqual([]);
    expect(find("US$10", "$10")).toEqual(["$10"]);
    expect(find("東京都庁", "東京", word)).toEqual(["東京"]);
    expect(find("Tokyo駅", "駅", word)).toEqual(["駅"]);
    expect(find("𝒜b", "b", { ...word, ignoreCase: false })).toEqual([]);
  });

  it("text that is not shown is no match", () => {
    const layer = mountLayer(element("span", "hidden words"), element("span", row(" shown words")));
    expect(findTextInLayer(createTextLayerIndex(layer), "words").map(({ start }) => start)).toEqual([19]);
  });
});
