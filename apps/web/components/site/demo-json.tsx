"use client";

/** Live demo for the drawing JSON format page: the canvas on the left, its live JSON state (exportJSON) on the right. */

import { useState, type ReactElement } from "react";
import { DoodlBoard, JsonView } from "./demo-parts";

const EMPTY = '{\n  "version": 1,\n  "shapes": []\n}';

export default function DemoJson(): ReactElement {
  const [json, setJson] = useState(EMPTY);
  return (
    <div className="ds-demo ds-demo--json">
      <DoodlBoard onState={(s) => setJson((prev) => (s && s !== prev ? s : prev))} />
      <section className="ds-demo-side" aria-label="Drawing state as JSON">
        <h4 className="ds-demo-h">
          State <code>exportJSON()</code>
        </h4>
        <JsonView json={json} lines={24} label="Drawing state as JSON" />
      </section>
    </div>
  );
}
