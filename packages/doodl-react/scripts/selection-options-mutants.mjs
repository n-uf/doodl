/**
 * PageAnnotationLayer and PageAnnotationController hand `selectionOptions` on to the engine; red controls: each drops one
 * hand-on, and a named assertion has to fail on it. Run with the repository's mutant runner (scripts/mutants.mjs):
 *
 *   node scripts/selection-options-mutants.mjs           every mutant (in the package's folder)
 *   node scripts/selection-options-mutants.mjs r1        these
 *   node scripts/selection-options-mutants.mjs control   none: the tests as they are, all green
 */
import { startVitest } from "vitest/node";
import { runMutants } from "../../../scripts/mutants.mjs";

const CONTROLLER = "src/page-annotation-controller.ts";
const LAYER = "src/page-annotation-layer.tsx";
const ENGINE_TEST = "src/__tests__/page-annotation-controller-selection.test.ts";
const LAYER_TEST = "src/__tests__/page-annotation-layer-selection-options.test.tsx";

const MUTANTS = [
  {
    n: "r1",
    what: "the controller does not hand selectionOptions to a shared document's page view: a fresh highlight is one box per span",
    patches: [[CONTROLLER, "        mergeHighlights: this._mergeHighlights,\n        selectionOptions: this._selectionOptions,\n        enablePing: this._enablePing,", "        mergeHighlights: this._mergeHighlights,\n        enablePing: this._enablePing,"]],
    by: [ENGINE_TEST, /one box per line, its spans joined/],
  },
  {
    n: "r2",
    what: "the layer does not hand selectionOptions to the controller",
    patches: [[LAYER, "      selectionOptions: p.selectionOptions,\n", ""]],
    by: [LAYER_TEST, /the layer hands selectionOptions on/],
  },
];

await runMutants({ startVitest, packagePath: "packages/doodl-react", mutants: MUTANTS });
