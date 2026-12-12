import { describe, expect, it } from "vitest";
import * as entry from "../../index";
import * as pageViewModule from "../page-view";

// The page view is internal: `createDoodl` runs on one, and it joins the public API with the React
// provider (stage 8), not before (the repo's `scripts/api-report.mjs` pins the API).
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
