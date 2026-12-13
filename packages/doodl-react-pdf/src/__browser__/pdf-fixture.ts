/**
 * Shared set-up of the browser tests: a small PDF built byte-exact (no binary
 * fixture in the repo) and a polling helper.
 */

/** Text of page `n` of the fixture PDF: page 1 is "Hello text layer" */
export function pageText(n: number): string {
  return n === 1 ? "Hello text layer" : `Page number ${n}`;
}

/**
 * A PDF of `pages` pages (default 1), each 300x200 pt with one line of text
 * (`pageText(n)`) in 24 pt Helvetica at (30, 100). Or every page with this
 * `content` (its font is /F1), turned by `rotate` degrees. With `toUnicode` (the body of a
 * CMap, e.g. `1 beginbfrange <61> <7a> <05d0> endbfrange`) the font's codes are read as
 * that text: a text layer in another script, drawn with Helvetica's glyphs.
 */
export function makePdf(
  pages = 1,
  page: { content?: string; rotate?: number; toUnicode?: string } = {}
): Uint8Array {
  // 1 catalog, 2 page tree, 3 font, then a page and its content per page, then the CMap
  const pageObject = (i: number): number => 4 + 2 * i;
  const kids = Array.from({ length: pages }, (_, i) => `${pageObject(i)} 0 R`);
  const cmap = page.toUnicode && `/CIDInit /ProcSet findresource begin 12 dict begin begincmap ${page.toUnicode} endcmap end end`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages} >>`,
    `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica${cmap ? ` /ToUnicode ${pageObject(pages)} 0 R` : ""} >>`,
  ];
  for (let i = 0; i < pages; i++) {
    const content = page.content ?? `BT /F1 24 Tf 30 100 Td (${pageText(i + 1)}) Tj ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Rotate ${page.rotate ?? 0} /Contents ${pageObject(i) + 1} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`
    );
  }
  if (cmap) objects.push(`<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream`);
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

/**
 * A tagged PDF (a catalog with `/MarkInfo /Marked true`) of one 300x200 pt page
 * with two lines in 24 pt Helvetica: "Tagged big" inside a marked-content
 * sequence, and "Plain big" outside any. pdf.js puts the first line's text
 * layer span inside a `.markedContent` element, the second one's directly in
 * the text layer.
 */
export function makeTaggedPdf(): Uint8Array {
  const content =
    "/P <</MCID 0>> BDC BT /F1 24 Tf 30 100 Td (Tagged big) Tj ET EMC " +
    "BT /F1 24 Tf 30 60 Td (Plain big) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R /MarkInfo << /Marked true >> >>",
    "<< /Type /Pages /Kids [4 0 R] /Count 1 >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 5 0 R /Resources << /Font << /F1 3 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}

/** Poll until `read` returns something truthy (15 s), then return it */
export async function until<T>(
  read: () => T | null | undefined | false
): Promise<T> {
  const deadline = Date.now() + 15000;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > deadline) throw new Error("timed out waiting");
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
}
