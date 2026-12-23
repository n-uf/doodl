"use client";

import { Analytics } from "@vercel/analytics/next";
import { useEffect, useState } from "react";
import { inPreviewFrame } from "@/lib/preview-frame";

/**
 * Vercel Web Analytics (cookieless, no consent banner). It only loads in a production build; the
 * component skips development mode by itself. Every event's URL is sent without its query string,
 * which can carry ids or tokens. This is a client component because the layout is a server component
 * and cannot pass a function (beforeSend) to Analytics, which is a client component.
 * The phone view's framed copy of the site loads none, so a look at the phone is not counted as a visit.
 */
export function WebAnalytics(): React.ReactElement | null {
  const [counted, setCounted] = useState(false);
  useEffect(() => {
    setCounted(!inPreviewFrame()); // eslint-disable-line react-hooks/set-state-in-effect
  }, []);
  if (!counted) return null;
  return (
    <Analytics
      beforeSend={(event) => {
        const url = new URL(event.url);
        url.search = "";
        return { ...event, url: url.toString() };
      }}
    />
  );
}
