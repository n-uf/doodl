/**
 * `useDoodl` and `<Doodl>` hand every option of the core's `DoodlOptions` that
 * their props declare to `createDoodl`, and apply a later change of the ones
 * the core can change (`minStrokePx`, through `setMinStrokePx`). The core is
 * replaced by a stand-in instance (jsdom has no canvas), so what is checked is
 * what reaches the engine; the engine's own behaviour is the core's tests.
 */

import type { DoodlOptions } from "@n-uf/doodl";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Doodl } from "../doodl";
import { useDoodl, type UseDoodlOptions } from "../use-doodl";

const created = vi.hoisted(() => ({
  calls: [] as unknown[][],
  instances: [] as Record<string, ReturnType<typeof vi.fn>>[],
}));

vi.mock("@n-uf/doodl", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@n-uf/doodl")>();
  return {
    ...actual,
    createDoodl: vi.fn((...args: unknown[]) => {
      created.calls.push(args);
      // Any method the binding calls is a spy; the few that return a value say so
      const returns: Record<string, unknown> = {
        getDimensions: { width: 300, height: 150 },
        getShapes: [],
        getTextStyle: actual.DEFAULT_TEXT_TOOL_STYLE,
      };
      const spies: Record<string, ReturnType<typeof vi.fn>> = {};
      const instance = new Proxy(spies, {
        get(target, name: string) {
          target[name] ??= vi.fn(() => returns[name]);
          return target[name];
        },
      });
      created.instances.push(instance);
      return instance;
    }),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  created.calls.length = 0;
  created.instances.length = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

/** The options of the one `createDoodl` call */
function creationOptions(): DoodlOptions {
  expect(created.calls).toHaveLength(1);
  return created.calls[0]![1] as DoodlOptions;
}

function HookHost(props: UseDoodlOptions): React.ReactElement {
  const { canvasRef } = useDoodl(props);
  return <canvas ref={canvasRef} />;
}

const performanceConfig: DoodlOptions["performanceConfig"] = {
  useDirtyRects: false,
  rendering: { maxDevicePixelRatio: 1 },
};

/** Both entry points, with the same props */
const entries: [string, (props: UseDoodlOptions) => React.ReactElement][] = [
  ["useDoodl", (props) => <HookHost {...props} />],
  ["<Doodl>", (props) => <Doodl {...props} />],
];

describe.each(entries)("%s hands its options to createDoodl", (_name, render) => {
  test("touch, mergeHighlights, minStrokePx and performanceConfig reach the engine at creation", () => {
    act(() =>
      root.render(
        render({
          width: 200,
          height: 100,
          touch: false,
          mergeHighlights: false,
          minStrokePx: 1.5,
          performanceConfig,
        }),
      ),
    );
    const options = creationOptions();
    expect(options.touch).toBe(false);
    expect(options.mergeHighlights).toBe(false);
    expect(options.minStrokePx).toBe(1.5);
    expect(options.performanceConfig).toBe(performanceConfig);
  });

  test("options left out stay undefined, so the core's defaults apply", () => {
    act(() => root.render(render({ width: 200, height: 100 })));
    const options = creationOptions();
    expect(options.touch).toBeUndefined();
    expect(options.mergeHighlights).toBeUndefined();
    expect(options.minStrokePx).toBeUndefined();
    expect(options.performanceConfig).toBeUndefined();
  });

  test("the options that were already forwarded still are", () => {
    act(() =>
      root.render(
        render({
          width: 200,
          height: 100,
          backgroundColor: "#fff",
          readOnly: true,
          keyboard: false,
          enablePing: false,
          clampInput: false,
          boundsPolicy: "allow",
          selectionOptions: { hitTolerance: 9 },
        } as UseDoodlOptions),
      ),
    );
    expect(creationOptions()).toMatchObject({
      backgroundColor: "#fff",
      readOnly: true,
      keyboard: false,
      enablePing: false,
      clampInput: false,
      boundsPolicy: "allow",
    });
  });

  test("a later change of minStrokePx is applied with setMinStrokePx, and only a change", () => {
    act(() =>
      root.render(render({ width: 200, height: 100, minStrokePx: 1 })),
    );
    const doodl = created.instances[0]!;
    // The value it was created with is not sent again
    expect(doodl.setMinStrokePx).not.toHaveBeenCalled();

    act(() =>
      root.render(render({ width: 200, height: 100, minStrokePx: 2 })),
    );
    expect(doodl.setMinStrokePx).toHaveBeenCalledTimes(1);
    expect(doodl.setMinStrokePx).toHaveBeenLastCalledWith(2);

    // Same value on a new render: nothing
    act(() =>
      root.render(render({ width: 200, height: 100, minStrokePx: 2 })),
    );
    expect(doodl.setMinStrokePx).toHaveBeenCalledTimes(1);

    // Dropping the prop removes the floor (the core reads undefined as none)
    act(() => root.render(render({ width: 200, height: 100 })));
    expect(doodl.setMinStrokePx).toHaveBeenCalledTimes(2);
    expect(doodl.setMinStrokePx).toHaveBeenLastCalledWith(undefined);

    // The instance was not re-created by any of it
    expect(created.calls).toHaveLength(1);
  });

  test("a minStrokePx set after a mount without one is applied", () => {
    act(() => root.render(render({ width: 200, height: 100 })));
    const doodl = created.instances[0]!;
    expect(doodl.setMinStrokePx).not.toHaveBeenCalled();
    act(() =>
      root.render(render({ width: 200, height: 100, minStrokePx: 3 })),
    );
    expect(doodl.setMinStrokePx).toHaveBeenCalledTimes(1);
    expect(doodl.setMinStrokePx).toHaveBeenLastCalledWith(3);
  });

  test("touch, mergeHighlights and performanceConfig are creation-only: a change does not re-create the instance or call a setter", () => {
    act(() =>
      root.render(
        render({
          width: 200,
          height: 100,
          touch: true,
          mergeHighlights: true,
          performanceConfig: { useDirtyRects: true },
        }),
      ),
    );
    act(() =>
      root.render(
        render({
          width: 200,
          height: 100,
          touch: false,
          mergeHighlights: false,
          performanceConfig: { useDirtyRects: false },
        }),
      ),
    );
    expect(created.calls).toHaveLength(1);
    expect(creationOptions()).toMatchObject({
      touch: true,
      mergeHighlights: true,
      performanceConfig: { useDirtyRects: true },
    });
  });
});
