# Page copy: compare/react-pdf-annotation-libraries

- url: `/compare/react-pdf-annotation-libraries`
- main keyword: react pdf annotation library (second heading: javascript annotation library; third heading: react-pdf-highlighter alternative)
- jsonld: BreadcrumbList, TechArticle (`dateModified` 2026-12-24), FAQPage
- title: React PDF annotation library comparison: 8 options [50]
- description: A React PDF annotation library comparison: react-pdf-highlighter, EmbedPDF, Nutrient, Apryse and doodl by licence, PDF export, shapes and downloads. [148]
- h1: React PDF annotation library comparison

## Intro

A React PDF annotation library draws marks such as highlights, shapes and notes on top of a rendered PDF. The libraries below differ most in their licence, in whether the marks end up inside the PDF file, and in how actively they're maintained. This page puts doodl next to seven alternatives, using each project's own pages as read on 2026-12-04, and says when not to pick doodl. doodl has the fewest weekly downloads in the set.

## Key takeaways

- If you need marks written into the PDF file, doodl is not the tool: it keeps marks as JSON. react-pdf-highlighter-plus says it exports an annotated PDF, and Apryse's docs say WebViewer saves annotations into the file.
- react-pdf-highlighter has the most downloads of the three MIT highlighters (89,204 a week), but its npm `latest` is a release candidate from September 2024.
- The commercial SDKs (Nutrient, Apryse) and EmbedPDF cover far more of a PDF reader than doodl does.
- doodl's own README says its API and JSON are not final and recommends Excalidraw for a stable canvas.

## The comparison

Every row comes from the project's own pages, `checked: 2026-12-04`; doodl's row, except its downloads, was checked again on 2026-12-24, against the packages of 27.1.0. Weekly downloads are npm's figure for 26 November to 2 December 2026 and include CI and mirror installs. "Not stated" means the pages read for this table don't say, not that the answer is no.

| Library | Licence | Writes marks into the PDF file | Shapes | Text highlight | Weekly downloads | Maintenance and API signals | checked |
|---|---|---|---|---|---|---|---|
| doodl (`@n-uf/doodl-react-pdf`) | PolyForm Perimeter 1.0.1 (source-available) | No, marks are JSON | rectangle, ellipse, polygon, line, arrow, freehand, text (27.1.0 README) | Yes (highlight, underline, strikeout, squiggly), on PDF.js text layers and plain HTML | 35 | 27.1.0 on 24 Dec 2026, a new API; README: API and JSON not final | 2026-12-04 (downloads), 2026-12-24 (rest of the row) |
| react-pdf-highlighter | MIT | Not stated | Area (rectangle) highlights and image highlights | Yes | 89,204 | npm `latest` 8.0.0-rc.0 (14 Sep 2024); last GitHub push 22 Nov 2024 | 2026-12-04 |
| react-pdf-highlighter-extended | MIT | Not stated | Rectangular highlights | Yes | 15,339 | 8.1.0 (5 Jul 2024); last GitHub push 22 Nov 2024 | 2026-12-04 |
| react-pdf-highlighter-plus | MIT | Yes: README says "Export your annotated PDF with all highlights embedded" | Rectangles, circles, arrows, freehand, freetext notes, images and signatures | Yes | 3,762 | 1.3.1 (5 Jul 2026); first release Dec 2025 | 2026-12-04 |
| @react-pdf-viewer (`highlight` plugin) | Commercial: the README and LICENSE.md say to buy a licence at react-pdf-viewer.dev (the site did not load on 2026-12-04) | Not stated | Not stated | Yes: the highlight plugin's source opens its highlight target after a text selection | 64,675 (core: 492,214) | Last npm release 3.12.0 (21 Mar 2023); GitHub repository archived by its owner on 25 Mar 2026 | 2026-12-04 |
| EmbedPDF (`@embedpdf/plugin-annotation`) | Apache-2.0 (README) | Not stated | Highlight, underline, strike out, draw, notes, text boxes, callouts, shapes, stamps, comments (README) | Yes (highlight, underline, strike out) | 462,116 | 3.5.0 (1 Dec 2026) | 2026-12-04 |
| Nutrient Web SDK (`@nutrient-sdk/viewer`) | Commercial: annual subscription, free trial, contact sales (vendor page) | Not stated; the page mentions XFDF and Instant JSON import and export | "17+ annotation types" (vendor page, not listed) | Not stated on the product page | 181,188 | 1.27.0 (2 Dec 2026) | 2026-12-04 |
| Apryse WebViewer (`@pdftron/webviewer`) | Commercial: custom pricing through sales, free trial key (vendor pages; the npm package has no licence field) | Yes: docs say "Save the annotations into the PDF file", with flattening | Line, arrow, polyline, rectangle, ellipse, polygon, cloud, freehand ink (docs) | Yes (highlight, underline, squiggly, strikeout) | 491,422 | 12.3.0 (25 Nov 2026) | 2026-12-04 |

## react-pdf-highlighter alternative

If you're looking for a react-pdf-highlighter alternative, start with why you're leaving. Its README lists text and image highlights, popover text and scroll-to-highlight. Its npm `latest` tag points at 8.0.0-rc.0 from September 2024, and the GitHub repository's last push was in November 2024, which is why people look for maintained options.

