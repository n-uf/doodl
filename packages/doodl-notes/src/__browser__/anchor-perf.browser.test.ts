/**
 * Cost guards on a page of about 21,000 elements. The bounds are loose on
 * purpose (several times the cost on an idle laptop): they catch a return to
 * whole-page walks, not noise.
 */

import { afterEach, describe, expect, it } from "vitest";
import { createTarget, resolveTarget, resolveTargets } from "../anchor";
import type { NoteTarget } from "../notes";
import { boxOf, loadPage, type LoadedPage } from "./harness";

let page: LoadedPage | undefined;
afterEach(() => {
  page?.cleanup();
  page = undefined;
});

/** 3000 sections of 7 elements each, with no hooks: every selector is positional. */
function largeHtml(sections = 3000): string {
  let body = "";
  for (let i = 1; i <= sections; i++) {
    body +=
      `<section><h3>Heading ${i}</h3><p>Paragraph ${i} text about topic ${i % 17}.</p>` +
      `<ul><li>one ${i}</li><li>two ${i}</li></ul><a href="#x${i}">link ${i}</a></section>`;
  }
  return `<!doctype html><html><body>${body}</body></html>`;
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] as number;

async function makeTargets(p: LoadedPage, indexes: number[]): Promise<NoteTarget[]> {
  const paragraphs = Array.from(p.doc.querySelectorAll("section p"));
  const targets: NoteTarget[] = [];
  for (const index of indexes) {
    const el = paragraphs[index] as HTMLElement;
    await p.scrollTo(boxOf(el).y - 200);
    targets.push(createTarget(boxOf(el), { document: p.doc }));
  }
  return targets;
}

describe("a page of 21,000 elements", () => {
  it("resolves a positional exact note in a few milliseconds (no page-wide text walk)", async () => {
    page = await loadPage(largeHtml());
    expect(page.doc.body.getElementsByTagName("*").length).toBeGreaterThan(20000);
    const targets = await makeTargets(page, Array.from({ length: 10 }, (_, k) => 100 + k * 200));
    for (const t of targets) {
      expect(t.selectors.find((s) => s.type === "CssSelector")).toMatchObject({ value: expect.stringContaining(":nth-of-type(") });
    }
    resolveTarget(targets[0]!, { document: page.doc }); // warm up
    const times = targets.map((t) => {
      const start = performance.now();
      const result = resolveTarget(t, { document: page!.doc });
      const elapsed = performance.now() - start;
      expect(result.status).toBe("exact");
      return elapsed;
    });
    expect(median(times)).toBeLessThan(5);
  });

  it("resolves a batch of 20 mixed notes in one pass, much faster than one by one", async () => {
    page = await loadPage(largeHtml());
    const indexes = [
      ...Array.from({ length: 10 }, (_, k) => 100 + k * 100), // before the insert: stay exact
      ...Array.from({ length: 10 }, (_, k) => 1800 + k * 100), // after it: shift, so text
    ];
    const targets = await makeTargets(page, indexes);
    // Insert a section in the middle: positional selectors after it now point one block off.
    const sections = page.doc.body.children;
    page.doc.body.insertBefore(page.doc.createElement("section"), sections[1500] ?? null);

    const startBatch = performance.now();
    const batch = resolveTargets(targets, { document: page.doc });
    const batchMs = performance.now() - startBatch;
    expect(batch.slice(0, 10).map((r) => r.status)).toEqual(Array(10).fill("exact"));
    expect(batch.slice(10).map((r) => r.status)).toEqual(Array(10).fill("text"));

    const startSingles = performance.now();
    targets.forEach((t) => resolveTarget(t, { document: page!.doc }));
    const singlesMs = performance.now() - startSingles;
    expect(batchMs).toBeLessThan(singlesMs / 3);
  });

  it("creates a target in well under a second", async () => {
    page = await loadPage(largeHtml());
    const [target] = await makeTargets(page, [1000]);
    expect(target).toBeDefined();
    const el = Array.from(page.doc.querySelectorAll("section p"))[1100] as HTMLElement;
    await page.scrollTo(boxOf(el).y - 200);
    const times = Array.from({ length: 5 }, () => {
      const start = performance.now();
      createTarget(boxOf(el), { document: page!.doc });
      return performance.now() - start;
    });
    expect(median(times)).toBeLessThan(300);
  });

  it("finds a stored one-character quote without reading a box per occurrence", async () => {
    page = await loadPage(largeHtml());
    const target: NoteTarget = {
      selectors: [
        { type: "CssSelector", value: "#gone" },
        { type: "TextQuoteSelector", exact: "e" },
      ],
      fingerprint: "t:000000",
      box: { x: 0, y: 40000, width: 100, height: 20 },
    };
    const start = performance.now();
    const result = resolveTarget(target, { document: page.doc });
    const elapsed = performance.now() - start;
    expect(result.status).toBe("text");
    expect(elapsed).toBeLessThan(1000);
  });

  it("makes no quote of fewer than 3 non-space characters", async () => {
    page = await loadPage(`<!doctype html><html><body><p id="two" style="width:200px">Go</p><p style="width:200px">More words here</p></body></html>`);
    const target = createTarget(boxOf(page.get("#two")), { document: page.doc });
    expect(target.selectors.some((s) => s.type === "TextQuoteSelector")).toBe(false);
    expect(target.selectors.some((s) => s.type === "CssSelector")).toBe(true);
  });
});
