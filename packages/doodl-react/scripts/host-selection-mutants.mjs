/**
 * Text selection mode "host" is the document's (i1245): useAnnotationDocument sets it at creation and whenever the
 * option changes, and hands the document's reports to its callbacks. Red controls: each mutant breaks one hand-on, and a
 * named assertion of src/__tests__/use-annotation-document-text-selection.test.tsx has to fail on it. The engine's own
 * rules are packages/doodl/scripts/host-selection-mutants.mjs. Run with the repository's mutant runner
 * (scripts/mutants.mjs):
 *
 *   node scripts/host-selection-mutants.mjs           every mutant (in the package's folder)
 *   node scripts/host-selection-mutants.mjs rh1       these
 *   node scripts/host-selection-mutants.mjs control   none: the tests as they are, all green
 */
import { startVitest } from "vitest/node";
import { runMutants } from "../../../scripts/mutants.mjs";

const HOOK = "src/document-annotation/use-annotation-document.ts";
const TEST = "src/__tests__/use-annotation-document-text-selection.test.tsx";

const MUTANTS = [
  {
    n: "rh1",
    what: "the document is created in commit mode whatever the option says",
    patches: [[HOOK, "      readOnly,\n      textSelection,\n    })", "      readOnly,\n    })"]],
    by: [TEST, /the document is created in the mode/],
  },
  {
    n: "rh2",
    what: "the mode does not follow the option after creation",
    patches: [[HOOK, "    if (textSelection !== undefined) doc.setTextSelectionMode(textSelection);", ""]],
    by: [TEST, /the mode follows the option/],
  },
  {
    n: "rh3",
    what: "the press report is not handed to the host's callback",
    patches: [[HOOK, '      doc.on("textSelectionPress", (p) => callbacks.current.onTextSelectionPress?.(p)),\n', ""]],
    by: [TEST, /the callbacks hear the reports/],
  },
];

await runMutants({ startVitest, packagePath: "packages/doodl-react", mutants: MUTANTS });
