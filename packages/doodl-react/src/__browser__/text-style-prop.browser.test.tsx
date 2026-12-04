/**
 * How the `textStyle` prop of `<Doodl>` / `useDoodl` meets the instance's text
 * style, in real Chromium.
 *
 * - the first render's `textStyle` already matches the prop;
 * - a prop change sends only the fields that changed, so a value the host set
 *   with `setTextStyle` survives a change of another field;
 * - a field left out is left alone, `color` included; only the key with an
 *   undefined value clears the colour.
 */

import {
  createDoodl,
  DEFAULT_TEXT_TOOL_STYLE,
  registerBuiltinShapes,
  type TextStyle,
} from "@n-uf/doodl";
import React from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Doodl, type DoodlRef } from "../doodl";
import { initialTextStyle } from "../text-style";
import { useDoodl } from "../use-doodl";

registerBuiltinShapes();

const nextFrames = async (n = 3): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
  await new Promise((resolve) => setTimeout(resolve, 30));
};

let host: HTMLDivElement;
let root: Root;
const ref = React.createRef<DoodlRef>();

beforeEach(() => {
  host = document.createElement("div");
  host.style.cssText = "position:absolute;left:0;top:0;width:600px;height:300px";
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  root.unmount();
  host.remove();
});

function render(
  textStyle: Partial<TextStyle> | undefined,
  extra: { onTextStyleChange?: (style: TextStyle) => void } = {}
): void {
  flushSync(() =>
    root.render(
      <Doodl
        ref={ref}
        width={600}
        height={300}
        textStyle={textStyle}
        {...extra}
      />
    )
  );
}

/** `useDoodl` on a canvas, recording the `textStyle` of every render */
function Recorder({
  textStyle,
  seen,
}: {
  textStyle?: Partial<TextStyle>;
  seen: TextStyle[];
}): React.ReactElement {
  const d = useDoodl({ width: 600, height: 300, textStyle });
  seen.push(d.textStyle);
  return <canvas ref={d.canvasRef} />;
}

describe("the first render", () => {
  it("useDoodl's textStyle matches the prop from the first render on", () => {
    const seen: TextStyle[] = [];
    flushSync(() =>
      root.render(
        <Recorder
          seen={seen}
          textStyle={{
            fontFamily: "serif",
            fontSize: 28,
            fontWeight: "bold",
            textAlign: "center",
            color: "#c00",
            opacity: 0.5,
          }}
        />
      )
    );
    expect(seen.length).toBeGreaterThan(0);
    for (const s of seen) {
      expect(s).toStrictEqual({
        fontFamily: "serif",
        fontSize: 28,
        fontWeight: "bold",
        fontStyle: "normal",
        textAlign: "center",
        color: "#c00",
        opacity: 0.5,
      });
    }
  });

  it("an invalid field of the prop is left at its default on the first render", () => {
    const seen: TextStyle[] = [];
    flushSync(() =>
      root.render(
        <Recorder
          seen={seen}
          textStyle={{ fontSize: -4, fontFamily: "  ", opacity: 7 }}
        />
      )
    );
    expect(seen[0]).toStrictEqual({ ...DEFAULT_TEXT_TOOL_STYLE, opacity: 1 });
  });

  it("<Doodl>'s ref.textStyle matches the prop at the parent's first effect", () => {
    let atFirstEffect: TextStyle | undefined;
    function Parent(): React.ReactElement {
      React.useEffect(() => {
        atFirstEffect = ref.current?.textStyle;
      }, []);
      return (
        <Doodl
          ref={ref}
          width={600}
          height={300}
          textStyle={{ fontFamily: "monospace", textAlign: "right" }}
        />
      );
    }
    flushSync(() => root.render(<Parent />));
    expect(atFirstEffect).toMatchObject({
      fontFamily: "monospace",
      textAlign: "right",
    });
  });

  it("the first-render style is what the instance makes of the same prop, valid or not", () => {
    const props: Array<Partial<TextStyle> | undefined> = [
      undefined,
      {},
      { fontFamily: "serif", fontSize: 30, fontWeight: 600, fontStyle: "italic" },
      { fontFamily: "", fontSize: 0 },
      { fontSize: Number.NaN },
      { fontSize: Infinity },
      { fontWeight: 0 },
      { fontWeight: 1001 },
      { fontWeight: "bold" },
      { fontStyle: "oblique" as unknown as "italic" },
      { textAlign: "justify" as unknown as "left" },
      { opacity: -1 },
      { opacity: 3 },
      { opacity: Number.NaN },
      { color: "" },
      { color: "  " },
      { color: undefined },
      { color: "#123456", opacity: 0.25, textAlign: "center" },
    ];
    for (const prop of props) {
      const canvas = document.createElement("canvas");
      canvas.width = 100;
      canvas.height = 100;
      host.appendChild(canvas);
      const instance = createDoodl(canvas, { initialTextStyle: prop });
      try {
        expect(initialTextStyle(prop), JSON.stringify(prop)).toStrictEqual(
          instance.getTextStyle()
        );
      } finally {
        instance.destroy();
        canvas.remove();
      }
    }
  });
});

