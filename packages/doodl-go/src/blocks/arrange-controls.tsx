"use client";

import { useDocument } from "@n-uf/doodl-react";
import type { ReactElement } from "react";
import { guardAriaDisabled } from "../headless/shortcuts";
import { useStudioContext } from "../headless/studio-controller";
import type { ArrangeAction, StudioController } from "../headless/types";
import { ArrangeBackIcon, ArrangeBackwardIcon, ArrangeForwardIcon, ArrangeFrontIcon, RotateCcwIcon, RotateCwIcon, type IconProps } from "./icons";

export interface ArrangeControlsProps {
  /** Left out: that of the `<StudioProvider>` above, unless there is an `onArrange`. */
  readonly controller?: Pick<StudioController, "doc" | "arrange">;
  /** In place of the controller's own `arrange`. */
  readonly onArrange?: (action: ArrangeAction) => void;
  /** Default: nothing is selected. A read-only document disables them in any case. */
  readonly disabled?: boolean;
  readonly className?: string;
}

const ACTIONS: readonly { readonly action: ArrangeAction; readonly label: string; readonly Icon: (props: IconProps) => ReactElement }[] = [
  { action: "bringToFront", label: "Bring to front", Icon: ArrangeFrontIcon },
  { action: "bringForward", label: "Bring forward", Icon: ArrangeForwardIcon },
  { action: "sendBackward", label: "Send backward", Icon: ArrangeBackwardIcon },
  { action: "sendToBack", label: "Send to back", Icon: ArrangeBackIcon },
  { action: "rotateLeft", label: "Rotate left", Icon: RotateCcwIcon },
  { action: "rotateRight", label: "Rotate right", Icon: RotateCwIcon },
];

type BoundProps = ArrangeControlsProps & Required<Pick<ArrangeControlsProps, "controller">>;

function ArrangeButtons({ onArrange, disabled = false, className }: Omit<ArrangeControlsProps, "controller">): ReactElement {
  return (
    <div className={className ? `dg-arrange ${className}` : "dg-arrange"} role="group" aria-label="Arrange">
      {ACTIONS.map(({ action, label, Icon }) => (
        <button
          key={action}
          type="button"
          className="dg-btn dg-btn-icon"
          aria-label={label}
          title={label}
          aria-disabled={disabled ? "true" : undefined}
          onClick={guardAriaDisabled(() => onArrange?.(action))}
        >
          <Icon />
        </button>
      ))}
    </div>
  );
}

function BoundArrangeControls({ controller, onArrange = controller.arrange, disabled, className }: BoundProps): ReactElement {
  const { readOnly, selection } = useDocument(controller.doc);
  return <ArrangeButtons onArrange={onArrange} disabled={readOnly || (disabled ?? !selection.ids.length)} className={className} />;
}

function ContextArrangeControls(props: ArrangeControlsProps): ReactElement {
  return <BoundArrangeControls {...props} controller={useStudioContext()} />;
}

/** Order and quarter turns of the selected marks. */
export function ArrangeControls({ controller, ...props }: ArrangeControlsProps): ReactElement {
  if (controller) return <BoundArrangeControls controller={controller} {...props} />;
  return props.onArrange ? <ArrangeButtons {...props} /> : <ContextArrangeControls {...props} />;
}
