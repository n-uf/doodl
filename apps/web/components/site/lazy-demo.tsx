"use client";

/**
 * LazyDemo: a live doodl instance for the docs pages, loaded only when its placeholder scrolls near the viewport.
 *
 * The server HTML (and the first client render) is a fixed-size placeholder with an accessible label, nothing else:
 * `@n-uf/doodl-react`, react-pdf and pdf.js live in the dynamic chunks below, which are requested when the placeholder
 * comes within ~400px of the viewport (never at page load). The placeholder has the demo's final height, so nothing
 * moves when the demo appears.
 *
 *   <LazyDemo kind="text" />   a Doodl canvas over a short text (React drawing canvas page)
 *   <LazyDemo kind="json" />   the same canvas next to its live JSON state (drawing JSON format page)
 *   <LazyDemo kind="pdf" />    page 1 of the sample PDF with marker, eraser and shapes (PDF highlight/annotation pages)
 */

import dynamic from "next/dynamic";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import "./lazy-demo.css";

export type LazyDemoKind = "text" | "pdf" | "json";

const LABELS: Record<LazyDemoKind, string> = {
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

export function LazyDemo({ kind }: { kind: LazyDemoKind }): ReactNode {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true); // eslint-disable-line react-hooks/set-state-in-effect
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "400px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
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
