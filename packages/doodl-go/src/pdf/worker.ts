/**
 * react-pdf and the pdf.js worker, both set up when a PDF is first opened and not when this module is imported. A worker
 * the host has set up itself is never replaced.
 */

export type ReactPdfModule = typeof import("react-pdf");

export type PdfWorkerStrategy =
  | { type: "url"; src: string }
  /** Makes a worker of its own, which ends with the last `cleanup` of those that share it */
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

interface OwnedPort {
  readonly worker: Worker;
  /** How many studios have it open */
  refs: number;
}
/** The workers made here, by the options they are set on: pdf.js has one port for the whole page. */
const ownedPorts = new WeakMap<WorkerOptionsLike, OwnedPort>();

export function normalizePdfWorkerOption(option?: PdfWorkerOption): PdfWorkerStrategy {
  if (!option || option === "cdn") return { type: "cdn" };
  if (option === "configured") return { type: "external" };
  return typeof option === "string" ? { type: "url", src: option } : option;
}

/** Whether a worker is set up. react-pdf's own bare `"pdf.worker.mjs"`, which no server has, does not count. */
export function isHostWorkerConfigured({ workerSrc, workerPort }: WorkerOptionsLike): boolean {
  return workerPort != null || (typeof workerSrc === "string" && /^(\.{0,2}\/|(https?|blob|data):)/i.test(workerSrc));
}

/** react-pdf writes its own `workerSrc` over the host's when it is first imported: what the host had set is put back. */
async function importReactPdf(): Promise<ReactPdfModule> {
  let host: WorkerOptionsLike | undefined;
  try {
    const { GlobalWorkerOptions } = await import("pdfjs-dist");
    const { workerSrc, workerPort } = GlobalWorkerOptions;
    // (in Node, and so in a host's jsdom tests, pdf.js sets this one itself)
    const isPdfJsOwn = !workerPort && workerSrc === "./pdf.worker.mjs" && !!globalThis.process?.versions?.node;
    if (!isPdfJsOwn && isHostWorkerConfigured({ workerSrc, workerPort })) host = { workerSrc, workerPort };
  } catch {
    // (react-pdf has a pdf.js of its own: one that cannot be imported here was not set up by the host either)
  }
  const reactPdf = await import("react-pdf");
  const { GlobalWorkerOptions } = reactPdf.pdfjs;
  if (host?.workerPort) GlobalWorkerOptions.workerPort = host.workerPort;
  if (host?.workerSrc) GlobalWorkerOptions.workerSrc = host.workerSrc;
  return reactPdf;
}

let reactPdfPromise: Promise<ReactPdfModule> | null = null;

/** react-pdf, loaded once. After a failure the next call tries again. */
export function loadReactPdf(): Promise<ReactPdfModule> {
  return (reactPdfPromise ??= importReactPdf().catch((error: unknown) => {
    reactPdfPromise = null;
    throw error;
  }));
}

/** One studio's hold on a worker that was made here. The last one to let go ends it. */
function holdPort(globalOptions: WorkerOptionsLike, owned: OwnedPort): PdfWorkerResult {
  let released = false;
  return {
    ready: true,
    cleanup: () => {
      if (released) return;
      released = true;
      if (--owned.refs > 0) return;
      if (ownedPorts.get(globalOptions) === owned) ownedPorts.delete(globalOptions);
      if (globalOptions.workerPort === owned.worker) globalOptions.workerPort = null;
      owned.worker.terminate();
    },
  };
}

/** Sets the worker up. Without `runtime.globalOptions` it loads react-pdf, and rejects where that cannot be loaded. */
export async function ensurePdfWorker(
  option?: PdfWorkerOption,
  runtime?: { globalOptions?: WorkerOptionsLike; version?: string },
): Promise<PdfWorkerResult> {
  const strategy = normalizePdfWorkerOption(option);
  let { globalOptions, version } = runtime ?? {};
  if (!globalOptions) {
    const { pdfjs } = await loadReactPdf();
    globalOptions = pdfjs.GlobalWorkerOptions as WorkerOptionsLike;
    version ??= pdfjs.version;
  }

  // (nothing is awaited between here and the port that is set, so two studios that open at once share one worker)
  const owned = ownedPorts.get(globalOptions);
  if (owned && globalOptions.workerPort === owned.worker) {
    owned.refs++;
    return holdPort(globalOptions, owned);
  }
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
        const made: OwnedPort = { worker, refs: 1 };
        ownedPorts.set(globalOptions, made);
        return holdPort(globalOptions, made);
      } catch (error) {
        // (a content security policy, say)
        return { ready: false, error: `The PDF worker did not start: ${error instanceof Error ? error.message : String(error)}` };
      }
    case "cdn": {
      version ??= (await loadReactPdf()).pdfjs.version;
      ownCdnSrc = `${(strategy.baseUrl ?? "https://unpkg.com/pdfjs-dist").replace(/\/$/, "")}@${version}/build/pdf.worker.min.mjs`;
      globalOptions.workerSrc = ownCdnSrc;
      return { ready: true };
    }
    case "external":
      return {
        ready: false,
        error: "PDF worker is not configured. Configure pdfjs.GlobalWorkerOptions or pass a worker URL/port to pdfMode({ worker }).",
      };
  }
}
