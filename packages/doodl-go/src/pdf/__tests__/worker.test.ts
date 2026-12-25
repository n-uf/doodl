/** Where the pdf.js worker comes from, and what the modules of the PDF part may import. */
import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Options = { workerSrc?: string; workerPort?: Worker | null };
const BARE = "pdf.worker.mjs";
const CDN = "https://unpkg.com/pdfjs-dist@6.0.1/build/pdf.worker.min.mjs";
const fakeWorker = () => ({ terminate: vi.fn() }) as unknown as Worker & { terminate: ReturnType<typeof vi.fn> };

/** What was imported of the two peers, and every write to pdf.js' options but that of react-pdf's own import */
let loads: string[];
let writes: string[];
/** pdf.js' options: one object, whichever of the two it is reached by */
let hostOptions: Options;
/** Imports of react-pdf that are to fail */
let failures: number;
let worker: typeof import("../worker");
beforeEach(async () => {
  loads = [];
  writes = [];
  failures = 0;
  const raw: Options = (hostOptions = {});
  const GlobalWorkerOptions = new Proxy(raw as Record<string, unknown>, {
    set(target, name, value) {
      writes.push(String(name));
      target[String(name)] = value;
      return true;
    },
  });
  // (what the module keeps, the CDN URL it set last say, is new for each test, and so are the peers)
  vi.resetModules();
  vi.doMock("pdfjs-dist", () => {
    loads.push("pdfjs-dist");
    return { GlobalWorkerOptions };
  });
  vi.doMock("react-pdf", () => {
    loads.push("react-pdf");
    if (failures-- > 0) throw new Error("chunk failed");
    // (as react-pdf/dist/index.js does)
    raw.workerSrc = BARE;
    return { Document: () => null, Page: () => null, pdfjs: { version: "6.5.438", GlobalWorkerOptions } };
  });
  worker = await import("../worker");
});
const ensure = (option: Parameters<typeof worker.ensurePdfWorker>[0], globalOptions: Options) =>
  worker.ensurePdfWorker(option, { globalOptions, version: "6.0.1" });

