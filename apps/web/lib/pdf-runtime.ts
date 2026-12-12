/**
 * Gets the page and the pdf.js worker ready to open a PDF. Where the browser has every built-in pdf.js needs this does
 * what it always did (the version-pinned CDN worker). Where one is missing (any Safari before 26.2, say) the built-ins are
 * installed on the page, and the worker, which is a separate global the page cannot reach, is a small module script
 * (a blob URL) that installs them and then imports the same CDN worker. The order matters: pdf.js 6.5.438 throws as its
 * file is evaluated where the global `Iterator` is missing, so the install runs before the page imports pdf.js (see
 * pdf-polyfills-install.ts) and before the worker script imports the worker.
 */

import { installPdfPolyfills, pdfPolyfillsNeeded } from "./pdf-polyfills";

/** The parts of `@n-uf/doodl-react-pdf/components` this uses. */
export interface PdfComponents {
  configureDefaultPdfWorker: () => string;
  pdfWorkerCdnUrl: () => string;
  pdfjs: { GlobalWorkerOptions: { workerSrc: string } };
}

// Read once, as this module loads and before anything is installed: after the install the page has every built-in, and
// the worker still needs them.
const needed = typeof window !== "undefined" && pdfPolyfillsNeeded();

/** The worker script already made, by the CDN URL it imports (one blob for the page's life). */
let workerBlobUrl: { cdn: string; url: string } | null = null;

/** Install the missing built-ins on the page. Run it before pdf.js is first used; running it again does nothing. */
export function installPdfRuntimePolyfills(): void {
  if (needed) installPdfPolyfills();
}

/**
 * Point pdf.js at its worker. Where built-ins are missing that is a blob URL: pdf.js takes it for same-origin, so it
 * starts one module Worker per document, waits for it to answer before talking to it, ends it with the document, and
 * falls back to its own error handling when the import fails, exactly as with the CDN URL.
 */
export function configurePdfWorker(components: PdfComponents): void {
  if (!needed) {
    components.configureDefaultPdfWorker();
    return;
  }
  const cdn = components.pdfWorkerCdnUrl();
  if (workerBlobUrl?.cdn !== cdn) {
    // (the export is for pdf.js's fallback, which runs the worker on the main thread and imports `workerSrc` for it)
    const source =
      `(${installPdfPolyfills.toString()})();\n` +
      `export const { WorkerMessageHandler } = await import(${JSON.stringify(cdn)});`;
    workerBlobUrl = { cdn, url: URL.createObjectURL(new Blob([source], { type: "text/javascript" })) };
  }
  components.pdfjs.GlobalWorkerOptions.workerSrc = workerBlobUrl.url;
}
