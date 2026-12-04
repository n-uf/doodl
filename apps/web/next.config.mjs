/** Sample PDFs in public/ (the list is components/studio/samples.ts; the older ones go away with the handbook). */
const SAMPLE_PDF_FILES = [
  "try-doodl-guide.pdf",
  "lumen-q3-2026-product-review.pdf",
  "sample.pdf",
  "AtlasFinancialSystems-BlueForgeSoftwareEng-SoftwareDevelopmentAgreement-SAMPLE_XL.pdf",
  "AtlasFinancialSystems-BlueForgeSoftwareEng-SoftwareDevelopmentAgreement-SAMPLE_XS.pdf",
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: [
    "@n-uf/doodl",
    "@n-uf/doodl-react",
    "@n-uf/doodl-react-pdf",
  ],
  // Allow iframe embedding from localhost (any port)
  async headers() {
    return [
      // the sample PDFs of the studio are demo files, not pages: keep them out of search results
      ...SAMPLE_PDF_FILES.map((file) => ({ source: `/${file}`, headers: [{ key: "X-Robots-Tag", value: "noindex" }] })),
      {
        source: "/:path*",
        headers: [
          { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
          {
            key: "Content-Security-Policy",
            value:
              // nazax.com shows the showcase in its in-page panel (and its Cloudflare previews)
              "frame-ancestors 'self' https://nazax.com https://*.nazax-home.pages.dev http://localhost:* http://127.0.0.1:*",
          },
          // Allow Private Network Access (Chrome 94+) for localhost cross-port embedding
          { key: "Access-Control-Allow-Private-Network", value: "true" },
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET, POST, OPTIONS" },
          {
            key: "Access-Control-Allow-Headers",
            value: "Content-Type, Access-Control-Request-Private-Network",
          },
          { key: "Access-Control-Max-Age", value: "86400" },
        ],
      },
    ];
  },
};

export default nextConfig;