describe("importing src/pdf", () => {
  it("sets nothing, starts no worker, fetches nothing and loads neither react-pdf nor pdf.js", async () => {
    const Worker = vi.fn();
    const fetch = vi.fn();
    vi.stubGlobal("Worker", Worker);
    vi.stubGlobal("fetch", fetch);
    vi.resetModules();
    await Promise.all([
      import("../index"),
      import("../pdf-controls"),
      import("../pdf-desk"),
      import("../pdf-find-bar"),
      import("../pdf-hydrate"),
      import("../pdf-icons"),
      import("../pdf-mode"),
      import("../worker"),
    ]);
    expect(loads).toEqual([]);
    expect(writes).toEqual([]);
    expect(Worker).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  const folder = new URL("../", import.meta.url);
  const files = readdirSync(folder).filter((name) => /\.tsx?$/.test(name));
  const read = (name: string) => readFileSync(new URL(name, folder), "utf8");
  const importsOf = (source: string) => [...source.matchAll(/(?:\bfrom|\bimport|\brequire)\s*\(?\s*["']([^"']+)["']/g)].map((match) => match[1]!);
  /** Imports and exports of the two peers that are there at run time, before anybody asks: all but `import type` and `import()` */
  const staticPeers = (source: string) =>
    [...source.matchAll(/^\s*(?:import|export)\b(?!\s+type\b)(?!\s*\()[^;"']*["'](?:react-pdf|pdfjs-dist)(?:\/[^"']*)?["']/gm)].map(([found]) => found.trim());

  it("has all its modules checked here", () => {
    expect(files.sort()).toEqual(["index.ts", "pdf-controls.tsx", "pdf-desk.tsx", "pdf-find-bar.tsx", "pdf-hydrate.ts", "pdf-icons.tsx", "pdf-mode.tsx", "worker.ts"]);
  });
  it.each(files)("%s imports no stylesheet, no components entry, no blocks, and react-pdf only when asked", (name) => {
    const source = read(name);
    const imported = importsOf(source);
    expect(imported.length).toBeGreaterThan(0);
    for (const from of imported) {
      expect(from).not.toMatch(/\.css$/);
      expect(from).not.toBe("@n-uf/doodl-react-pdf/components");
      expect(from).not.toMatch(/(^|\/)blocks(\/|$)/);
    }
    expect(staticPeers(source)).toEqual([]);
    expect(source).not.toMatch(/import\.meta\.url/);
    expect(source).not.toMatch(/position:\s*["']?fixed|outline:\s*["']?(none|0)|100d?vh|\balert\(/);
  });
  // (the entry has `pdfMode`, which is made for a studio; the pieces are for a layout without one)
  it.each(files.filter((name) => !["index.ts", "pdf-mode.tsx"].includes(name)))("%s stands alone, without headless", (name) => {
    for (const from of importsOf(read(name))) expect(from).not.toMatch(/(^|\/)headless(\/|$)/);
  });
  it("the check sees each way to import a peer", () => {
    for (const line of ['import { pdfjs } from "react-pdf";', 'import {\n  Document,\n  type Page\n} from "react-pdf";', 'import * as pdfjs from "pdfjs-dist";', 'import "pdfjs-dist/build/pdf.mjs";', 'export { Page } from "react-pdf";'])
      expect(staticPeers(line), line).toHaveLength(1);
    for (const line of ['import type { Page } from "react-pdf";', 'const mod = await import("react-pdf");', 'export type Mod = typeof import("react-pdf");', 'import type { A } from "./a";\nconst b = import("pdfjs-dist");'])
      expect(staticPeers(line), line).toEqual([]);
  });
});

describe("loadReactPdf", () => {
  const HOST = "https://host.example/pdf.worker.mjs";

  it("loads react-pdf once, for all that ask", async () => {
    const [one, other] = await Promise.all([worker.loadReactPdf(), worker.loadReactPdf()]);
    expect(other).toBe(one);
    expect(await worker.loadReactPdf()).toBe(one);
    expect(loads).toEqual(["pdfjs-dist", "react-pdf"]);
  });

  it("puts back the URL of the host, which react-pdf writes over, and no option replaces it", async () => {
    hostOptions.workerSrc = HOST;
    await worker.loadReactPdf();
    expect(hostOptions.workerSrc).toBe(HOST);
    expect(await worker.ensurePdfWorker("/w.mjs")).toEqual({ ready: true });
    expect(await worker.ensurePdfWorker("configured")).toEqual({ ready: true });
    expect(hostOptions.workerSrc).toBe(HOST);
  });

  it("keeps the port of the host", async () => {
    const port = (hostOptions.workerPort = fakeWorker());
    expect(await worker.ensurePdfWorker("cdn")).toEqual({ ready: true });
    expect(hostOptions.workerPort).toBe(port);
  });

  it("puts back nothing where the host has set nothing up", async () => {
    await worker.loadReactPdf();
    expect(writes).toEqual([]);
    expect(hostOptions).toEqual({ workerSrc: BARE });
  });

  it("does not take what pdf.js sets by itself in Node for the host's, and takes it for that in a browser", async () => {
    hostOptions.workerSrc = "./pdf.worker.mjs";
    await worker.ensurePdfWorker("/w.mjs");
    expect(hostOptions.workerSrc).toBe("/w.mjs");

    vi.resetModules();
    worker = await import("../worker");
    hostOptions.workerSrc = "./pdf.worker.mjs";
    // (as a bundler's stand-in for it: the test runner needs the rest)
    vi.stubGlobal("process", Object.create(process, { versions: { value: {} } }));
    try {
      await worker.ensurePdfWorker("/w.mjs");
    } finally {
      vi.unstubAllGlobals();
    }
    expect(hostOptions.workerSrc).toBe("./pdf.worker.mjs");
  });

  it("does without a pdf.js that the host cannot import", async () => {
    vi.doMock("pdfjs-dist", () => {
      throw new Error("not found");
    });
    expect((await worker.loadReactPdf()).pdfjs.version).toBe("6.5.438");
  });

  it("tries again after a failure", async () => {
    failures = 1;
    await expect(worker.loadReactPdf()).rejects.toThrow();
    expect((await worker.loadReactPdf()).pdfjs.version).toBe("6.5.438");
  });
});

describe("normalizePdfWorkerOption", () => {
  it("reads every way to say it", () => {
    const { normalizePdfWorkerOption: normalize } = worker;
    expect(normalize()).toEqual({ type: "cdn" });
    expect(normalize("")).toEqual({ type: "cdn" });
    expect(normalize("cdn")).toEqual({ type: "cdn" });
    expect(normalize("configured")).toEqual({ type: "external" });
    expect(normalize("/w.mjs")).toEqual({ type: "url", src: "/w.mjs" });
    const strategy = { type: "port", create: fakeWorker } as const;
    expect(normalize(strategy)).toBe(strategy);
  });
});

describe("isHostWorkerConfigured", () => {
  it.each([
    [BARE, false],
    ["", false],
    [undefined, false],
    ["/pdf.worker.mjs", true],
    ["./w.mjs", true],
    ["../w.mjs", true],
    ["http://localhost/w.mjs", true],
    ["https://example.com/w.mjs", true],
    ["blob:https://example.com/1", true],
    ["data:text/javascript,1", true],
  ])("%j is %s", (workerSrc, expected) => {
    expect(worker.isHostWorkerConfigured({ workerSrc })).toBe(expected);
  });
  it("counts a port", () => {
    expect(worker.isHostWorkerConfigured({ workerSrc: BARE, workerPort: fakeWorker() })).toBe(true);
    expect(worker.isHostWorkerConfigured({ workerSrc: BARE, workerPort: null })).toBe(false);
  });
});

describe("ensurePdfWorker", () => {
  const open = async (...given: Parameters<typeof ensure>): Promise<() => void> => {
    const result = await ensure(...given);
    if (!result.ready) throw new Error(result.error);
    return result.cleanup!;
  };

  it("loads react-pdf for the options and the version of pdf.js, and not where it is given them", async () => {
    await ensure("cdn", {});
    expect(loads).toEqual([]);
    expect(await worker.ensurePdfWorker()).toEqual({ ready: true });
    expect(writes).toEqual(["workerSrc"]);
    expect(hostOptions.workerSrc).toBe("https://unpkg.com/pdfjs-dist@6.5.438/build/pdf.worker.min.mjs");
  });

  it("sets a URL", async () => {
    const options: Options = { workerSrc: BARE };
    expect(await ensure("/w.mjs", options)).toEqual({ ready: true });
    expect(options.workerSrc).toBe("/w.mjs");
  });

  it("sets the CDN's worker of the running version", async () => {
    const options: Options = { workerSrc: BARE };
    expect(await ensure(undefined, options)).toEqual({ ready: true });
    expect(options.workerSrc).toBe(CDN);
    const own: Options = {};
    await ensure({ type: "cdn", baseUrl: "https://cdn.example.com/pdfjs-dist/" }, own);
    expect(own.workerSrc).toBe("https://cdn.example.com/pdfjs-dist@6.0.1/build/pdf.worker.min.mjs");
  });

  it("makes a worker, and ends it once", async () => {
    const options: Options = { workerSrc: BARE };
    const port = fakeWorker();
    const cleanup = await open({ type: "port", create: () => port }, options);
    expect(options.workerPort).toBe(port);
    cleanup();
    cleanup();
    expect(options.workerPort).toBeNull();
    expect(port.terminate).toHaveBeenCalledTimes(1);
  });

  it("shares its worker between two studios, until the last of them is gone", async () => {
    const options: Options = { workerSrc: BARE };
    const create = vi.fn(fakeWorker);
    const [first, second] = await Promise.all([open({ type: "port", create }, options), open({ type: "port", create }, options)]);
    expect(create).toHaveBeenCalledTimes(1);
    const port = create.mock.results[0]!.value as ReturnType<typeof fakeWorker>;
    first();
    // (twice, as in strict mode: it is one studio still)
    first();
    expect(options.workerPort).toBe(port);
    expect(port.terminate).not.toHaveBeenCalled();
    second();
    expect(options.workerPort).toBeNull();
    expect(port.terminate).toHaveBeenCalledTimes(1);
    const third = await open({ type: "port", create }, options);
    expect(create).toHaveBeenCalledTimes(2);
    expect(options.workerPort).toBe(create.mock.results[1]!.value);
    second();
    expect(options.workerPort).toBe(create.mock.results[1]!.value);
    third();
    expect(options.workerPort).toBeNull();
  });

  it.each(["cdn", "configured", "/w.mjs"])("keeps its worker for a studio that opens with %j beside it", async (option) => {
    const options: Options = { workerSrc: BARE };
    const port = fakeWorker();
    const first = await open({ type: "port", create: () => port }, options);
    const second = await open(option, options);
    expect(options).toEqual({ workerSrc: BARE, workerPort: port });
    first();
    expect(options.workerPort).toBe(port);
    expect(port.terminate).not.toHaveBeenCalled();
    second();
    expect(options.workerPort).toBeNull();
    expect(port.terminate).toHaveBeenCalledTimes(1);
  });

  it("leaves another port alone when it ends its own", async () => {
    const options: Options = {};
    const port = fakeWorker();
    const cleanup = await open({ type: "port", create: () => port }, options);
    const hosts = (options.workerPort = fakeWorker());
    // (a studio that opens now has the host's, and no part in ours)
    expect(await ensure("cdn", options)).toEqual({ ready: true });
    cleanup();
    expect(options.workerPort).toBe(hosts);
    expect(port.terminate).toHaveBeenCalledTimes(1);
  });

  it("reports a worker that cannot be made", async () => {
    const create = () => {
      throw new Error("blocked by CSP");
    };
    expect(await ensure({ type: "port", create }, {})).toEqual({ ready: false, error: expect.stringContaining("blocked by CSP") });
  });

  it("never falls back to the CDN for an external worker", async () => {
    const options: Options = { workerSrc: BARE };
    expect(await ensure("configured", options)).toEqual({ ready: false, error: expect.stringContaining("PDF worker is not configured") });
    expect(options).toEqual({ workerSrc: BARE });
    expect(await ensure("configured", { workerSrc: "/host.mjs" })).toEqual({ ready: true });
  });

  it("never replaces what the host has set up", async () => {
    const create = vi.fn(fakeWorker);
    const port = fakeWorker();
    for (const option of ["/w.mjs", "cdn", "configured", { type: "port", create }] as const) {
      const bySrc: Options = { workerSrc: "/host.mjs" };
      const byPort: Options = { workerSrc: BARE, workerPort: port };
      expect(await ensure(option, bySrc)).toEqual({ ready: true });
      expect(await ensure(option, byPort)).toEqual({ ready: true });
      expect(bySrc).toEqual({ workerSrc: "/host.mjs" });
      expect(byPort).toEqual({ workerSrc: BARE, workerPort: port });
    }
    expect(create).not.toHaveBeenCalled();
    expect(port.terminate).not.toHaveBeenCalled();
  });

  it("lets a URL or a port replace its own CDN fallback", async () => {
    const options: Options = { workerSrc: BARE };
    await ensure("cdn", options);
    await ensure("/w.mjs", options);
    expect(options.workerSrc).toBe("/w.mjs");
    const other: Options = { workerSrc: BARE };
    await ensure("cdn", other);
    const port = fakeWorker();
    await ensure({ type: "port", create: () => port }, other);
    expect(other.workerPort).toBe(port);
  });
});
