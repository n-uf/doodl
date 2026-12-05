import type { Metadata } from "next";
import { JetBrains_Mono } from "next/font/google";
import { StudioProvider } from "@/components/providers";
import { WebAnalytics } from "@/components/web-analytics";
import { OPEN_GRAPH, SHARE_IMAGE, SITE_DESCRIPTION, SITE_TITLE, SITE_URL } from "./site";
import "./globals.css";

/**
 * Self-hosted by next/font (downloaded at build, served from this site): no render-blocking request to Google Fonts.
 * Its @font-face rules are named "JetBrains Mono", which globals.css uses by name (see the note there).
 */
const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
  display: "swap",
  variable: "--font-jetbrains-mono",
});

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
  return (
    <html lang="en" className={jetbrainsMono.variable} suppressHydrationWarning>
      <body className="antialiased">
        <StudioProvider>{children}</StudioProvider>
        <WebAnalytics />
      </body>
    </html>
  );
}

