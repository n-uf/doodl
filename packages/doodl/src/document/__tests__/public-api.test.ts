import { describe, expect, it } from "vitest";
import * as documentModule from "../index";
import type {
  AnnotationDocument,
  DocumentChangeEvent,
  DocumentSelectionChangeEvent,
  DocumentTransaction,
} from "../index";

// These tests import the document module (src/document/index.ts) directly. The
// model is not on the package entry yet (packages/doodl/index.ts), so they check
// the module's own surface, not the published API. The published API is pinned
// by packages/doodl/api.txt (scripts/api-report.mjs).
describe("document model module surface", () => {
  it("exports the factory and toPageId", () => {
    expect(typeof documentModule.createAnnotationDocument).toBe("function");
    expect(documentModule.toPageId(7)).toBe("7");
  });

  it("exports the in-package internals the document model is built from", () => {
    const exported = documentModule as Record<string, unknown>;
    for (const internal of [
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
      expect(exported[internal], internal).toBeDefined();
    }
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
