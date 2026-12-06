/**
 * `history: false` through the React bindings and its red controls (i1283): each mutant breaks one part of the host's
 * path (the hook, its history callback, the controller facade), and a named assertion of
 * src/__tests__/host-owns-undo.test.tsx has to fail on it. The core's own red controls are in
 * packages/doodl/scripts/host-owns-undo-mutants.mjs. Run with the repository's mutant runner (scripts/mutants.mjs):
 *
 *   node scripts/host-owns-undo-mutants.mjs            every mutant (in the package's folder)
 *   node scripts/host-owns-undo-mutants.mjs r1         these
 *   node scripts/host-owns-undo-mutants.mjs control    none: the tests as they are, all green
 */
import { startVitest } from "vitest/node";
import { runMutants } from "../../../scripts/mutants.mjs";

const HOOK = "src/document-annotation/use-annotation-document.ts";
const CONTROLLER = "src/page-annotation-controller.ts";
const TEST = "src/__tests__/host-owns-undo.test.tsx";

const MUTANTS = [
  {
    n: "r1",
    what: "the hook drops history: false: the document it makes keeps a history",
    patches: [[HOOK, "      history: options.history,", "      history: options.history === false ? undefined : options.history,"]],
    by: [TEST, /hook history: false keeps no history/],
  },
  {
    n: "r2",
    what: "onHistoryChange fires anyway: the hook reports the history state when it binds",
    patches: [
      [
        HOOK,
        '      doc.on("historyChange", (state) => callbacks.current.onHistoryChange?.(state)),',
        '      (callbacks.current.onHistoryChange?.(doc.historyState()), doc.on("historyChange", (state) => callbacks.current.onHistoryChange?.(state))),',
      ],
    ],
    by: [TEST, /never calls onHistoryChange/],
  },
  {
    n: "r3",
    what: "the controller facade's undo says it acted: true whenever a document is attached",
    patches: [[CONTROLLER, "    return this._doc?.undo() ?? false;", "    return this._doc ? (this._doc.undo(), true) : false;"]],
    by: [TEST, /controller history: false: undo answers as an empty history/],
  },
];

await runMutants({ startVitest, packagePath: "packages/doodl-react", mutants: MUTANTS });
