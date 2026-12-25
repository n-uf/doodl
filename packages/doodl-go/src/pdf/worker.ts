/**
 * The pdf.js worker, set up when a PDF is first opened and not when this module is imported. A worker the host has
 * set up itself is never replaced.
 */

import { pdfjs } from "react-pdf";

export type PdfWorkerStrategy =
  | { type: "url"; src: string }
  /** Makes a worker of its own, which ends with the `cleanup` of the result */
  | { type: "port"; create: () => Worker }
  /** The worker of the running pdf.js version, from `baseUrl` (default unpkg.com) */
  | { type: "cdn"; baseUrl?: string }
  /** The host sets `pdfjs.GlobalWorkerOptions`; nothing is ever loaded from a CDN */
  | { type: "external" };

/** `"cdn"` (the default), `"configured"` (the host has set it up), a worker URL, or a strategy */
export type PdfWorkerOption = string | "cdn" | "configured" | PdfWorkerStrategy;

export type PdfWorkerResult =
  | { ready: true; cleanup?: () => void }
  | { ready: false; error: string };

interface WorkerOptionsLike {
  workerSrc?: string;
  workerPort?: Worker | null;
}

/** The URL our own CDN fallback set last: an explicit option may replace that one, and nothing else. */
let ownCdnSrc: string | undefined;

export function normalizePdfWorkerOption(option?: PdfWorkerOption): PdfWorkerStrategy {
  if (!option || option === "cdn") return { type: "cdn" };
  if (option === "configured") return { type: "external" };
  return typeof option === "string" ? { type: "url", src: option } : option;
}

/** Whether a worker is set up. react-pdf's own bare `"pdf.worker.mjs"`, which no server has, does not count. */
export function isHostWorkerConfigured({ workerSrc, workerPort }: WorkerOptionsLike): boolean {
  return workerPort != null || (typeof workerSrc === "string" && /^(\.{0,2}\/|(https?|blob|data):)/i.test(workerSrc));
}

export function ensurePdfWorker(
  option?: PdfWorkerOption,
  runtime?: { globalOptions?: WorkerOptionsLike; version?: string },
): PdfWorkerResult {
  const strategy = normalizePdfWorkerOption(option);
  const globalOptions: WorkerOptionsLike = runtime?.globalOptions ?? pdfjs.GlobalWorkerOptions;
  const isOwnCdn = globalOptions.workerPort == null && !!ownCdnSrc && globalOptions.workerSrc === ownCdnSrc;
  if (!isOwnCdn && isHostWorkerConfigured(globalOptions)) return { ready: true };

  switch (strategy.type) {
    case "url":
      globalOptions.workerSrc = strategy.src;
      return { ready: true };
    case "port":
      try {
        const worker = strategy.create();
        globalOptions.workerPort = worker;
        return {
          ready: true,
          cleanup: () => {
            if (globalOptions.workerPort === worker) globalOptions.workerPort = null;
            worker.terminate();
          },
        };
      } catch (error) {
        // (a content security policy, say)
        return { ready: false, error: `The PDF worker did not start: ${error instanceof Error ? error.message : String(error)}` };
      }
    case "cdn":
      ownCdnSrc = `${(strategy.baseUrl ?? "https://unpkg.com/pdfjs-dist").replace(/\/$/, "")}@${runtime?.version ?? pdfjs.version}/build/pdf.worker.min.mjs`;
      globalOptions.workerSrc = ownCdnSrc;
      return { ready: true };
    case "external":
      return {
        ready: false,
        error: "PDF worker is not configured. Configure pdfjs.GlobalWorkerOptions or pass a worker URL/port to pdfMode({ worker }).",
      };
  }
}
