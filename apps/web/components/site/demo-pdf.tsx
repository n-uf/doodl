"use client";

/**
 * Live demo for the PDF highlight and annotation pages: page 1 of the sample PDF (react-pdf) with a doodl annotation
 * layer on it, the marker and the other tools, the words under each highlight and the marks as JSON. The marks stay
 * in the page's state (usePdfAnnotations); nothing is written into the PDF.
 */

import type { DrawShape, DrawTool, ShapeStyle } from "@n-uf/doodl";
import type { PageAnnotationController } from "@n-uf/doodl-react";
import { usePdfAnnotations } from "@n-uf/doodl-react-pdf";
import "@/lib/pdf-polyfills-install"; // the built-ins older Safari lacks, installed before pdf.js is first used
import { configureDefaultPdfWorker, PdfAnnotationPage, PdfDocument, pdfjs, pdfWorkerCdnUrl } from "@n-uf/doodl-react-pdf/components";
import { configurePdfWorker } from "@/lib/pdf-runtime";
import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { JsonView, persistedOnly, styleForTool, TOOLS, Toolbar, useBox } from "./demo-parts";

// the pdf.js worker from the version-pinned CDN (with the built-ins where the browser lacks them), set once (as in the studio)
if (typeof window !== "undefined") configurePdfWorker({ configureDefaultPdfWorker, pdfWorkerCdnUrl, pdfjs });

const FILE = "/try-doodl-guide.pdf";
const PAD = 10;
const EMPTY_JSON = '{\n  "version": 1,\n  "pages": []\n}';
const NO_SHAPES: DrawShape[] = [];

function Msg({ children }: { children: string }): ReactElement {
  return <div className="ds-demo-msg">{children}</div>;
}

export default function DemoPdf(): ReactElement {
  const { annotations, setPageAnnotations, clearAllAnnotations, exportAnnotations } = usePdfAnnotations();
  const ctrlRef = useRef<PageAnnotationController | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const box = useBox(stageRef);
  const [dims, setDims] = useState({ width: 612, height: 792 }); // US Letter, until the page reports its own
  const [tool, setToolState] = useState<DrawTool>("text-highlight");
  const [style, setStyle] = useState<ShapeStyle>(() => styleForTool("text-highlight"));
  const [hist, setHist] = useState({ canUndo: false, canRedo: false });
  const [showJson, setShowJson] = useState(false);
  const [json, setJson] = useState(EMPTY_JSON);

  const shapes = useMemo(() => annotations.get(1) ?? NO_SHAPES, [annotations]);
  const marks = useMemo(
    () => shapes.filter((s) => s.type === "text-highlight").map((s) => ({ id: s.id, text: ((s as { text?: string }).text ?? "").replace(/\s+/g, " ").trim() })),
    [shapes],
  );

  // The saved form: the hook's own exportAnnotations(), indented for reading. Its ref is updated by the hook's
  // effect, which runs before this one.
  useEffect(() => {
    try {
      setJson(JSON.stringify(JSON.parse(exportAnnotations()), null, 2)); // eslint-disable-line react-hooks/set-state-in-effect
    } catch {
      /* keep the last text */
    }
  }, [annotations, exportAnnotations]);

  const scale = box
    ? Math.max(0.2, Math.round(Math.min((box.w - 2 * PAD) / dims.width, (box.h - 2 * PAD) / dims.height) * 1000) / 1000)
    : 1;

  const setTool = (t: DrawTool) => {
    setToolState(t);
    setStyle(styleForTool(t));
  };

  return (
    <div className="ds-demo ds-demo--pdf">
      <Toolbar
        label="PDF annotation tools"
        tools={[TOOLS.select, TOOLS.marker, TOOLS.eraser, TOOLS.rect, TOOLS.ellipse, TOOLS.freehand]}
        tool={tool}
        onTool={setTool}
        canUndo={hist.canUndo}
        canRedo={hist.canRedo}
        canClear={shapes.length > 0}
        onUndo={() => ctrlRef.current?.undo()}
        onRedo={() => ctrlRef.current?.redo()}
        onClear={() => {
          ctrlRef.current?.clearShapes();
          clearAllAnnotations();
        }}
      />
      <div className="ds-demo-body">
        <div ref={stageRef} className="ds-demo-pages" role="group" aria-label="Sample PDF, page 1. Drawing needs a mouse; touch drawing is not supported in 26.11.1.">
          {box && (
            <PdfDocument
              file={FILE}
              suspense={false}
              loading={<Msg>Loading PDF…</Msg>}
              error={<Msg>Could not open the sample PDF.</Msg>}
              noData={<Msg>Could not open the sample PDF.</Msg>}
            >
              <div className="ds-demo-pcont" style={{ width: dims.width * scale, height: dims.height * scale }}>
                <PdfAnnotationPage
                  pageNumber={1}
                  scale={scale}
                  tool={tool}
                  style={style}
                  shapes={shapes}
                  mergeHighlights
                  onShapesChange={(s) => setPageAnnotations(1, persistedOnly(s))}
                  onHistoryChange={setHist}
                  onDimensionsChange={(d) => setDims((p) => (p.width === d.width && p.height === d.height ? p : d))}
                  controllerRef={ctrlRef}
                />
              </div>
            </PdfDocument>
          )}
        </div>
        <aside className="ds-demo-side">
          <section className="ds-demo-list" aria-label="Highlighted text">
            <p className="ds-demo-h">
              Highlighted text <span className="ds-demo-count">{marks.length}</span>
            </p>
            {marks.length === 0 ? (
              <p className="ds-demo-empty" role="status">
                Pick the marker and drag across words on the page.
              </p>
            ) : (
              <ol role="status" aria-live="polite">
                {marks.map((m) => (
                  <li key={m.id}>
                    <q>{m.text || "…"}</q>
                    <button type="button" aria-label={`Remove highlight: ${m.text}`} title="Remove" onClick={() => ctrlRef.current?.removeShape(m.id)}>
                      ×
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </section>
          <section className={"ds-demo-jsec" + (showJson ? " open" : "")}>
            <p className="ds-demo-h">
              <button type="button" className="ds-demo-toggle" aria-expanded={showJson} onClick={() => setShowJson((v) => !v)}>
                <span>Saved as JSON</span>
                <i aria-hidden="true">{showJson ? "−" : "+"}</i>
              </button>
            </p>
            {showJson && <JsonView json={json} lines={24} label="Annotations as JSON" />}
          </section>
        </aside>
      </div>
    </div>
  );
}
