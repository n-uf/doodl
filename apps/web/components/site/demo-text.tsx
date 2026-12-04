"use client";

/** Live demo for the React drawing canvas page: a real <Doodl> over a short text, with its toolbar. */

import type { ReactElement } from "react";
import { DoodlBoard } from "./demo-parts";

export default function DemoText(): ReactElement {
  return (
    <div className="ds-demo ds-demo--text">
      <DoodlBoard />
      <p className="ds-demo-cap">
        Draw with the tools above. This is a live <code>{"<Doodl />"}</code> instance.{" "}
        <span className="ds-demo-note">Drawing needs a mouse; touch drawing is not supported in 26.11.1.</span>
      </p>
    </div>
  );
}
