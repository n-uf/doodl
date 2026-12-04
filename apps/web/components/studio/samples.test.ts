import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config.mjs";
import { DEFAULT_SAMPLE, SAMPLE_PDFS } from "./samples";

const PUBLIC = join(__dirname, "../../public");

describe("sample PDFs", () => {
  it("the studio list and the noindex headers name the same files", async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const noindexed = rules
      .filter((r) => r.source.endsWith(".pdf") && r.headers.some((h) => h.key === "X-Robots-Tag" && h.value === "noindex"))
      .map((r) => r.source)
      .sort();
    expect(noindexed).toEqual(SAMPLE_PDFS.map((s) => s.path).sort());
  });

  it("every sample file exists in public/", () => {
    for (const s of SAMPLE_PDFS) expect(existsSync(join(PUBLIC, s.path)), s.path).toBe(true);
  });

  it("ids and names are unique, and exactly one sample is the default", () => {
    expect(new Set(SAMPLE_PDFS.map((s) => s.id)).size).toBe(SAMPLE_PDFS.length);
    expect(new Set(SAMPLE_PDFS.map((s) => s.name)).size).toBe(SAMPLE_PDFS.length);
    expect(SAMPLE_PDFS.filter((s) => s.default)).toHaveLength(1);
    expect(DEFAULT_SAMPLE.default).toBe(true);
  });

  it("no PDF in public/ is left out of the list", async () => {
    const { readdirSync } = await import("node:fs");
    const pdfs = readdirSync(PUBLIC).filter((f) => f.endsWith(".pdf")).map((f) => `/${f}`).sort();
    expect(pdfs).toEqual(SAMPLE_PDFS.map((s) => s.path).sort());
  });
});