describe("a change of the textStyle prop sends only what changed", () => {
  it("a colour set through ref.setTextStyle survives a font change from the prop", async () => {
    render({ fontFamily: "serif" });
    await nextFrames();
    ref.current?.setTextStyle({ color: "#c00" });
    expect(ref.current?.getTextStyle().color).toBe("#c00");

    render({ fontFamily: "monospace" });
    await nextFrames();
    expect(ref.current?.getTextStyle()).toMatchObject({
      fontFamily: "monospace",
      color: "#c00",
    });
    expect(ref.current?.textStyle.color).toBe("#c00");
  });

  it("any field set through the ref survives a change of another field", async () => {
    render({ fontFamily: "serif", fontSize: 20 });
    await nextFrames();
    ref.current?.setTextStyle({ fontSize: 40, textAlign: "center", opacity: 0.5 });

    render({ fontFamily: "monospace", fontSize: 20 });
    await nextFrames();
    // fontSize is 20 in the prop before and after: not changed, not sent
    expect(ref.current?.getTextStyle()).toMatchObject({
      fontFamily: "monospace",
      fontSize: 40,
      textAlign: "center",
      opacity: 0.5,
    });

    // The prop wins again as soon as it changes the field itself
    render({ fontFamily: "monospace", fontSize: 24 });
    await nextFrames();
    expect(ref.current?.getTextStyle().fontSize).toBe(24);
  });

  it("a colour left out of the prop is left alone", async () => {
    render({ color: "#c00" });
    await nextFrames();
    expect(ref.current?.getTextStyle().color).toBe("#c00");

    render({ fontSize: 18 });
    await nextFrames();
    expect(ref.current?.getTextStyle()).toMatchObject({
      fontSize: 18,
      color: "#c00",
    });

    render(undefined);
    await nextFrames();
    expect(ref.current?.getTextStyle().color).toBe("#c00");
  });

  it("a colour key with an undefined value clears it: new text follows the drawing fill", async () => {
    render({ color: "#c00" });
    await nextFrames();

    render({ color: undefined });
    await nextFrames();
    expect(ref.current?.getTextStyle().color).toBeUndefined();
    expect("color" in (ref.current?.getTextStyle() ?? {})).toBe(false);

    // And a colour that comes back after that is applied again
    render({ color: "#00c" });
    await nextFrames();
    expect(ref.current?.getTextStyle().color).toBe("#00c");
  });

  it("an undefined colour that is added later clears a colour set through the ref", async () => {
    render({ fontSize: 18 });
    await nextFrames();
    ref.current?.setTextStyle({ color: "#c00" });

    render({ fontSize: 18, color: undefined });
    await nextFrames();
    expect(ref.current?.getTextStyle().color).toBeUndefined();
  });
});
