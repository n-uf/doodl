/**
 * Every option of the core's `DoodlOptions` is either handed on to `createDoodl`
 * by `useDoodl` and `<Doodl>`, or deliberately left out of their props (with a
 * reason, below). `UseDoodlOptions` and `DoodlProps` extend `DoodlOptions`, so a
 * new engine option shows up in them at once and TypeScript accepts it; this is
 * what stops it from being accepted and then dropped, as `touch`,
 * `selectionAdjustingTools`, `history` and `onBeforePress` once were.
 *
 * - Types (checked by `pnpm typecheck`, which includes the tests): `SAMPLE` must
 *   list every key of `DoodlOptions` that is not left out, with a value of the
 *   props' type. A new engine option breaks the build here until it is given a
 *   value (and forwarded) or listed in `LEFT_OUT`; a left-out key must not be a
 *   prop; a forwarded key must be one.
 * - Run time: with `SAMPLE` as props, `createDoodl` is called with every key.
 */

import {
  DEFAULT_SHAPE_STYLE,
  type DoodlOptions,
} from "@n-uf/doodl";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Doodl, type DoodlProps } from "../doodl";
import { useDoodl, type UseDoodlOptions } from "../use-doodl";

const created = vi.hoisted(() => ({ calls: [] as unknown[][] }));

vi.mock("@n-uf/doodl", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@n-uf/doodl")>();
  return {
    ...actual,
    createDoodl: vi.fn((...args: unknown[]) => {
      created.calls.push(args);
      const returns: Record<string, unknown> = {
        getDimensions: { width: 300, height: 150 },
        getShapes: [],
        getTextStyle: actual.DEFAULT_TEXT_TOOL_STYLE,
      };
      const spies: Record<string, ReturnType<typeof vi.fn>> = {};
      return new Proxy(spies, {
        get(target, name: string) {
          target[name] ??= vi.fn(() => returns[name]);
          return target[name];
        },
      });
    }),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/**
 * The options of `DoodlOptions` the props leave out, and why. Each is a prop
 * under another name (or none: the binding owns it).
 */
const LEFT_OUT = {
  /** The props take `initialShapes` (shapes, kept until the buffer has a size) */
  initialState: "initialShapes",
  /** The hook owns the text layer: `textLayerRef` (and `withTextLayer` of `<Doodl>`) */
  textLayer: "textLayerRef",
  /** The props take `textStyle`, synced field by field after mount */
  initialTextStyle: "textStyle",
} as const satisfies Partial<Record<keyof DoodlOptions, string>>;

type LeftOut = keyof typeof LEFT_OUT;
/** Every option the props must carry on to the engine */
type Forwarded = Exclude<keyof DoodlOptions, LeftOut>;

// A left-out option is not a prop (it is `Omit`ted, so nothing accepts it and drops it)...
type LeftOutThatIsAProp = Extract<keyof UseDoodlOptions, LeftOut>;
type LeftOutThatIsAPropOfDoodl = Extract<keyof DoodlProps, LeftOut>;
const noLeftOutProp: [LeftOutThatIsAProp, LeftOutThatIsAPropOfDoodl] extends [
  never,
  never,
]
  ? true
  : never = true;

/**
 * ...and every other one is, with a value here. `Required<Pick<...>>` fails when
 * a forwarded key is not a prop, and the literal fails when a key is missing:
 * a new engine option must be added here, which is the reminder to forward it.
 */
const SAMPLE: Required<Pick<UseDoodlOptions, Forwarded>> &
  Required<Pick<DoodlProps, Forwarded>> = {
  initialTool: "rect",
  initialStyle: { ...DEFAULT_SHAPE_STYLE, strokeWidth: 7 },
  backgroundColor: "#fafafa",
  scale: 2,
  minStrokePx: 1.5,
  readOnly: true,
  history: false,
  selectionAdjustingTools: ["rect", "text"],
  cursors: { rect: "cell" },
  keyboard: false,
  touch: false,
  onBeforePress: () => {},
  enablePing: false,
  defaultActivationAnimation: "pulse",
  selectionOptions: { minSelectionLength: 4 },
  mergeHighlights: false,
  clampInput: false,
  boundsPolicy: "allow",
  performanceConfig: { useDirtyRects: false },
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  created.calls.length = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function HookHost(props: UseDoodlOptions): React.ReactElement {
  const { canvasRef } = useDoodl(props);
  return <canvas ref={canvasRef} />;
}

const entries: [string, (props: UseDoodlOptions) => React.ReactElement][] = [
  ["useDoodl", (props) => <HookHost {...props} />],
  ["<Doodl>", (props) => <Doodl {...props} />],
];

describe.each(entries)("%s", (_name, render) => {
  test("hands every option of DoodlOptions that is not left out to createDoodl", () => {
    act(() => root.render(render({ width: 200, height: 100, ...SAMPLE })));
    expect(created.calls).toHaveLength(1);
    const options = created.calls[0]![1] as Record<string, unknown>;

    const dropped = (Object.keys(SAMPLE) as Forwarded[]).filter(
      (key) => options[key] === undefined,
    );
    expect(dropped).toStrictEqual([]);

    // What it was given is what the engine gets (the hook is a wrapper over the
    // function: it must call it)
    for (const key of Object.keys(SAMPLE) as Forwarded[]) {
      if (key === "onBeforePress") continue;
      expect(options[key], key).toStrictEqual(SAMPLE[key]);
    }
    const press = vi.fn();
    act(() =>
      root.render(
        render({ width: 200, height: 100, ...SAMPLE, onBeforePress: press }),
      ),
    );
    const event = new MouseEvent("mousedown");
    (options.onBeforePress as NonNullable<DoodlOptions["onBeforePress"]>)(
      event,
      { x: 1, y: 2 },
    );
    expect(press).toHaveBeenCalledWith(event, { x: 1, y: 2 });
  });

  test("the options left out are not props, and each has a reason", () => {
    expect(noLeftOutProp).toBe(true);
    for (const reason of Object.values(LEFT_OUT)) {
      expect(reason.length).toBeGreaterThan(0);
    }
  });
});
