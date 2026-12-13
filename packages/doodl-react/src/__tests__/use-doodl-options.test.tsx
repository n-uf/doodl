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

/** How many times each `set*` method of a stand-in instance was called so far */
function setterCounts(
  instance: Record<string, ReturnType<typeof vi.fn>>,
): Record<string, number> {
  return Object.fromEntries(
    Object.entries(instance)
      .filter(([name]) => name.startsWith("set"))
      .map(([name, spy]) => [name, spy.mock.calls.length]),
  );
}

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
          selectionOptions: { minSelectionLength: 4 },
        }),
      ),
    );
    expect(creationOptions()).toMatchObject({
      backgroundColor: "#fff",
      readOnly: true,
      keyboard: false,
      enablePing: false,
      clampInput: false,
      boundsPolicy: "allow",
      selectionOptions: { minSelectionLength: 4 },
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

  test("touch, mergeHighlights and the rest of performanceConfig are creation-only: a change does not re-create the instance or call a setter", () => {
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
    const doodl = created.instances[0]!;
    // Setters the binding itself calls at mount (the size) are not the point
    const before = setterCounts(doodl);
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
    // No `set*` method was called by the change
    expect(setterCounts(doodl)).toEqual(before);
  });

  test("a later change of performanceConfig.rendering.maxDevicePixelRatio is applied with setMaxDevicePixelRatio, and only a change", () => {
    const withCap = (cap?: number): UseDoodlOptions => ({
      width: 200,
      height: 100,
      // A new object on every render, as an inline literal is
      performanceConfig:
        cap === undefined ? {} : { rendering: { maxDevicePixelRatio: cap } },
    });
    act(() => root.render(render(withCap(2))));
    const doodl = created.instances[0]!;
    expect(doodl.setMaxDevicePixelRatio).not.toHaveBeenCalled();

    // A new config object with the same cap: nothing
    act(() => root.render(render(withCap(2))));
    expect(doodl.setMaxDevicePixelRatio).not.toHaveBeenCalled();

    act(() => root.render(render(withCap(1))));
    expect(doodl.setMaxDevicePixelRatio).toHaveBeenCalledTimes(1);
    expect(doodl.setMaxDevicePixelRatio).toHaveBeenLastCalledWith(1);

    // Dropping the cap removes it (the core reads undefined as none)
    act(() => root.render(render(withCap())));
    expect(doodl.setMaxDevicePixelRatio).toHaveBeenCalledTimes(2);
    expect(doodl.setMaxDevicePixelRatio).toHaveBeenLastCalledWith(undefined);
    expect(created.calls).toHaveLength(1);
  });

  test("selectionAdjustingTools, history and onBeforePress reach the engine at creation", () => {
    const onBeforePress = vi.fn();
    const tools: DoodlOptions["selectionAdjustingTools"] = ["rect", "text"];
    act(() =>
      root.render(
        render({
          width: 200,
          height: 100,
          selectionAdjustingTools: tools,
          history: false,
          onBeforePress,
        }),
      ),
    );
    const options = creationOptions();
    expect(options.selectionAdjustingTools).toBe(tools);
    expect(options.history).toBe(false);
    // The core takes the hook once: a wrapper that calls the latest function
    const event = new MouseEvent("mousedown");
    options.onBeforePress!(event, { x: 3, y: 4 });
    expect(onBeforePress).toHaveBeenCalledWith(event, { x: 3, y: 4 });
  });

  test("selectionAdjustingTools and history left out stay undefined, so the core's defaults apply", () => {
    act(() => root.render(render({ width: 200, height: 100 })));
    const options = creationOptions();
    expect(options.selectionAdjustingTools).toBeUndefined();
    expect(options.history).toBeUndefined();
    // The hook is a wrapper, and with no function behind it does nothing
    expect(() =>
      options.onBeforePress!(new MouseEvent("mousedown"), { x: 0, y: 0 }),
    ).not.toThrow();
  });

  test("a later onBeforePress is the one called, with no new instance and no setter", () => {
    const first = vi.fn();
    const second = vi.fn();
    act(() =>
      root.render(render({ width: 200, height: 100, onBeforePress: first })),
    );
    const doodl = created.instances[0]!;
    const before = setterCounts(doodl);
    const press = creationOptions().onBeforePress!;

    act(() =>
      root.render(render({ width: 200, height: 100, onBeforePress: second })),
    );
    press(new MouseEvent("mousedown"), { x: 1, y: 2 });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);

    // Dropped: the press is read as before, with nothing called
    act(() => root.render(render({ width: 200, height: 100 })));
    press(new MouseEvent("mousedown"), { x: 1, y: 2 });
    expect(second).toHaveBeenCalledTimes(1);

    expect(created.calls).toHaveLength(1);
    expect(setterCounts(doodl)).toEqual(before);
  });

  test("a later change of selectionAdjustingTools is applied with setSelectionAdjustingTools, by the tools it lists", () => {
    const withTools = (
      tools?: DoodlOptions["selectionAdjustingTools"],
    ): UseDoodlOptions => ({ width: 200, height: 100, selectionAdjustingTools: tools });
    act(() => root.render(render(withTools(["rect"]))));
    const doodl = created.instances[0]!;
    // The list it was created with is not sent again
    expect(doodl.setSelectionAdjustingTools).not.toHaveBeenCalled();

    // A new array with the same tools (an inline literal): nothing
    act(() => root.render(render(withTools(["rect"]))));
    expect(doodl.setSelectionAdjustingTools).not.toHaveBeenCalled();

    act(() => root.render(render(withTools(["ellipse", "text"]))));
    expect(doodl.setSelectionAdjustingTools).toHaveBeenCalledTimes(1);
    expect(doodl.setSelectionAdjustingTools).toHaveBeenLastCalledWith([
      "ellipse",
      "text",
    ]);

    // An empty list is a list: every tool draws
    act(() => root.render(render(withTools([]))));
    expect(doodl.setSelectionAdjustingTools).toHaveBeenCalledTimes(2);
    expect(doodl.setSelectionAdjustingTools).toHaveBeenLastCalledWith([]);

    // Left out: the instance keeps its list (the core has no way back to the default)
    act(() => root.render(render(withTools(undefined))));
    expect(doodl.setSelectionAdjustingTools).toHaveBeenCalledTimes(2);
    expect(created.calls).toHaveLength(1);
  });

  test("a selectionAdjustingTools set after a mount without one is applied", () => {
    act(() => root.render(render({ width: 200, height: 100 })));
    const doodl = created.instances[0]!;
    act(() =>
      root.render(
        render({ width: 200, height: 100, selectionAdjustingTools: ["polygon"] }),
      ),
    );
    expect(doodl.setSelectionAdjustingTools).toHaveBeenCalledTimes(1);
    expect(doodl.setSelectionAdjustingTools).toHaveBeenLastCalledWith(["polygon"]);
  });

  test("history is creation-only: a change does not re-create the instance or call a setter", () => {
    act(() => root.render(render({ width: 200, height: 100, history: false })));
    const doodl = created.instances[0]!;
    const before = setterCounts(doodl);
    act(() => root.render(render({ width: 200, height: 100 })));
    expect(created.calls).toHaveLength(1);
    expect(creationOptions().history).toBe(false);
    expect(setterCounts(doodl)).toEqual(before);
  });

  test("a NaN minStrokePx is not sent on mount or on a re-render", () => {
    act(() =>
      root.render(render({ width: 200, height: 100, minStrokePx: NaN })),
    );
    act(() =>
      root.render(render({ width: 200, height: 100, minStrokePx: NaN })),
    );
    expect(created.instances[0]!.setMinStrokePx).not.toHaveBeenCalled();
  });

  test("under StrictMode (mount, clean-up, mount) the options are not sent as changes", () => {
    const onBeforePress = vi.fn();
    const tools: DoodlOptions["selectionAdjustingTools"] = ["rect", "text"];
    act(() =>
      root.render(
        <React.StrictMode>
          {render({
            width: 200,
            height: 100,
            minStrokePx: 1,
            performanceConfig: { rendering: { maxDevicePixelRatio: 2 } },
            selectionAdjustingTools: tools,
            onBeforePress,
          })}
        </React.StrictMode>,
      ),
    );
    expect(created.instances.length).toBeGreaterThan(0);
    for (const instance of created.instances) {
      expect(instance.setMinStrokePx).not.toHaveBeenCalled();
      expect(instance.setMaxDevicePixelRatio).not.toHaveBeenCalled();
      expect(instance.setSelectionAdjustingTools).not.toHaveBeenCalled();
    }
    // Every instance the double mount made got the options at creation
    for (const call of created.calls) {
      const options = call[1] as DoodlOptions;
      expect(options.minStrokePx).toBe(1);
      expect(options.selectionAdjustingTools).toBe(tools);
      // The press hook of each reaches the host's function
      const event = new MouseEvent("mousedown");
      onBeforePress.mockClear();
      options.onBeforePress!(event, { x: 5, y: 6 });
      expect(onBeforePress).toHaveBeenCalledTimes(1);
      expect(onBeforePress).toHaveBeenCalledWith(event, { x: 5, y: 6 });
    }
  });
});
