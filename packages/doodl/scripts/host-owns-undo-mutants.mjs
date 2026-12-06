/**
 * `history: false` (a host that keeps its own undo) and its red controls (i1283): each mutant breaks one part of a
 * ruled rule, and a named assertion of src/document/__tests__/host-owns-undo.test.ts or host-owns-undo-keys.test.ts has
 * to fail on it. Run with the repository's mutant runner (scripts/mutants.mjs):
 *
 *   node scripts/host-owns-undo-mutants.mjs            every mutant (in the package's folder)
 *   node scripts/host-owns-undo-mutants.mjs u3 u7      these
 *   node scripts/host-owns-undo-mutants.mjs control    none: the tests as they are, all green
 */
import { startVitest } from "vitest/node";
import { runMutants } from "../../../scripts/mutants.mjs";

const HISTORY = "src/document/document-history.ts";
const DOC = "src/document/annotation-document.ts";
const BINDER = "src/document/input-binder.ts";
const DRIVER = "src/drivers/keyboard-driver.ts";
const RULES = "src/document/__tests__/host-owns-undo.test.ts";
const KEYS = "src/document/__tests__/host-owns-undo-keys.test.ts";

const MUTANTS = [
  {
    n: "u1",
    what: "an entry is still recorded: the history under false keeps what it is given",
    patches: [[HISTORY, "    if (!this.keeps) return null;\n", ""]],
    by: [RULES, /no entry recorded/, /no record/],
  },
  {
    n: "u2",
    what: "the keys are still handled: the binder hands the driver history: true whatever the document",
    patches: [[BINDER, "const history = documentKeepsHistory(doc);", "const history = true;"]],
    by: [KEYS, /the key is not prevented/, /reach the host/],
  },
  {
    n: "u3",
    what: "undo() still restores: the history under false hides its last entry from every answer but takeUndo",
    patches: [
      [HISTORY, "    if (!this.keeps) return null;\n", "    if (!this.keeps) { this.hidden = tx; return null; }\n"],
      [
        HISTORY,
        "  takeUndo(pageId?: PageId): DocumentTransaction | null {\n",
        "  takeUndo(pageId?: PageId): DocumentTransaction | null {\n    if (!this.keeps && this.hidden) { const h = this.hidden; this.hidden = null; return h; }\n",
      ],
    ],
    by: [RULES, /undo(\(\)|\(page\)|"\)| \}\)) answers as an empty history|undo restores nothing/, /unreachable/],
  },
  {
    n: "u4",
    what: "the default switched off (the history): a history left out keeps nothing",
    patches: [[HISTORY, "this.keeps = options !== false;", "this.keeps = options !== false && Object.keys(options).length > 0;"]],
    by: [RULES, /default history: .* records/, /the default/],
  },
  {
    n: "u5",
    what: "the default switched off (the keys): the binder hands the driver history: false for every document",
    patches: [[BINDER, "const history = documentKeepsHistory(doc);", "const history = false;"]],
    by: [KEYS, /default keys: /, /as before/],
  },
  {
    n: "u6",
    what: "the default switched off (the driver): a driver with no history option leaves the undo and redo keys",
    patches: [[DRIVER, "this._history = options.history ?? true;", "this._history = options.history ?? false;"]],
    by: [KEYS, /driver default: /, /left out/],
  },
  {
    n: "u7",
    what: "a key not prevented but stopped: under false the driver stops the undo and redo keys on their way",
    patches: [
      [
        DRIVER,
        "    // Detect commands\n",
        "    if (!this._history && (event.ctrlKey || event.metaKey) && /^[zy]$/i.test(event.key)) {\n      event.stopPropagation();\n      return;\n    }\n    // Detect commands\n",
      ],
    ],
    by: [KEYS, /the key is not stopped/, /reach the host/],
  },
  {
    n: "u8",
    what: "the Mac spelling still handled: under false Cmd+Z, Cmd+Shift+Z and Cmd+Y stay commands",
    patches: [[DRIVER, "    if (this._history) {\n", "    if (this._history || e.metaKey) {\n"]],
    by: [KEYS, /Cmd\+(Shift\+)?[ZY] .*: the key is not prevented/, /Cmd\+/],
  },
  {
    n: "u9",
    what: "a key handled when pressed outside the root: the window listener (keyTarget window) keeps the undo keys",
    patches: [[BINDER, "? { target: window, history }", "? { target: window, history: true }"]],
    by: [KEYS, /outside the root, with keyTarget window: the key is not prevented/, /outside the root/],
  },
  {
    n: "u10",
    what: "another key behaving differently under false: Delete and Backspace ride on the history",
    patches: [[DRIVER, 'if (e.key === "Delete" || e.key === "Backspace") {', 'if ((e.key === "Delete" || e.key === "Backspace") && this._history) {']],
    by: [KEYS, /another key or a gesture behaves the same under history: false/],
  },
  {
    n: "u11",
    what: "a gesture behaving differently under false: a commit's own selection (a drawn mark selected) is dropped",
    patches: [[DOC, "const wanted = o.selection ?? selectionBefore;", "const wanted = this.history.keeps ? (o.selection ?? selectionBefore) : selectionBefore;"]],
    by: [RULES, /same (marks|selection|events) with history off/, /nothing else changes/],
  },
  {
    n: "u12",
    what: "undo() throwing: under false undo() refuses loudly",
    patches: [
      [
        DOC,
        '  undo(pageId?: PageIdInput): boolean {\n    return this.applyHistory("undo", pageId);',
        '  undo(pageId?: PageIdInput): boolean {\n    if (!this.history.keeps) throw new Error("this document keeps no history");\n    return this.applyHistory("undo", pageId);',
      ],
    ],
    by: [RULES, /never throws/, /unreachable/],
  },
  {
    n: "u13",
    what: "entries surviving a switch to false: the undo stack is shared, so a document made again with false finds the old entries",
    patches: [
      [HISTORY, "export class DocumentHistory {", "const SHARED_UNDO: DocumentTransaction[] = [];\nexport class DocumentHistory {"],
      [HISTORY, "  private undoStack: DocumentTransaction[] = [];", "  private undoStack: DocumentTransaction[] = SHARED_UNDO;"],
    ],
    by: [RULES, /entries never survive/, /off means empty/],
  },
];

await runMutants({ startVitest, packagePath: "packages/doodl", mutants: MUTANTS });
