/**
 * Text selection mode "host" (i1245): doodl hands a finished text selection to the host and makes the mark only when
 * the host commits it. One red control per rule the Dossier redaction council ruled (§12.3 and §12.7 of its ruling):
 * each mutant breaks one part of a rule, and a named assertion of src/drivers/__tests__/host-text-selection.test.ts
 * has to fail on it. Run with the repository's mutant runner (scripts/mutants.mjs):
 *
 *   node scripts/host-selection-mutants.mjs           every mutant (in the package's folder)
 *   node scripts/host-selection-mutants.mjs h1 h7     these
 *   node scripts/host-selection-mutants.mjs control   none: the tests as they are, all green
 */
import { startVitest } from "vitest/node";
import { runMutants } from "../../../scripts/mutants.mjs";

const DRIVER = "src/drivers/document-text-selection.ts";
const DOCUMENT = "src/document/annotation-document.ts";
const BINDER = "src/document/input-binder.ts";
const TEST = "src/drivers/__tests__/host-text-selection.test.ts";

const MUTANTS = [
  {
    n: "h1",
    what: "a per-page setting: the mode holds only on the page that registered first",
    patches: [[DRIVER, '    if (this._doc.textSelectionMode === "host") {\n      this._hold(', '    if (this._doc.textSelectionMode === "host" && g.start === this._surfaces.values().next().value) {\n      this._hold(']],
    by: [TEST, /a report from every page/],
  },
  {
    n: "h2",
    what: "a commit from the live selection: the mark takes the browser's selection string, not the record's text",
    patches: [[DRIVER, "    const parts = record.parts.map((p) => ({ surface: this._surfaceOf(p.surface), part: p.part }));", '    const live = (window.getSelection()?.toString() ?? "").replace(/\\s+/g, " ").trim();\n    const parts = record.parts.map((p) => ({ surface: this._surfaceOf(p.surface), part: { ...p.part, text: live } }));']],
    by: [TEST, /the reported text/],
  },
  {
    n: "h3",
    what: "a second commit makes a mark: a commit does not end the id",
    patches: [[DRIVER, "    this._pending = null;\n    this._redrawPending(record);", "    this._redrawPending(record);"]],
    by: [TEST, /a second commit makes nothing/],
  },
  {
    n: "h4",
    what: "host mode makes a mark by itself: the selection is applied when it is reported",
    patches: [[DRIVER, "    this._pending = record;\n", "    this._pending = record;\n    this.commitParts(parts);\n"]],
    by: [TEST, /made nothing by itself/],
  },
  {
    n: "h5",
    what: "a key acts on a pending selection: Escape cancels it",
    patches: [[BINDER, '        doc.command("escape");', '        if (doc.pendingTextSelection) doc.cancelTextSelection(doc.pendingTextSelection.id);\n        doc.command("escape");']],
    by: [TEST, /Escape leaves the pending selection/],
  },
  {
    n: "h6",
    what: "the pending selection dropped without the document going: a tool change drops it",
    patches: [[DRIVER, "    this._clearPreviews();\n    if (g) this._endContinuing(g);", "    this._clearPreviews();\n    if (g) this._endContinuing(g);\n    this._pending = null;"]],
    by: [TEST, /still pending/],
  },
  {
    n: "h7",
    what: "a triple-click committing at the third press: a click count above 1 never continues",
    patches: [[DRIVER, "    if (e.detail > 1) {", "    if (e.detail > 99) {"]],
    by: [TEST, /nothing committed at the third press/],
  },
  {
    n: "h8",
    what: "replaces dropped: a changed selection is reported as a new one",
    patches: [[DRIVER, "      ...(continued ? { replaces: old.id } : {}),", "      ...{},"]],
    by: [TEST, /the line replaces the word/],
  },
  {
    n: "h9",
    what: "a continuing gesture that ends with nothing reports nothing",
    patches: [[DRIVER, "    if (!pending || g.continues !== pending.id) return;\n    g.continues = null;", "    if (pending || !pending) return;\n    g.continues = null;"]],
    by: [TEST, /exactly one end report/],
  },
  {
    n: "h10",
    what: "the press report comes after the press's dispatch",
    patches: [[DRIVER, '        this._doc.reportTextSelection("textSelectionPress", { pending: pending.id, continues });', '        queueMicrotask(() => this._doc.reportTextSelection("textSelectionPress", { pending: pending.id, continues }));']],
    by: [TEST, /the press report comes inside the press's dispatch/],
  },
  {
    n: "h11",
    what: "a changed default: a document without the option is in host mode",
    patches: [[DOCUMENT, 'this._textSelectionMode = options.textSelection ?? "commit";', 'this._textSelectionMode = options.textSelection ?? "host";']],
    by: [TEST, /the default mode is commit/],
  },
  {
    n: "h12",
    what: "a callback fired in commit mode",
    patches: [[DRIVER, "    this.commitParts(parts);\n    this._endContinuing(g);", '    this.commitParts(parts);\n    this._endContinuing(g);\n    this._doc.reportTextSelection("textSelectionEnd", { id: "x", parts: [], text: "" });']],
    by: [TEST, /no end report in commit mode/],
  },
  {
    n: "h13",
    what: "a commit after a replace makes the old selection's mark",
    patches: [[DRIVER, "    if (!record || record.id !== id) return null;", "    if (!record || (record.id !== id && record.replaces !== id)) return null;"]],
    by: [TEST, /a commit after a replace makes nothing/],
  },
  {
    n: "h14",
    what: "two code paths: the host's commit applies each part itself, not commit mode's function",
    patches: [[DRIVER, "    return this.commitParts(parts, { erase: record.erase });", "    return parts.flatMap(({ surface, part }) => surface.applyTextSelection(part.rects, part.text, { erase: record.erase }) ?? []);"]],
    by: [TEST, /same (marks|history) as commit mode/],
  },
  {
    n: "h15",
    what: "the commit takes the tool at the commit, not the one the selection was made with",
    patches: [[DRIVER, "    return this.commitParts(parts, { erase: record.erase });", "    return this.commitParts(parts);"]],
    by: [TEST, /erased by the commit/],
  },
  {
    n: "h16",
    what: "the press read wrong: Shift on the pending selection does not continue it",
    patches: [[DRIVER, "    return e.shiftKey && isSelectionRange(pending.range);", "    return false;"]],
    by: [TEST, /continues with Shift on the pending selection/],
  },
];

await runMutants({ startVitest, packagePath: "packages/doodl", mutants: MUTANTS });
