/**
 * Gets the page and the pdf.js worker ready to open a PDF. Where the browser has every built-in pdf.js needs this does
 * what it always did (the version-pinned CDN worker). Where one is missing (iOS before 18.2, say) the built-ins are
 * installed on the page, and the worker, which is a separate global the page cannot reach, is a small module worker that
 * installs them and then imports the same CDN worker.
 */

import { installPdfPolyfills, pdfPolyfillsNeeded } from "./pdf-polyfills";

/** The parts of `@n-uf/doodl-react-pdf/components` this uses. */
export interface PdfComponents {
  configureDefaultPdfWorker: () => string;
  pdfWorkerCdnUrl: () => string;
  pdfjs: { GlobalWorkerOptions: object };
}

// Read once, as this module loads and before anything is installed: after the install the page has every built-in, and
// the worker still needs them.
const needed = typeof window !== "undefined" && pdfPolyfillsNeeded();

/** Install the missing built-ins on the page. Run it before pdf.js is first used; running it again does nothing. */
export function installPdfRuntimePolyfills(): void {
  if (needed) installPdfPolyfills();
}

/** Point pdf.js at its worker. The worker with built-ins is made on first use: pdf.js reads the port when a document opens. */
export function configurePdfWorker(components: PdfComponents): void {
  if (!needed) {
    components.configureDefaultPdfWorker();
    return;
  }
  let worker: Worker | null = null;
  Object.defineProperty(components.pdfjs.GlobalWorkerOptions, "workerPort", {
    configurable: true,
    enumerable: true,
    get: () => {
      if (!worker) {
        // pdf.js talks to a port it is given at once, without waiting for the worker's "ready": messages that arrive while
        // the worker is still being imported would find no listener, so they are held here and replayed after the import
        const source =
          `(${installPdfPolyfills.toString()})();\n` +
          `const held = [];\nconst hold = (e) => held.push(e);\nself.addEventListener("message", hold);\n` +
          `await import(${JSON.stringify(components.pdfWorkerCdnUrl())});\n` +
          `self.removeEventListener("message", hold);\n` +
          `for (const e of held) self.dispatchEvent(new MessageEvent("message", { data: e.data, ports: [...e.ports] }));`;
        const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
        worker = new Worker(url, { type: "module", name: "pdf.js" });
      }
      return worker;
    },
    set: () => {},
  });
}
