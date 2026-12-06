/**
 * Two merges on the selection path, two options, and their red controls: `selectionOptions.mergeHighlights` joins only a
 * selection's own rects (one per row); the engine's `mergeHighlights` alone decides whether a new highlight takes in the
 * highlights it touches. Each mutant breaks one half, and a named assertion of
 * src/drivers/__tests__/selection-keeps-marks-apart.test.ts has to fail on it. Run with the repository's mutant runner
 * (scripts/mutants.mjs):
 *
 *   node scripts/selection-merge-mutants.mjs           every mutant (in the package's folder)
 *   node scripts/selection-merge-mutants.mjs s1        these
 *   node scripts/selection-merge-mutants.mjs control   none: the tests as they are, all green
 */
import { startVitest } from "vitest/node";
import { runMutants } from "../../../scripts/mutants.mjs";

const VIEW = "src/page-view.ts";
const TEST = "src/drivers/__tests__/selection-keeps-marks-apart.test.ts";

const MUTANTS = [
  {
    n: "s1",
    what: "the selection's spans left unjoined: the page's merge flag wins over selectionOptions.mergeHighlights",
    patches: [[VIEW, "return { mergeHighlights: this._mergeHighlights, ...this._selectionOptions };", "return { ...this._selectionOptions, mergeHighlights: this._mergeHighlights };"]],
    by: [TEST, /joins spans/],
  },
  {
    n: "s2",
    what: "the selection path merges into a touching mark of another annotation: selectionOptions.mergeHighlights also merges marks",
    patches: [[VIEW, "    if (this._mergeHighlights) {", "    if (this.getTextSelectionOptions().mergeHighlights ?? true) {"]],
    by: [TEST, /keeps apart/],
  },
];

await runMutants({ startVitest, packagePath: "packages/doodl", mutants: MUTANTS });
