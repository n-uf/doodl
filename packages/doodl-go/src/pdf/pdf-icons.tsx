/** The icons of the PDF blocks, drawn on 16 by 16. Stroke, caps and colour are `.dg-icon`'s. */

import React from "react";

const icon = (path: string) =>
  function PdfIcon(): React.ReactElement {
    return (
      <svg className="dg-icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        {/* (the stylesheet may show it larger: the line keeps its width) */}
        <path d={path} vectorEffect="non-scaling-stroke" />
      </svg>
    );
  };

export const PrevIcon = icon("M10 3.5 5.5 8l4.5 4.5");
export const NextIcon = icon("M6 3.5 10.5 8 6 12.5");
export const ScrollViewIcon = icon("M4 1.5v4.5h8V1.5M4 14.5V10h8v4.5");
export const SingleViewIcon = icon("M4 2.5h8v11H4z");
export const MinusIcon = icon("M3.5 8h9");
export const PlusIcon = icon("M3.5 8h9M8 3.5v9");
export const SearchIcon = icon("M11 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M10 10l3.5 3.5");
export const ArrowUpIcon = icon("M8 13V3M4 7l4-4 4 4");
export const ArrowDownIcon = icon("M8 3v10M4 9l4 4 4-4");
export const CloseIcon = icon("m4 4 8 8M12 4l-8 8");
export const OpenFileIcon = icon("M2 12.5v-9h4L7.5 5H14v7.5z");
