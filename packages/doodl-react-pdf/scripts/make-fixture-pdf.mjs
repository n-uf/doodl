#!/usr/bin/env node
/**
 * Writes the two-page fixture PDF of the browser tests:
 * `src/__browser__/fixtures/two-page.pdf`.
 *
 * Two pages of 300 x 200 points (so one point is one CSS pixel at scale 1), each
 * with one line of Helvetica text. The file is built by hand, byte for byte, with
 * a correct cross-reference table, so it needs no PDF library and is reproducible:
 *
 *   node scripts/make-fixture-pdf.mjs
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PAGE_WIDTH = 300;
const PAGE_HEIGHT = 200;
const PAGE_TEXTS = ["Page one", "Page two"];

/** Object bodies by number (1-based); each is the text between `n 0 obj` and `endobj`. */
function buildObjects() {
  const objects = new Map();
  const pageIds = PAGE_TEXTS.map((_, i) => 4 + i * 2); // page object
  const contentIds = PAGE_TEXTS.map((_, i) => 5 + i * 2); // its content stream

  objects.set(1, "<< /Type /Catalog /Pages 2 0 R >>");
  objects.set(
    2,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`,
  );
  objects.set(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  PAGE_TEXTS.forEach((text, i) => {
    const stream = `BT /F1 18 Tf 24 ${PAGE_HEIGHT - 40} Td (${text}) Tj ET`;
    objects.set(
      pageIds[i],
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] ` +
        `/Resources << /Font << /F1 3 0 R >> >> /Contents ${contentIds[i]} 0 R >>`,
    );
    objects.set(
      contentIds[i],
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  });
  return objects;
}

function buildPdf() {
  const objects = buildObjects();
  let out = "%PDF-1.4\n";
  const offsets = new Map();
  for (const [id, body] of [...objects].sort((a, b) => a[0] - b[0])) {
    offsets.set(id, out.length);
    out += `${id} 0 obj\n${body}\nendobj\n`;
  }
  const count = objects.size + 1;
  const xrefAt = out.length;
  out += `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let id = 1; id < count; id++) {
    out += `${String(offsets.get(id)).padStart(10, "0")} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return out;
}

const target = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../src/__browser__/fixtures/two-page.pdf",
);
mkdirSync(dirname(target), { recursive: true });
// latin1: the file is ASCII, one byte per character, so offsets are byte offsets
writeFileSync(target, buildPdf(), "latin1");
console.log(`wrote ${target}`);
