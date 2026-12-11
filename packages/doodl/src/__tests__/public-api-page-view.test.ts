/**
 * The package entry (root index.ts, what tsup publishes) exports the document
 * model, page views and the input binder through factories, and keeps the
 * view registry internal.
 */

import { describe, expect, it } from "vitest";
import * as api from "../../index";

describe("package entry: document model and page views", () => {
  it("exports the factories and the keyboard nudge constants", () => {
    for (const name of [
      "createAnnotationDocument",
      "toPageId",
      "createPageView",
      "bindDocumentInput",
      "createDoodl",
      "isClickable",
      "filterClickableShapes",
      "isShapeClickable",
    ]) {
      expect(typeof (api as Record<string, unknown>)[name], name).toBe("function");
    }
    expect(api.KEYBOARD_NUDGE_STEP).toBe(1);
    expect(api.KEYBOARD_NUDGE_STEP_SHIFT).toBe(10);
  });

  it("keeps classes and the view registry out of the value exports", () => {
    const exported = api as Record<string, unknown>;
    for (const internal of [
      "PageView",
      "AnnotationDocument",
      "getPageViews",
      "emitDocumentShapeClick",
    ]) {
      expect(exported[internal], internal).toBeUndefined();
    }
  });
});
