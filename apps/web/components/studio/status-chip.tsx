"use client";

import { Icon } from "./icons";
import { TOOLS, type StudioApi } from "./types";

export function StatusChip({ api, pointer }: { api: StudioApi; pointer: { x: number; y: number } | null }) {
  const isPdf = api.doc === "pdf";
  const single = api.pdf.view === "single";
  const tool = TOOLS.find((t) => t.id === api.tool);
  const zoom = isPdf ? Math.round(api.pdf.scale * 100) : 100;
  return (
    <div className="chip" id="chip" data-vert="">
      <span className="st-tool">
        <u>Tool</u>
        <b id="stTool">{tool?.name ?? "Select"}</b>
        {/* the vertical chip shows the tool's icon instead of its name */}
        <i className="ti" title={tool?.name ?? "Select"}>
          <Icon name={tool?.icon ?? "select"} />
        </i>
      </span>
      <span>
        <b id="stObj">{api.count}</b> <span id="stObjL">{api.count === 1 ? "shape" : "shapes"}</span>
      </span>
      {isPdf && single && (
        <span id="stPageW">
          <u>Page</u>
          <b id="stPage">
            {api.pdf.page}/{api.pdf.pageCount}
          </b>
        </span>
      )}
      {isPdf && !single && (
        <span id="stViewW">
          <u>View</u>
          <b>Scroll</b>
        </span>
      )}
      <span>
        <b id="stZ">{zoom}%</b>
      </span>
      <span>
        x <b id="stX">{pointer ? Math.round(pointer.x) : "–"}</b> y <b id="stY">{pointer ? Math.round(pointer.y) : "–"}</b>
      </span>
    </div>
  );
}
