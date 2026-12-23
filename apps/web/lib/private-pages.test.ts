import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { metadata as buttonDemo } from "@/app/button-demo/layout";
import { metadata as gallery } from "@/app/gallery/layout";
import { metadata as phone } from "@/app/phone/layout";
import robots from "@/app/robots";
import { metadata as settings } from "@/app/settings/layout";
import { SITE_PAGES } from "./site-types";

const pages = { "/gallery": gallery, "/settings": settings, "/button-demo": buttonDemo, "/phone": phone };

describe("the pages kept out of search", () => {
  it.each(Object.entries(pages))("%s says noindex, and is in neither the sitemap nor llms.txt", (path, metadata) => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
    // app/sitemap.ts lists SITE_PAGES
    expect(SITE_PAGES.map((p) => p.href as string)).not.toContain(path);
    const llms = readFileSync(join(__dirname, "..", "content", "doodl", "llms.txt"), "utf8");
    expect(llms).not.toMatch(new RegExp(`n-uf\\.com${path}(?![\\w-])`));
  });

  it("robots.txt blocks none of them, so the tag can be read", () => {
    const { rules } = robots();
    expect(rules).toEqual({ userAgent: "*", allow: "/" });
  });

  it("/phone claims a phone frame, not a phone, and does not point at the home page", () => {
    expect(phone.title).toEqual({ absolute: "doodl in a phone frame: the live drawing studio" });
    expect(phone.description).toContain("phone frame");
    expect(phone.description!.length).toBeLessThanOrEqual(155);
    expect(phone.alternates).toEqual({ canonical: null });
  });
});
