import { describe, expect, it } from "vitest";
import * as entry from "../../../index";
import * as documentModule from "../index";
import type {
  AnnotationDocument,
  DocumentChangeEvent,
  DocumentSelectionChangeEvent,
  DocumentTransaction,
} from "../index";

// The document model is not on the package entry (packages/doodl/index.ts) yet; it
// joins it with its first consumer (the React page layer). Until then the first test
// below checks the real entry, and the others import the document module
// (src/document/index.ts) directly. The published API is pinned by
// packages/doodl/api.txt (scripts/api-report.mjs).
describe("document model and the package entry", () => {
  it("keeps the model off the entry: construction goes through the factory, and the selection model, gesture lock, history class, click helpers, command runner and the DEFAULT_* and NUDGE_* constants stay internal", () => {
    const exported = entry as Record<string, unknown>;
    // createAnnotationDocument and toPageId leave this list when the model joins the entry.
    for (const name of [
      "createAnnotationDocument",
      "toPageId",
      "AnnotationDocument",
      "SelectionModel",
      "GestureLock",
      "DocumentHistory",
      "applyClick",
      "groupByPage",
      "makeSelection",
      "runDocumentCommand",
      "NUDGE_STEP",
      "NUDGE_STEP_SHIFT",
      "DEFAULT_COALESCE_MS",
      "DEFAULT_MAX_HISTORY_ENTRIES",
    ]) {
      expect(exported[name], name).toBeUndefined();
    }
  });
});

describe("document model module surface", () => {
  it("exports the factory and toPageId", () => {
    expect(typeof documentModule.createAnnotationDocument).toBe("function");
    expect(documentModule.toPageId(7)).toBe("7");
  });

  it("the factory builds a working document typed as AnnotationDocument", () => {
    const doc: AnnotationDocument = documentModule.createAnnotationDocument({
      pages: [{ id: 1, width: 10, height: 10 }],
    });
    const seen: DocumentChangeEvent[] = [];
    const sel: DocumentSelectionChangeEvent[] = [];
    doc.on("change", (e) => seen.push(e));
    doc.on("selectionChange", (e) => sel.push(e));
    const tx: DocumentTransaction | null = doc.transact("x", (b) =>
      b.add(1, { id: "a", type: "rect", style: doc.style })
    );
    expect(tx?.label).toBe("x");
    expect(seen).toHaveLength(1);
    expect(sel).toHaveLength(0);
  });
});
