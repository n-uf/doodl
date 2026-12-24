// @vitest-environment jsdom
/** Many views of one document. Property 6 of the council's list: they come and go, the document stays, and a running animation goes on. */
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActiveEffect, DocumentPlugin, PageId, PageView } from "../contracts";
import { createDocument } from "../kernel/document";
import { createCanvas, drag, installBrowser, pendingFrames, plate, plateTool, runFrame, schema, send, takePainted, type TestShape } from "../view/__tests__/harness";
import { mountView } from "../view/mount-view";
import { selectTool } from "../view/select-tool";

let now = 0;
beforeEach(() => {
  installBrowser();
  now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** Pings as `effectsPlugin` keeps them. `painted` gets the progress of each frame, by its canvas. */
function createEffects() {
  let active: ActiveEffect[] = [];
  const painted = new Map<unknown, number[]>();
  const plugin: DocumentPlugin = {
    name: "effects",
    attach: (doc) => ({
      effects: {
        pingBounds: () => undefined,
        ping(shapeIds, pageId, { duration = 1000 } = {}) {
          const shapeId = [shapeIds].flat()[0]!;
          active = [...active.filter((effect) => effect.shapeId !== shapeId), { kind: "shape", shapeId, pageId, type: "ping", startTime: performance.now(), duration, color: [0, 0, 0] }];
          // (it wakes the views by an entry that is gone at once)
          doc.ephemeral.set({ actorId: "effects", pageId, kind: "custom" });
          doc.ephemeral.clear("effects", pageId);
        },
        clear: () => void (active = []),
        getActive: (pageId) => active.filter((effect) => effect.pageId === pageId),
        paint(ctx, pageId, time) {
          active = active.filter(({ startTime, duration }) => time < startTime + duration);
          const own = active.filter((effect) => effect.pageId === pageId);
          for (const { startTime, duration } of own) painted.set(ctx.canvas, [...(painted.get(ctx.canvas) ?? []), (time - startTime) / duration]);
          return own.length > 0;
        },
      },
    }),
  };
  return { plugin, painted, getActive: () => active };
}

const createRig = () => {
  const effects = createEffects();
  const doc = createDocument<TestShape>({
    schema,
    tools: [selectTool(), plateTool],
    plugins: [effects.plugin],
    pages: [
      { id: "p", shapes: [plate("a", 100, 100, 50, 50)] },
      { id: "q", shapes: [plate("b", 100, 100, 50, 50)] },
    ],
  });
  return { doc, ...effects };
};

describe("views of one page", () => {
  it("show a drag in step, each at its own scale", () => {
    const { doc } = createRig();
    const one = mountView(doc, createCanvas(), { pageId: "p" });
    const two = mountView(doc, createCanvas(), { pageId: "p", scale: 2 });
    const other = mountView(doc, createCanvas(), { pageId: "q" });
    runFrame();
    [one, two, other].forEach(({ canvas }) => takePainted(canvas));
    send(two.canvas, "pointerdown", 250, 250);
    send(two.canvas, "pointermove", 350, 250);
    runFrame();
    expect(takePainted(one.canvas)).toEqual(["a"]);
    expect(takePainted(two.canvas)).toEqual(["a"]);
    expect(takePainted(other.canvas)).toEqual([]);
    send(two.canvas, "pointerup", 350, 250);
    expect((doc.getShape("a") as { box: { cx: number } }).box.cx).toBe(175);
    expect(doc.getSnapshot().activePageId).toBe("p");
  });

  it("have one gesture among them, and one that goes takes only its own along", () => {
    const { doc } = createRig();
    const one = mountView(doc, createCanvas(), { pageId: "p" });
    const two = mountView(doc, createCanvas(), { pageId: "p" });
    send(one.canvas, "pointerdown", 125, 125);
    send(one.canvas, "pointermove", 175, 125);
    two.destroy();
    expect(doc.ephemeral.get("local", "p")).toBeDefined();
    const three = mountView(doc, createCanvas(), { pageId: "q" });
    send(three.canvas, "pointerdown", 125, 125);
    // the press on another page ended the first
    expect(doc.ephemeral.get("local", "p")).toBeUndefined();
    send(three.canvas, "pointermove", 175, 125);
    send(one.canvas, "pointermove", 300, 125);
    expect(doc.ephemeral.get("local", "p")).toBeUndefined();
    one.destroy();
    expect(doc.ephemeral.get("local", "q")).toBeDefined();
    three.destroy();
    expect(doc.ephemeral.get("local", "q")).toBeUndefined();
  });

  it("can only show in one of them", () => {
    const { doc } = createRig();
    const shows = mountView(doc, createCanvas(), { pageId: "p", readOnly: true });
    const edits = mountView(doc, createCanvas(), { pageId: "p" });
    const before = doc.getShape("a");
    drag(shows.canvas, [125, 125], [200, 200]);
    expect(doc.getShape("a")).toBe(before);
    drag(edits.canvas, [125, 125], [200, 200]);
    expect(doc.getShape("a")).not.toBe(before);
  });
});

describe("an animation", () => {
  it("wakes a view that rests, and runs until it is over", () => {
    const { doc, painted } = createRig();
    const view = mountView(doc, createCanvas(), { pageId: "p" });
    runFrame();
    expect(pendingFrames()).toBe(0);
    doc.effects!.ping("a", "p", { duration: 100 });
    for (now of [0, 50, 90]) runFrame();
    expect(painted.get(view.canvas)).toEqual([0, 0.5, 0.9]);
    now = 100;
    runFrame();
    expect(pendingFrames()).toBe(0);
    expect(painted.get(view.canvas)).toHaveLength(3);
  });

  it("is joined where it is by a view that comes later (`locate` on a page without one)", () => {
    const { doc, painted } = createRig();
    now = 5;
    doc.locate("b", { ping: { duration: 100 } });
    now = 45;
    const view = mountView(doc, createCanvas(), { pageId: "q" });
    runFrame();
    expect(painted.get(view.canvas)).toEqual([0.4]);
  });

  type Step =
    | { readonly kind: "mount"; readonly pageId: PageId; readonly scale: number }
    | { readonly kind: "destroy" | "press"; readonly pick: number }
    | { readonly kind: "ping"; readonly pageId: PageId; readonly duration: number }
    | { readonly kind: "wait"; readonly ms: number };
  const anyPage = fc.constantFrom("p", "q");
  const anyStep: fc.Arbitrary<Step> = fc.oneof(
    { weight: 3, arbitrary: fc.record({ kind: fc.constant("mount" as const), pageId: anyPage, scale: fc.constantFrom(0.5, 1, 2) }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constantFrom("destroy" as const, "press" as const), pick: fc.nat() }) },
    { weight: 2, arbitrary: fc.record({ kind: fc.constant("ping" as const), pageId: anyPage, duration: fc.integer({ min: 20, max: 500 }) }) },
    { weight: 4, arbitrary: fc.record({ kind: fc.constant("wait" as const), ms: fc.integer({ min: 1, max: 100 }) }) }
  );

  it("goes on at its own time in every view, while views come and go and the document stays (property 6)", async () => {
    let joined = 0;
    await fc.assert(
      fc.property(fc.array(anyStep, { maxLength: 40 }), (steps) => {
        now = 0;
        const { doc, painted } = createRig();
        const changed = vi.fn();
        doc.on("change", changed);
        const pages = doc.getSnapshot().pages;
        const views: PageView<TestShape>[] = [];
        const pings = new Map<PageId, { start: number; duration: number }>();
        for (const step of steps) {
          const view = "pick" in step ? views[step.pick % views.length] : undefined;
          if (step.kind === "mount") views.push(mountView(doc, createCanvas(), { pageId: step.pageId, scale: step.scale }));
          else if (step.kind === "destroy" && view) {
            const others = doc.ephemeral.get("local", view.pageId === "p" ? "q" : "p");
            view.destroy();
            views.splice(views.indexOf(view), 1);
            expect(doc.ephemeral.get("local", view.pageId === "p" ? "q" : "p")).toBe(others);
          } else if (step.kind === "press" && view) {
            // a drag that is left open
            const { x, y } = view.toClient({ x: 125, y: 125 });
            send(view.canvas, "pointerdown", x, y);
            send(view.canvas, "pointermove", x + 50, y);
            expect(doc.ephemeral.get("local", view.pageId)?.kind).toBe("transform");
          } else if (step.kind === "ping") {
            doc.effects!.ping(step.pageId === "p" ? "a" : "b", step.pageId, { duration: step.duration });
            pings.set(step.pageId, { start: now, duration: step.duration });
          } else if (step.kind === "wait") now += step.ms;

          painted.clear();
          runFrame();
          for (const { canvas, pageId } of views) {
            const ping = pings.get(pageId);
            const isRunning = ping && now < ping.start + ping.duration;
            expect(painted.get(canvas) ?? []).toEqual(isRunning ? [(now - ping.start) / ping.duration] : []);
            if (isRunning && step.kind === "mount" && now > ping.start) joined++;
          }
          expect(doc.getSnapshot().pages).toBe(pages);
        }
        for (const view of views) view.destroy();
        expect(doc.getEphemeralSnapshot()).toEqual([]);
        expect(doc.hasGesture).toBe(false);
        expect(pendingFrames()).toBe(0);
        expect(changed).not.toHaveBeenCalled();
      }),
      { numRuns: 200 }
    );
    expect(joined).toBeGreaterThan(10);
  });
});
