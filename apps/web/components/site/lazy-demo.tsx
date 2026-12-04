"use client";

/**
 * LazyDemo: a live doodl instance for the docs pages, loaded only when its placeholder scrolls near the viewport.
 *
 * The server HTML (and the first client render) is a fixed-size placeholder with an accessible label, nothing else:
 * `@n-uf/doodl-react`, react-pdf and pdf.js live in the dynamic chunks below, which are requested when the placeholder
 * comes within ~400px of the viewport and the browser has had an idle moment after hydration, so the chunks never
 * compete with the page's first paint or its first interactions. (A demo that is already in range at load, near the
 * top of a short page, loads right after that idle moment.) The placeholder has the demo's final height, so nothing
 * moves when the demo appears.
 *
 *   <LazyDemo kind="text" />   a Doodl canvas over a short text (React drawing canvas page)
 *   <LazyDemo kind="json" />   the same canvas next to its live JSON state (drawing JSON format page)
 *   <LazyDemo kind="pdf" />    page 1 of the sample PDF with marker, eraser and shapes (PDF highlight/annotation pages)
 */

import dynamic from "next/dynamic";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import type { DemoKind } from "@/lib/site-types";
import "./lazy-demo.css";

const LABELS: Record<DemoKind, string> = {
  text: "Live demo: a drawing canvas over sample text",
  json: "Live demo: a drawing canvas and its JSON state",
  pdf: "Live demo: highlight and annotate a sample PDF page",
};

function Skeleton(): ReactNode {
  return (
    <div className="ds-lazy-skel" aria-hidden="true">
      <i />
      <i />
      <span>Live demo</span>
    </div>
  );
}

// ssr:false: these modules never run on the server, and a page only requests the chunk of the kind it shows.
const DemoText = dynamic(() => import("./demo-text"), { ssr: false, loading: Skeleton });
const DemoJson = dynamic(() => import("./demo-json"), { ssr: false, loading: Skeleton });
const DemoPdf = dynamic(() => import("./demo-pdf"), { ssr: false, loading: Skeleton });

const DEMOS = { text: DemoText, json: DemoJson, pdf: DemoPdf } as const;

class DemoBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  render(): ReactNode {
    return this.state.failed ? <div className="ds-lazy-err">The live demo could not load. Reload the page to try again.</div> : this.props.children;
  }
}

export function LazyDemo({ kind }: { kind: DemoKind }): ReactNode {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    // Two conditions, in either order: the placeholder is in range, and the browser has been idle once after hydration.
    let inRange = typeof IntersectionObserver === "undefined";
    let idle = false;
    let done = false;
    const go = (): void => {
      if (inRange && idle && !done) {
        done = true;
        setNear(true);
      }
    };
    const onIdle = (): void => {
      idle = true;
      go();
    };
    let idleHandle: number;
    let idleIsCallback = false;
    if (typeof window.requestIdleCallback === "function") {
      idleIsCallback = true;
      idleHandle = window.requestIdleCallback(onIdle, { timeout: 2500 });
    } else {
      idleHandle = window.setTimeout(onIdle, 1200);
    }
    let io: IntersectionObserver | undefined;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            inRange = true;
            io?.disconnect();
            go();
          }
        },
        { rootMargin: "400px 0px" },
      );
      io.observe(el);
    }
    return () => {
      io?.disconnect();
      if (idleIsCallback) window.cancelIdleCallback(idleHandle);
      else window.clearTimeout(idleHandle);
    };
  }, []);

  const Demo = DEMOS[kind];
  return (
    <div ref={hostRef} className={`ds-lazy ds-lazy--${kind}`} role="group" aria-label={LABELS[kind]} aria-busy={!near} data-demo={kind} data-loaded={near ? "true" : "false"}>
      <div className="ds-lazy-box">
        {near ? (
          <DemoBoundary>
            <Demo />
          </DemoBoundary>
        ) : (
          <Skeleton />
        )}
      </div>
    </div>
  );
}
