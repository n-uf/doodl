/**
 * find's host test, `accept(text, start, end)`, and its red controls (i1323): each mutant breaks one part of the rule
 * (asked per candidate, before the overlap merge and before any box, on the searched string's own offsets), and a
 * named assertion of src/shapes/common/utils/__tests__/find-accept.test.ts has to fail on it. Run with the
 * repository's mutant runner (scripts/mutants.mjs):
 *
 *   node scripts/find-accept-mutants.mjs            every mutant (in the package's folder)
 *   node scripts/find-accept-mutants.mjs a1 a4      these
 *   node scripts/find-accept-mutants.mjs control    none: the tests as they are, all green
 */
import { startVitest } from "vitest/node";
import { runMutants } from "../../../scripts/mutants.mjs";

const FINDER = "src/shapes/common/utils/text-bounds-finder.ts";
const TEST = "src/shapes/common/utils/__tests__/find-accept.test.ts";

const THE_TEST = "    if (accept && !accept(fullText, origStart, origEnd)) {";

const MUTANTS = [
  {
    n: "a1",
    what: "the box computed before the test: every candidate is measured, then asked",
    patches: [
      [
        FINDER,
        "    // The host's test, on the searched string and its offsets: before the",
        "    boundsForMatch(charPositions, origStart, origEnd, layerRect, scale, mergeRects);\n    // The host's test, on the searched string and its offsets: before the",
      ],
    ],
    by: [TEST, /measured only accepted/, /\(c\)/],
  },
  {
    n: "a2",
    what: "accept applied after the merge: the host tests the union of overlapping candidates",
    patches: [
      [FINDER, THE_TEST, "    if (false) {"],
      [
        FINDER,
        "  finalizeLast();\n  return { matches, truncated };",
        "  finalizeLast();\n  return { matches: accept ? matches.filter((m) => accept(fullText, m.startIndex, m.endIndex)) : matches, truncated };",
      ],
    ],
    by: [TEST, /host edge rule keeps the later candidate/, /ba a a/],
  },
  {
    n: "a3",
    what: "accept ignored: every candidate the mode keeps is a match",
    patches: [[FINDER, THE_TEST, "    if (false && accept) {"]],
    by: [TEST, /a rejected candidate drops out/, /a a a/],
  },
  {
    n: "a4",
    what: "offsets off by one: the start handed to accept is one unit late",
    patches: [[FINDER, "accept(fullText, origStart, origEnd)", "accept(fullText, origStart + 1, origEnd)"]],
    by: [TEST, /slice is the candidate/, /\(d\)/],
  },
  {
    n: "a5",
    what: "offsets off by one: the end handed to accept is one unit late",
    patches: [[FINDER, "accept(fullText, origStart, origEnd)", "accept(fullText, origStart, origEnd + 1)"]],
    by: [TEST, /slice is the candidate/, /\(d\)/],
  },
];

await runMutants({ startVitest, packagePath: "packages/doodl", mutants: MUTANTS });
