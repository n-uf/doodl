/** Where the pdf.js worker comes from, and what the modules of the PDF part may import. */
import { readdirSync, readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Every write to pdf.js' options, from the first import on */
const writes = vi.hoisted(() => [] as string[]);
vi.mock("react-pdf", () => ({
  Document: () => null,
  Page: () => null,
  pdfjs: {
    version: "6.5.438",
    GlobalWorkerOptions: new Proxy({ workerSrc: "pdf.worker.mjs" } as Record<string, unknown>, {
      set(target, name, value) {
        writes.push(String(name));
        target[String(name)] = value;
        return true;
      },
    }),
  },
}));

type Options = { workerSrc?: string; workerPort?: Worker | null };
const BARE = "pdf.worker.mjs";
const CDN = "https://unpkg.com/pdfjs-dist@6.0.1/build/pdf.worker.min.mjs";
const fakeWorker = () => ({ terminate: vi.fn() }) as unknown as Worker & { terminate: ReturnType<typeof vi.fn> };

let worker: typeof import("../worker");
beforeEach(async () => {
  // (the CDN URL it set last is the module's own state)
  vi.resetModules();
  worker = await import("../worker");
});
const ensure = (option: Parameters<typeof worker.ensurePdfWorker>[0], globalOptions: Options) =>
  worker.ensurePdfWorker(option, { globalOptions, version: "6.0.1" });

describe("importing src/pdf", () => {
  it("sets nothing, starts no worker and fetches nothing", async () => {
    const Worker = vi.fn();
    const fetch = vi.fn();
    vi.stubGlobal("Worker", Worker);
    vi.stubGlobal("fetch", fetch);
    vi.resetModules();
    await Promise.all([import("../worker"), import("../pdf-hydrate"), import("../pdf-icons"), import("../pdf-desk"), import("../pdf-controls"), import("../pdf-find-bar")]);
    expect(writes).toEqual([]);
    expect(Worker).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  const folder = new URL("../", import.meta.url);
  const files = readdirSync(folder).filter((name) => /\.tsx?$/.test(name));
  it("has all its modules checked here", () => {
    expect(files.sort()).toEqual(["pdf-controls.tsx", "pdf-desk.tsx", "pdf-find-bar.tsx", "pdf-hydrate.ts", "pdf-icons.tsx", "worker.ts"]);
  });
  it.each(files)("%s imports no stylesheet, no components entry, no blocks and no headless", (name) => {
    const source = readFileSync(new URL(name, folder), "utf8");
    const imported = [...source.matchAll(/(?:\bfrom|\bimport|\brequire)\s*\(?\s*["']([^"']+)["']/g)].map((match) => match[1]!);
    expect(imported.length).toBeGreaterThan(0);
    for (const from of imported) {
      expect(from).not.toMatch(/\.css$/);
      expect(from).not.toBe("@n-uf/doodl-react-pdf/components");
      expect(from).not.toMatch(/(^|\/)(blocks|headless)(\/|$)/);
    }
    expect(source).not.toMatch(/import\.meta\.url/);
    expect(source).not.toMatch(/position:\s*["']?fixed|outline:\s*["']?(none|0)|100d?vh|\balert\(/);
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
  it("takes the options and the version of pdf.js when it is called", () => {
    expect(worker.ensurePdfWorker()).toEqual({ ready: true });
    expect(writes).toEqual(["workerSrc"]);
  });

  it("sets a URL", () => {
    const options: Options = { workerSrc: BARE };
    expect(ensure("/w.mjs", options)).toEqual({ ready: true });
    expect(options.workerSrc).toBe("/w.mjs");
  });

  it("sets the CDN's worker of the running version", () => {
    const options: Options = { workerSrc: BARE };
    expect(ensure(undefined, options)).toEqual({ ready: true });
    expect(options.workerSrc).toBe(CDN);
    const own: Options = {};
    ensure({ type: "cdn", baseUrl: "https://cdn.example.com/pdfjs-dist/" }, own);
    expect(own.workerSrc).toBe("https://cdn.example.com/pdfjs-dist@6.0.1/build/pdf.worker.min.mjs");
  });

  it("makes a worker, and ends it", () => {
    const options: Options = { workerSrc: BARE };
    const port = fakeWorker();
    const result = ensure({ type: "port", create: () => port }, options);
    expect(options.workerPort).toBe(port);
    if (!result.ready) throw new Error(result.error);
    result.cleanup!();
    expect(options.workerPort).toBeNull();
    expect(port.terminate).toHaveBeenCalledTimes(1);
  });

  it("leaves another port alone when it ends its own", () => {
    const options: Options = {};
    const port = fakeWorker();
    const result = ensure({ type: "port", create: () => port }, options);
    const hosts = (options.workerPort = fakeWorker());
    if (result.ready) result.cleanup!();
    expect(options.workerPort).toBe(hosts);
    expect(port.terminate).toHaveBeenCalledTimes(1);
  });

  it("reports a worker that cannot be made", () => {
    const create = () => {
      throw new Error("blocked by CSP");
    };
    expect(ensure({ type: "port", create }, {})).toEqual({ ready: false, error: expect.stringContaining("blocked by CSP") });
  });

  it("never falls back to the CDN for an external worker", () => {
    const options: Options = { workerSrc: BARE };
    expect(ensure("configured", options)).toEqual({ ready: false, error: expect.stringContaining("PDF worker is not configured") });
    expect(options).toEqual({ workerSrc: BARE });
    expect(ensure("configured", { workerSrc: "/host.mjs" })).toEqual({ ready: true });
  });

  it("never replaces what the host has set up", () => {
    const create = vi.fn(fakeWorker);
    const port = fakeWorker();
    for (const option of ["/w.mjs", "cdn", "configured", { type: "port", create }] as const) {
      const bySrc: Options = { workerSrc: "/host.mjs" };
      const byPort: Options = { workerSrc: BARE, workerPort: port };
      expect(ensure(option, bySrc)).toEqual({ ready: true });
      expect(ensure(option, byPort)).toEqual({ ready: true });
      expect(bySrc).toEqual({ workerSrc: "/host.mjs" });
      expect(byPort).toEqual({ workerSrc: BARE, workerPort: port });
    }
    expect(create).not.toHaveBeenCalled();
    expect(port.terminate).not.toHaveBeenCalled();
  });

  it("lets a URL or a port replace its own CDN fallback", () => {
    const options: Options = { workerSrc: BARE };
    ensure("cdn", options);
    ensure("/w.mjs", options);
    expect(options.workerSrc).toBe("/w.mjs");
    const other: Options = { workerSrc: BARE };
    ensure("cdn", other);
    const port = fakeWorker();
    ensure({ type: "port", create: () => port }, other);
    expect(other.workerPort).toBe(port);
  });
});
