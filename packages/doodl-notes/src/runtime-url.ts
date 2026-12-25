/**
 * Which script `doodl-notes.loader.js` may load, and how. The one place that decides it, and it refuses what it is not sure
 * of: the address may be put together by a template, and what it names runs with all the rights of the page.
 */

/** What the loader's own script tag says, and where it is. */
export interface RuntimeRequest {
  /** The address of the loader's own script; empty when it has none (it is inline, or a module). */
  selfSrc: string;
  /** The page's base address and its origin. */
  baseURI: string;
  origin: string;
  /** The tag's `data-*` attributes. */
  data: DOMStringMap;
  /** The integrity hash of the `doodl-notes.js` this loader was built with; empty for none. */
  baked: string;
}

export interface RuntimeScript {
  src: string;
  integrity?: string;
  crossOrigin?: string;
}

const FILE = "doodl-notes.js";

/**
 * The address of `doodl-notes.js`: `data-runtime`, or the file of that name next to the loader. Throws unless it is http(s),
 * and of the loader's own origin (the page's, for a loader without an address) or allowed with `data-allow-cross-origin`.
 */
export function resolveRuntimeUrl({ selfSrc, baseURI, origin, data }: RuntimeRequest): string {
  const named = data.runtime?.trim();
  if (named === "") throw new Error("doodl-notes: data-runtime is empty.");
  // (`new URL` throws on an address that is none.)
  const url = new URL(named ?? FILE, selfSrc || baseURI);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`doodl-notes: the notes can't be loaded from a "${url.protocol}" address.`);
  const allowed = data.allowCrossOrigin === "" || data.allowCrossOrigin === "true";
  if (!allowed && url.origin !== (selfSrc ? new URL(selfSrc).origin : origin)) {
    throw new Error(`doodl-notes: ${url.origin} is another origin than the loader's. Set data-allow-cross-origin on its tag if you trust it.`);
  }
  return url.href;
}

/** The script to put on the page: its address, and how the browser is to check it. Throws like `resolveRuntimeUrl`. */
export function runtimeScript(request: RuntimeRequest): RuntimeScript {
  const { data, baked } = request;
  const src = resolveRuntimeUrl(request);
  // (The hash is of the file that was built with the loader: it is for the one beside it, and no other.)
  let sibling: string | undefined;
  try {
    sibling = new URL(FILE, request.selfSrc || request.baseURI).href;
  } catch {
    // (When there is no sibling URL — e.g. an opaque base — an explicit `data-runtime` gets no baked hash.)
  }
  const integrity = data.integrity || (src === sibling ? baked : "");
  // (A script of another origin than the page's can be checked only if it is asked for with CORS.)
  const crossOrigin = data.crossorigin ?? (integrity && new URL(src).origin !== request.origin ? "anonymous" : undefined);
  return { src, ...(integrity ? { integrity } : {}), ...(crossOrigin !== undefined ? { crossOrigin } : {}) };
}
