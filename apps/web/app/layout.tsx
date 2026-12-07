import type { Metadata } from "next";
import { preload } from "react-dom";
import { StudioProvider } from "@/components/providers";
import { WebAnalytics } from "@/components/web-analytics";
import { OPEN_GRAPH, SHARE_IMAGE, SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from "./site";
import "./globals.css";

// PDF.js styles
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  // No canonical or og:url here: every page sets its own (home, docs, compare), and the 404 carries none.
  openGraph: OPEN_GRAPH,
  twitter: { card: "summary_large_image", title: SITE_TITLE, description: SITE_DESCRIPTION, images: [SHARE_IMAGE.url] },
  // Google wants a square SVG or a PNG whose side is a multiple of 48; /favicon.ico is the root fallback.
  // The icons are the studio's Logo (components/studio/icons.tsx). `?v=2` busts the caches of the earlier amber "d";
  // bump it on any logo change.
  icons: {
    icon: [
      { url: "/favicon.svg?v=2", type: "image/svg+xml" },
      { url: "/favicon.ico?v=2", sizes: "any" },
      { url: "/favicon-96.png?v=2", type: "image/png", sizes: "96x96" },
      { url: "/favicon-192.png?v=2", type: "image/png", sizes: "192x192" },
    ],
    apple: [{ url: "/apple-touch-icon.png?v=2", sizes: "180x180" }],
  },
};

// The site-wide JSON-LD (WebSite, SoftwareSourceCode, Organization) is not here: the home and the (site) layout add it
// (components/site/site-json-ld.tsx), so the 404 and the private pages carry none.
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  // The latin face of JetBrains Mono (the @font-face rules are in globals.css; the file is committed in public/fonts)
  preload("/fonts/jetbrains-mono-latin.woff2", { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased">
        <StudioProvider>{children}</StudioProvider>
        <WebAnalytics />
      </body>
    </html>
  );
}

