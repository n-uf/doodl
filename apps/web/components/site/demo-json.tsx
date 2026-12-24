"use client";

/** Live demo for the drawing JSON format page: the canvas on the left, its live JSON state (serializeState) on the right. */

import { useState, type ReactElement } from "react";
import { DoodlBoard, JsonView } from "./demo-parts";

const EMPTY = '{\n  "format": "doodl.state",\n  "version": 2,\n  "pages": []\n}';

export default function DemoJson(): ReactElement {
  const [json, setJson] = useState(EMPTY);
  return (
    <div className="ds-demo ds-demo--json">
      <DoodlBoard onState={(s) => setJson((prev) => (s && s !== prev ? s : prev))} />
      <section className="ds-demo-side" aria-label="Drawing state as JSON">
        <p className="ds-demo-h">
          State <code>serializeState(doc)</code>
        </p>
        <JsonView json={json} lines={24} label="Drawing state as JSON" />
      </section>
    </div>
  );
}
