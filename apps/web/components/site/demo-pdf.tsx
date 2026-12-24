"use client";

/**
 * Live demo for the PDF highlight and annotation pages: page 1 of the sample PDF (react-pdf) with a doodl annotation
 * layer on it, the marker and the other tools, the words under each highlight and the marks as JSON. The marks stay
 * in the page's document (usePdfAnnotations); nothing is written into the PDF.
 */

import { useDocument, type AnnotationShape, type AnnotationToolId } from "@n-uf/doodl-react";
import { pdfPageId, usePdfAnnotations } from "@n-uf/doodl-react-pdf";
import "@/lib/pdf-polyfills-install"; // the built-ins older Safari lacks, installed before pdf.js is first used
import { configureDefaultPdfWorker, PdfAnnotationPage, PdfDocument, pdfjs, pdfWorkerCdnUrl } from "@n-uf/doodl-react-pdf/components";
import { MARKER_RENDER_CONFIG } from "@/lib/marker";
import { configurePdfWorker } from "@/lib/pdf-runtime";
import { useMemo, useRef, useState, type ReactElement } from "react";
import { DEMO_KEYS, JsonView, styleForTool, TOOLS, Toolbar, useBox } from "./demo-parts";

// the pdf.js worker from the version-pinned CDN (with the built-ins where the browser lacks them), set once (as in the studio)
if (typeof window !== "undefined") configurePdfWorker({ configureDefaultPdfWorker, pdfWorkerCdnUrl, pdfjs });

const FILE = "/try-doodl-guide.pdf";
const PAD = 10;
const PAGE = pdfPageId(1);
const NO_SHAPES: readonly AnnotationShape[] = [];

function Msg({ children }: { children: string }): ReactElement {
  return <div className="ds-demo-msg">{children}</div>;
}

export default function DemoPdf(): ReactElement {
  const { doc, annotations, clearAllAnnotations, exportAnnotations } = usePdfAnnotations({
    tool: "text-highlight",
    style: styleForTool("text-highlight"),
    toolColors: "document",
    renderConfig: MARKER_RENDER_CONFIG,
  });
  const { tool } = useDocument(doc);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const box = useBox(stageRef);
  const [dims, setDims] = useState({ width: 612, height: 792 }); // US Letter, until the page reports its own
  const [showJson, setShowJson] = useState(false);

  const shapes = annotations.get(1) ?? NO_SHAPES;
  const marks = shapes.flatMap((s) => (s.type === "text-markup" && s.kind === "highlight" ? [{ id: s.id, text: s.text.replace(/\s+/g, " ").trim() }] : []));

  // the saved form: the hook's own exportAnnotations(), indented for reading
  const json = useMemo(() => JSON.stringify(JSON.parse(exportAnnotations()), null, 2), [exportAnnotations]);

  const scale = box
    ? Math.max(0.2, Math.round(Math.min((box.w - 2 * PAD) / dims.width, (box.h - 2 * PAD) / dims.height) * 1000) / 1000)
    : 1;

  const setTool = (t: AnnotationToolId) => {
    doc.setTool(t);
    doc.setStyle(styleForTool(t));
  };

  return (
    <div className="ds-demo ds-demo--pdf">
      <Toolbar
        label="PDF annotation tools"
        tools={[TOOLS.select, TOOLS.marker, TOOLS.eraser, TOOLS.rect, TOOLS.ellipse, TOOLS.freehand]}
        tool={tool as AnnotationToolId}
        onTool={setTool}
        canUndo={doc.canUndo(PAGE)}
        canRedo={doc.canRedo(PAGE)}
        canClear={shapes.length > 0}
        onUndo={() => doc.undo(PAGE)}
        onRedo={() => doc.redo(PAGE)}
        onClear={clearAllAnnotations}
      />
      <div className="ds-demo-body">
        <div ref={stageRef} className="ds-demo-pages" role="group" aria-label="Sample PDF, page 1. Draw or mark text with a mouse, a finger or a pen.">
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
                  doc={doc}
                  pageNumber={1}
                  scale={scale}
                  keyboard={DEMO_KEYS}
                  mergeHighlights
                  textTouch
                  onDimensionsChange={(d) => setDims((p) => (p.width === d.width && p.height === d.height ? p : d))}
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
                    <button
                      type="button"
                      aria-label={`Remove highlight: ${m.text}`}
                      title="Remove"
                      onClick={() => doc.transact("Delete", (tx) => tx.remove(m.id), { origin: "user" })}
                    >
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
