import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SITE_PAGES } from "./site-types";

// Every inner page's share image is public/og/<last route segment>.png (lib/page-metadata.ts, scripts/og-images.mjs).
// A page added to SITE_PAGES without `npm run og` would ship an og:image that answers 404.
const inner = SITE_PAGES.filter((p) => p.href !== "/");
const slugOf = (href: string) => {
  const parts = href.split("/").filter(Boolean);
  return parts[0] === "blog" ? parts.join("-") : parts.pop()!; // blog pages: blog.png, blog-<article>.png
};

describe("per-page share images", () => {
  it("each inner page has a distinct slug", () => {
    const slugs = inner.map((p) => slugOf(p.href));
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it.each(inner.map((p) => [p.href, slugOf(p.href)]))("%s has public/og/%s.png under 300 KB", (_href, slug) => {
    const file = join(__dirname, "..", "public", "og", `${slug}.png`);
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).size).toBeLessThan(300 * 1024);
  });
});