- Same design, newer code: `react-pdf-highlighter-extended` (15,339 weekly) and `react-pdf-highlighter-plus` (3,762 weekly) are forks. The extended one says its highlight data is viewport-independent. The plus one adds shapes, freehand and PDF export, and is the only MIT library in this table that says it exports an annotated PDF.
- A viewer with annotations built in: EmbedPDF is Apache-2.0 and active, with a long list of annotation types.
- Marks over a react-pdf page, saved as JSON per page: doodl. It adds rectangles, ellipses, polygons, arrows and freehand lines, and underline, strikeout and squiggly next to highlights. A text mark stores its words. It's a much smaller project, and there is no migration tool from react-pdf-highlighter's data format, so plan to convert highlights yourself.

## JavaScript annotation library

If you want a JavaScript annotation library with no framework, the options here differ. doodl's core, `@n-uf/doodl`, has no dependencies and works on a plain canvas element. It also marks the text of an HTML element you give it. Its PDF components need React, `react-pdf` and `pdfjs-dist`, and there is no guide yet for the core with plain PDF.js. The commercial SDKs and EmbedPDF ship as embeddable viewers; check their pages for how they package for your stack.

## When not to choose doodl

- You need the marks written into the PDF file, for example to email a marked-up PDF. Look at react-pdf-highlighter-plus or Apryse WebViewer, which both say they do this.
- You need a full PDF reader with forms, signatures and page tools. doodl draws marks over a page. The reader is `react-pdf`, plus a find bar and zoom controls from `@n-uf/doodl-react-pdf`. The rest is yours to build.
- You need a stable API today. doodl's version numbers are dates, and its README says any release may break things. 27.1.0 did: code written for the releases before it has to be changed.
- You need an OSI-approved licence, or a commercial contract with support. doodl's PolyForm Perimeter terms allow any use except providing a competing product, and it is not an open source licence.
- You need whiteboards, diagrams or an infinite canvas. For a stable drawing canvas, doodl's README recommends Excalidraw.

## When doodl fits

You already render PDFs with `react-pdf`. You want rectangles, ellipses, polygons, arrows and freehand lines next to highlighted, underlined or struck-out text, with the marked words returned to you, and you're happy to keep the marks in your own database as JSON. You accept a young API and pin an exact version.

## How to choose

1. Marks must live inside the PDF file: react-pdf-highlighter-plus or Apryse WebViewer.
2. A full viewer plus annotations, under an open licence: EmbedPDF.
3. Vendor support and a contract: Nutrient or Apryse.
4. Only text and area highlights, and you accept an unmaintained library: react-pdf-highlighter.
5. Shapes and text marks over react-pdf, saved as JSON by page, with the marked words: doodl.

## FAQ

**Q: What is the best React PDF annotation library?**
A (51 words): It depends on the job. For marks written into the PDF file, react-pdf-highlighter-plus says it exports an annotated PDF, and Apryse's docs say WebViewer saves them into the file. For an open-licence viewer with many annotation types, EmbedPDF. For shapes and highlights over a react-pdf page with JSON per page, doodl.

**Q: Is react-pdf-highlighter still maintained?**
A (49 words): Its activity has slowed. The npm `latest` tag is 8.0.0-rc.0, published in September 2024, and the GitHub repository's last push was in November 2024 (checked 4 December 2026). It still has about 89,000 weekly downloads. Forks such as react-pdf-highlighter-extended and react-pdf-highlighter-plus exist if you want a more recent release.

**Q: Which React PDF annotation libraries are free to use?**
A (49 words): react-pdf-highlighter and its extended and plus forks are MIT. EmbedPDF's README says Apache-2.0. doodl is source-available under PolyForm Perimeter 1.0.1: free to use in your own products, but you may not provide a competing product. Nutrient, Apryse and @react-pdf-viewer are commercial. Licence terms change, so read each project's page.

**Q: Which one writes annotations into the PDF file?**
A (51 words): Two say so. react-pdf-highlighter-plus's README says it exports the annotated PDF with highlights embedded, and Apryse's WebViewer docs say it saves annotations into the PDF file and can flatten them. doodl does not write into the PDF. The EmbedPDF, Nutrient and @react-pdf-viewer pages read for this table don't say either way.

**Q: Why would I pick doodl over EmbedPDF?**
A (53 words): EmbedPDF is a complete viewer with a long annotation list and far more weekly downloads (462,116 for its annotation plugin against 35). doodl only draws marks over a react-pdf page and returns the words you marked. If you already have the viewer, doodl is less to adopt, and its API is less settled.

## CTA

If doodl fits, install the PDF packages and pin the version. The API is not final.

```bash
pnpm add @n-uf/doodl-react-pdf@27.1.0 @n-uf/doodl@27.1.0 @n-uf/doodl-react@27.1.0 react-pdf@11.1.0 pdfjs-dist@6.5.438
```

## Sources

doodl: the README, CHANGELOG and type definitions of the 27.1.0 packages, read on 2026-12-24. All others read on 2026-12-04: the npm pages and registry entries and the GitHub READMEs of each project listed above; the `@react-pdf-viewer` LICENSE.md and highlight plugin source on GitHub; `embedpdf.com`; `nutrient.io/sdk/web`; `apryse.com/products/webviewer`, `apryse.com/pricing` and `docs.apryse.com/web/guides/annotation`; npm download counts from `api.npmjs.org` for 2026-11-26 to 2026-12-02.

## Related

- [Annotate a PDF in React](/docs/react-pdf-annotation)
- [Highlight text in a PDF in React](/docs/react-pdf-highlight-text)
- [doodl documentation](/docs)

updated: 2026-12-24
