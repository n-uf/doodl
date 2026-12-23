import React from "react";
import { HOME_VIEWPORT, HomeStudio } from "@/components/site/home-studio";

export const viewport = HOME_VIEWPORT;

/** `/phone`: the home page with the phone view on in a wide window (components/studio/use-phone-view.ts). Its head: layout.tsx. */
export default function PhonePage(): React.ReactElement {
  return <HomeStudio />;
}
