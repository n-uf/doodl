/** Sample PDFs in public/ (the list is components/studio/samples.ts). */
const SAMPLE_PDF_FILES = [
  "try-doodl-guide.pdf",
  "lumen-q3-2026-product-review.pdf",
  "n-uf-studio-operations-handbook.pdf",
  "sample-services-agreement.pdf",
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Since Next.js 16.3, `next dev` writes an AGENTS.md into the app when an AI coding agent runs it: keep the repo clean.
  agentRules: false,
  transpilePackages: [
    "@n-uf/doodl",
    "@n-uf/doodl-react",
    "@n-uf/doodl-react-pdf",
    "phone-pocket",
  ],
  // the page of the saved drawings is gone: they are in the studio's sidebar
  async redirects() {
    return [{ source: "/gallery", destination: "/", permanent: true }];
  },
  // Allow iframe embedding from localhost (any port)
  async headers() {
    return [
      // the sample PDFs of the studio are demo files, not pages: keep them out of search results
      ...SAMPLE_PDF_FILES.map((file) => ({ source: `/${file}`, headers: [{ key: "X-Robots-Tag", value: "noindex" }] })),
      // the fonts never change under their name: cache them for a year
      { source: "/fonts/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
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
