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
  { id: "guide", name: "Guide.pdf", path: "/try-doodl-guide.pdf", label: "6 pages", default: true },
  { id: "review", name: "Product review.pdf", path: "/lumen-q3-2026-product-review.pdf", label: "13 pages" },
  // the large-file check; goes away when the handbook sample replaces it
  { id: "agreement", name: "Agreement.pdf", path: "/AtlasFinancialSystems-BlueForgeSoftwareEng-SoftwareDevelopmentAgreement-SAMPLE_XL.pdf", label: "122 pages" },
];

export const DEFAULT_SAMPLE: SamplePdf = SAMPLE_PDFS.find((s) => s.default) ?? SAMPLE_PDFS[0]!;
