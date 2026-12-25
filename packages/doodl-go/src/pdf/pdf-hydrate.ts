/**
 * The text under the marks of pages that are not on screen, read from the PDF itself: there is no text layer to ask.
 * What pdf.js gives is described by its shape, so versions 5 and 6 both fit.
 */

import type { Bounds } from "@n-uf/doodl";

/** An item of `getTextContent()`. Marked content, which is among them, has no `str`. */
export interface PdfTextItemLike {
  readonly type?: string;
  readonly str?: string;
  /** `[a, b, c, d, e, f]`: the direction and size of the text, and where its baseline begins */
  readonly transform?: readonly number[];
  readonly width?: number;
  readonly height?: number;
}

export interface PdfViewportLike {
  readonly height: number;
  convertToViewportPoint?(x: number, y: number): readonly number[];
}

export interface PdfPageLike {
  getViewport(options: { scale: number }): PdfViewportLike;
  getTextContent(): Promise<{ readonly items: readonly PdfTextItemLike[] }>;
}

export interface PdfDocumentLike {
  readonly numPages: number;
  getPage(pageNumber: number): Promise<PdfPageLike>;
}

export interface HydratePageRequest {
  readonly pageNumber: number;
  /** The marks to read the text of, with their bounds in page units */
  readonly shapes: readonly { readonly id: string; readonly bounds: Bounds }[];
}

export interface HydratePageResult {
  readonly pageNumber: number;
  /** The text by shape id; `""` where there is none */
  readonly textByShapeId: Readonly<Record<string, string>>;
}

export interface HydratePdfPagesOptions {
  readonly pdf: Pick<PdfDocumentLike, "getPage">;
  readonly pages: readonly HydratePageRequest[];
  /** Pages read at a time: 1 or 2 (default 2, and never more) */
  readonly concurrency?: number;
  readonly signal?: AbortSignal;
  readonly onPageHydrated: (result: HydratePageResult) => void;
}

interface Word {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly height: number;
}

/**
 * The words of an item by their centres. An item is often a whole line, so a word's place in it is a share of its
 * width: near enough to tell which words a mark covers.
 */
function wordsOf(item: PdfTextItemLike, viewport: PdfViewportLike): Word[] {
  const { str, transform, width = 0 } = item;
  if (!str?.trim() || !transform) return [];
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = transform;
  const along = Math.hypot(a, b) || 1;
  const up = Math.hypot(c, d) || 1;
  const height = item.height || up;
  const toView = (x: number, y: number) => viewport.convertToViewportPoint?.(x, y) ?? [x, viewport.height - y];
  return [...str.matchAll(/\S+/g)].map((match) => {
    const distance = ((match.index + match[0].length / 2) / str.length) * width;
    const [x = 0, y = 0] = toView(
      e + (a / along) * distance + ((c / up) * height) / 2,
      f + (b / along) * distance + ((d / up) * height) / 2,
    );
    return { text: match[0], x, y, height };
  });
}

/**
 * The words whose middle is inside the bounds, in reading order (lines from the top, each from the left), with one
 * space between them. Bounds are in the units of the viewport.
 */
export function extractTextFromPdfContent(items: readonly PdfTextItemLike[], viewport: PdfViewportLike, shapeBounds: Bounds): string {
  const { x, y, width, height } = shapeBounds;
  const words = items
    .flatMap((item) => wordsOf(item, viewport))
    .filter((word) => word.x >= x && word.x <= x + width && word.y >= y && word.y <= y + height)
    .sort((one, other) => one.y - other.y);
  // Bands first, then left to right in each: a comparison of both at once would not be an order.
  const lines: { y: number; words: Word[] }[] = [];
  for (const word of words) {
    const lineBand = lines.at(-1);
    if (lineBand && word.y - lineBand.y <= word.height / 2) lineBand.words.push(word);
    else lines.push({ y: word.y, words: [word] });
  }
  return lines.flatMap((line) => line.words.sort((one, other) => one.x - other.x).map(({ text }) => text)).join(" ");
}

/**
 * Reads the pages one after another, two at a time at most, and reports each as it is done. A page that fails is
 * left out. After an abort nothing more is read or reported. The promise never rejects.
 */
export async function hydrateUnmountedPdfPages({ pdf, pages, concurrency = 2, signal, onPageHydrated }: HydratePdfPagesOptions): Promise<void> {
  let next = 0;
  const readPages = async (): Promise<void> => {
    while (!signal?.aborted) {
      const request = pages[next++];
      if (!request) return;
      const { pageNumber, shapes } = request;
      try {
        const page = await pdf.getPage(pageNumber);
        if (signal?.aborted) return;
        const { items } = await page.getTextContent();
        if (signal?.aborted) return;
        const viewport = page.getViewport({ scale: 1 });
        onPageHydrated({
          pageNumber,
          textByShapeId: Object.fromEntries(shapes.map(({ id, bounds }) => [id, extractTextFromPdfContent(items, viewport, bounds)])),
        });
      } catch {
        // The marks of this page stay without a text; the others are still read.
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency >= 2 ? 2 : 1 }, readPages));
}
