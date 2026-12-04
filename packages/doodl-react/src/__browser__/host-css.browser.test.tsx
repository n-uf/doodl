/**
 * A host that lays `<Doodl>` out with its own CSS, the way the studio's memo
 * does: the page measures the Doodl wrapper's first child and passes the size
 * back as `width` / `height`, while its stylesheet makes the wrapper `height:
 * auto !important`, puts the text layer in flow, and stretches the canvas over
 * it. The box must settle at the content size, and the canvas must cover it.
 *
 * The component's layout is inline style, which beats an ordinary host rule
 * (the Tailwind classes it replaced lost to one). A host that wants the text
 * layer in flow has two ways, both checked here: `!important` in its rule, or
 * the `textLayerStyle` prop.
 */

import { registerBuiltinShapes } from "@n-uf/doodl";
import React, { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Doodl, type DoodlProps } from "../doodl";

registerBuiltinShapes();

const BASE_CSS = `
#memo { display: flex; flex-direction: column; width: 668px; box-sizing: border-box; padding: 0; margin: 0; }
#memo > div:first-child { flex: 1 1 auto; position: relative; width: 100% !important; height: auto !important; }
#memo canvas { width: 100% !important; height: 100% !important; }
`;
/** An ordinary rule (the studio's before PR #47): it loses to the inline layout. */
const TEXT_LAYER_RULE = `
#memo > div:first-child > div:first-child { position: relative; inset: auto; overflow: visible; }
`;
/** The studio's rule now (apps/web studio.css:498): `!important` wins over the inline layout. */
const TEXT_LAYER_RULE_IMPORTANT = `
#memo > div:first-child > div:first-child { position: relative !important; inset: auto !important; overflow: visible !important; }
`;

const CONTENT_HEIGHT = 650;

/** The studio's pattern: measure the first child, feed it back as props. */
function MemoLike(extra: Partial<DoodlProps>): React.ReactElement {
  const pageRef = useRef<HTMLElement | null>(null);
  const [box, setBox] = useState({ w: 816, h: 560 });
  useEffect(() => {
    const frame = pageRef.current?.firstElementChild as HTMLElement | null | undefined;
    if (!frame) return;
    const measure = (): void => {
      const w = frame.offsetWidth;
      const h = frame.offsetHeight;
      if (w > 0 && h > 0) setBox((p) => (p.w === w && p.h === h ? p : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(frame);
    return () => ro.disconnect();
  }, []);
  return (
    <article id="memo" ref={pageRef}>
      <Doodl
        width={box.w}
        height={box.h}
        withTextLayer
        textLayerContent={
          <div data-testid="content" style={{ height: CONTENT_HEIGHT }}>
            memo text
          </div>
        }
        {...extra}
      />
    </article>
  );
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let style: HTMLStyleElement | null = null;

afterEach(() => {
  root?.unmount();
  host?.remove();
  style?.remove();
  root = host = style = null;
});

function mount(css: string, node: React.ReactElement): HTMLDivElement {
  style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  flushSync(() => root!.render(node));
  return host;
}

const settle = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 400));

function expectSettledAtContent(el: HTMLElement): void {
  const wrapper = el.querySelector("#memo > div")!;
  const canvas = el.querySelector("canvas")!;
  const content = el.querySelector("[data-testid=content]")!;
  expect(Math.round(wrapper.getBoundingClientRect().width)).toBe(668);
  expect(Math.round(wrapper.getBoundingClientRect().height)).toBe(CONTENT_HEIGHT);
  expect(canvas.width).toBe(668);
  expect(canvas.height).toBe(CONTENT_HEIGHT);
  const c = canvas.getBoundingClientRect();
  const t = content.getBoundingClientRect();
  expect(c.top).toBeLessThanOrEqual(t.top + 1);
  expect(c.bottom).toBeGreaterThanOrEqual(t.bottom - 1);
}

describe("a host that sizes Doodl through its own CSS", () => {
  it("with the studio's rule as it is now (!important), settles at the content size and the canvas covers it", async () => {
    const el = mount(BASE_CSS + TEXT_LAYER_RULE_IMPORTANT, <MemoLike />);
    await settle();
    expectSettledAtContent(el);
  });

  it("with the textLayerStyle prop instead of a rule, settles at the content size", async () => {
    const el = mount(
      BASE_CSS,
      <MemoLike
        textLayerStyle={{ position: "relative", inset: "auto", overflow: "visible" }}
      />,
    );
    await settle();
    expectSettledAtContent(el);
  });

  it("an ordinary host rule does not beat the inline layout (use !important or textLayerStyle)", async () => {
    const el = mount(BASE_CSS + TEXT_LAYER_RULE, <MemoLike />);
    await settle();
    const textLayer = el.querySelector("[data-testid=content]")!.parentElement!;
    expect(getComputedStyle(textLayer).position).toBe("absolute");
  });
});
