/**
 * find's host test, `accept(text, start, end)`, and its red controls: each mutant breaks one part of the rule (asked
 * once for each place, before the join and before any box, with the offsets of the index's own text), and a named
 * assertion of src/__tests__/text-layer-search.test.ts has to fail on it. Run with the repository's mutant runner
 * (scripts/mutants.mjs):
 *
 *   node scripts/find-accept-mutants.mjs            every mutant (in the package's folder)
 *   node scripts/find-accept-mutants.mjs a1 a4      these
 *   node scripts/find-accept-mutants.mjs control    none: the tests as they are, all green
 */
import { startVitest } from "vitest/node";
import { runMutants } from "../../../scripts/mutants.mjs";

const SEARCH = "src/text-layer/search.ts";
const TEST = "src/__tests__/text-layer-search.test.ts";

const ASK = "    if (!accept || accept(text, start, end)) yield [start, end];";
const TAKE_INDEX = "  { text }: TextLayerIndex,\n  query: string,";

const MUTANTS = [
  {
    n: "a1",
    what: "the box computed before the test: every place is measured, then asked",
    patches: [
      [SEARCH, TAKE_INDEX, "  { text, getRects }: TextLayerIndex,\n  query: string,"],
      [SEARCH, ASK, `    getRects(start, end);\n${ASK}`],
    ],
    by: [TEST, /only joined accepted places are measured/, /property 8/],
  },
  {
    n: "a2",
    what: "accept applied after the join: the host tests the union of overlapping places",
    patches: [
      [SEARCH, ASK, "    yield [start, end];"],
      [SEARCH, "    if (!rects.length) return true;", "    if (!rects.length || (options.accept && !options.accept(index.text, start, end))) return true;"],
    ],
    by: [TEST, /a dropped place does not swallow the next/, /ababab/],
  },
  {
    n: "a3",
    what: "accept ignored: every place the mode keeps is a match",
    patches: [[SEARCH, ASK, "    yield [start, end];"]],
    // (which of the two depends on where the property's shrinking ends: a place to drop, or one that nobody asked about)
    by: [TEST, /joined from accepted places only|no place is left out/, /property 8/],
  },
  {
    n: "a4",
    what: "offsets off by one: the start handed to accept is one unit late",
    patches: [[SEARCH, "accept(text, start, end)) yield", "accept(text, start + 1, end)) yield"]],
    by: [TEST, /the offsets are the place's own/, /has asks the host too/],
  },
  {
    n: "a5",
    what: "offsets off by one: the end handed to accept is one unit late",
    patches: [[SEARCH, "accept(text, start, end)) yield", "accept(text, start, end + 1)) yield"]],
    by: [TEST, /the offsets are the place's own/, /has asks the host too/],
  },
  {
    n: "a6",
    what: "the search goes on after a place instead of one unit further: an overlapping place is never asked",
    patches: [[SEARCH, "layer.text.indexOf(wanted, at + 1)", "layer.text.indexOf(wanted, at + wanted.length)"]],
    by: [TEST, /places that overlap are one match/, /ababab/],
  },
];

await runMutants({ startVitest, packagePath: "packages/doodl", mutants: MUTANTS });
