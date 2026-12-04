/**
 * Text Controller
 *
 * Handles text placement - click to place text at position.
 * Opens an inline editor or uses a prompt for text input.
 */

import type { Point } from "../../types/geometry";
import type { DrawModifiers } from "../../types/input";
import type { ShapeStyle } from "../../types/style";
import {
  NO_ACTION,
  type ControllerAction,
  type ControllerContext,
  type DrawingController,
} from "../common/controllers";
import type { DrawShape } from "../common/registry";
import { generateShapeId } from "../common/registry";
import {
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SIZE,
  DEFAULT_TEXT_STYLE,
  DEFAULT_TEXT_TOOL_STYLE,
  type TextShape,
  type TextStyle,
} from "./types";

/**
 * Text controller configuration
 */
export interface TextControllerOptions {
  /** Default font size (used when `getTextStyle` is not given) */
  fontSize?: number;
  /** Default font family (used when `getTextStyle` is not given) */
  fontFamily?: string;
  /**
   * Read the text style for new text each time text is placed. The Doodl
   * instance passes its own, so `setTextStyle` reaches the next text.
   */
  getTextStyle?: () => TextStyle;
  /** Callback to get text content (e.g., prompt or modal) */
  getText?: (position: Point) => string | null;
}

/**
 * Text controller state
 */
interface TextState {
  clickPoint: Point | null;
  style: ShapeStyle | null;
}

/**
 * Text controller - handles text placement
 */
export class TextController implements DrawingController<DrawShape> {
  private _state: TextState = {
    clickPoint: null,
    style: null,
  };

  private _options: Required<Omit<TextControllerOptions, "getTextStyle">>;
  private _getTextStyle: (() => TextStyle) | undefined;

  constructor(options: TextControllerOptions = {}) {
    this._options = {
      fontSize: options.fontSize ?? DEFAULT_FONT_SIZE,
      fontFamily: options.fontFamily ?? DEFAULT_FONT_FAMILY,
      getText: options.getText ?? this._defaultGetText.bind(this),
    };
    this._getTextStyle = options.getTextStyle;
  }

  /** The text style for the next text: the instance's, else the defaults */
  private _textStyle(): TextStyle {
    return (
      this._getTextStyle?.() ?? {
        ...DEFAULT_TEXT_TOOL_STYLE,
        fontSize: this._options.fontSize,
        fontFamily: this._options.fontFamily,
      }
    );
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Parameter prefixed with _ is intentionally unused
  private _defaultGetText(_position: Point): string | null {
    // Default: use browser prompt
    const text = prompt("Enter text:");
    return text?.trim() || null;
  }

  /* eslint-disable @typescript-eslint/no-unused-vars */ // Parameters prefixed with _ are intentionally unused
  onStart(
    point: Point,
    style: ShapeStyle,
    _modifiers: DrawModifiers,
    _context: ControllerContext<DrawShape>
  ): ControllerAction<DrawShape> {
    this._state.clickPoint = { ...point };
    // New text starts from the text defaults (no stroke, so the drawing
    // stroke never outlines it). Its colour is the text style's, else the
    // drawing fill; it is opaque unless the text style says otherwise.
    const textStyle = this._textStyle();
    const drawingFill =
      style.fill && style.fill !== "none" ? style.fill : DEFAULT_TEXT_STYLE.fill;
    this._state.style = {
      ...DEFAULT_TEXT_STYLE,
      fill: textStyle.color ?? drawingFill,
      fillOpacity: textStyle.opacity,
    };

    // Get text content (sync only for simplicity)
    const result = this._options.getText(point);

    // Handle sync text input
    if (typeof result === "string" && result.length > 0) {
      return this._createTextShape(result);
    }

    this.reset();
    return NO_ACTION;
  }
  /* eslint-enable @typescript-eslint/no-unused-vars */

  /* eslint-disable @typescript-eslint/no-unused-vars */ // Parameters prefixed with _ are intentionally unused
  onMove(
    _point: Point,
    _modifiers: DrawModifiers
  ): ControllerAction<DrawShape> {
    // Text doesn't use drag
    return NO_ACTION;
  }
  /* eslint-enable @typescript-eslint/no-unused-vars */

  onEnd(): ControllerAction<DrawShape> {
    this.reset();
    return NO_ACTION;
  }

  onCancel(): void {
    this.reset();
  }

  reset(): void {
    this._state = {
      clickPoint: null,
      style: null,
    };
  }

  private _createTextShape(text: string): ControllerAction<DrawShape> {
    if (!this._state.clickPoint || !this._state.style) {
      this.reset();
      return NO_ACTION;
    }

    const textStyle = this._textStyle();
    const shape: TextShape = {
      id: generateShapeId(),
      type: "text",
      text,
      x: this._state.clickPoint.x,
      y: this._state.clickPoint.y,
      fontSize: textStyle.fontSize,
      fontFamily: textStyle.fontFamily,
      // "normal" is the shape's default, so it is left out: a shape made with
      // the default text style is the same as before this option existed.
      fontWeight:
        textStyle.fontWeight === "normal" ? undefined : textStyle.fontWeight,
      fontStyle:
        textStyle.fontStyle === "normal" ? undefined : textStyle.fontStyle,
      textAlign: textStyle.textAlign,
      textBaseline: "top",
      style: { ...this._state.style },
    };

    this.reset();

    return {
      addShape: shape,
      setSelection: [shape.id],
    };
  }

  /**
   * Set font size
   */
  setFontSize(size: number): void {
    this._options.fontSize = size;
  }

  /**
   * Set font family
   */
  setFontFamily(family: string): void {
    this._options.fontFamily = family;
  }

  /**
   * Get current font size
   */
  getFontSize(): number {
    return this._options.fontSize;
  }

  /**
   * Get current font family
   */
  getFontFamily(): string {
    return this._options.fontFamily;
  }
}

/**
 * Create a new text controller
 */
export function createTextController(
  options?: TextControllerOptions
): TextController {
  return new TextController(options);
}
