/**
 * The sample PDFs of the studio, in the order of the Documents list. Adding a sample is a data change: put the file in
 * `public/`, add a row here (and a `noindex` header for it in next.config.mjs). The default one opens first.
 */
export interface SamplePdf {
  id: string;
  /** name in the Documents list */
  name: string;
  /** path under `public/` */
  path: string;
  /** size label (tooltip) */
  label: string;
  /** the PDF the studio opens with */
  default?: boolean;
}

export const SAMPLE_PDFS: readonly SamplePdf[] = [
  { id: "guide", name: "doodl guide.pdf", path: "/try-doodl-guide.pdf", label: "6 pages", default: true },
  { id: "review", name: "Sample: product review.pdf", path: "/lumen-q3-2026-product-review.pdf", label: "13 pages" },
  // the large-file sample: 120 pages
  { id: "handbook", name: "Sample: operations handbook.pdf", path: "/n-uf-studio-operations-handbook.pdf", label: "120 pages" },
  { id: "agreement", name: "Sample: services agreement.pdf", path: "/sample-services-agreement.pdf", label: "14 pages" },
];

export const DEFAULT_SAMPLE: SamplePdf = SAMPLE_PDFS.find((s) => s.default) ?? SAMPLE_PDFS[0]!;
