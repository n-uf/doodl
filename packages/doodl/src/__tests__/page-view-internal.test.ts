import { describe, expect, it } from "vitest";
import * as entry from "../../index";
import * as pageViewModule from "../page-view";

// Engine stage 4: the page view is internal. It joins the public API with the React provider
// (stage 8) and the facade (stage 6), not before: `api.txt` is unchanged and the createDoodl bundle
// does not hold it (the repo's `scripts/api-report.mjs` pins the API and the createDoodl size).
describe("the page view stays internal", () => {
  it("is not on the package entry", () => {
    const exported = entry as Record<string, unknown>;
    for (const name of [
      "PageView",
      "createPageView",
      "getPageViews",
      "PageViewOptions",
      "ResumableSelectController",
    ]) {
      expect(exported[name], name).toBeUndefined();
    }
  });

  it("has its own module with the factory and the registry", () => {
    expect(typeof pageViewModule.createPageView).toBe("function");
    expect(typeof pageViewModule.getPageViews).toBe("function");
    expect(typeof pageViewModule.PageView).toBe("function");
  });
});
