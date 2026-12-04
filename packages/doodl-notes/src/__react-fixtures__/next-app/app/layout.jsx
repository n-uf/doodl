import { DoodlNotes } from "@n-uf/doodl-notes/react";

export const metadata = { title: "doodl-notes: Next fixture" };

// A server component renders <DoodlNotes /> directly: the entry carries "use client".
export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, font: "16px/1.5 system-ui, sans-serif", color: "#1d2330" }}>
        {children}
        <DoodlNotes />
      </body>
    </html>
  );
}
