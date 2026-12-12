/**
 * The geometry classes jsdom lacks, as much of them as the drivers use: `DOMMatrix` (2D, from
 * a computed `transform`) and `DOMQuad`. For `vi.stubGlobal`.
 */

type Point = Pick<DOMPoint, "x" | "y">;
type Six = [a: number, b: number, c: number, d: number, e: number, f: number];

export class FakeMatrix {
  six: Six = [1, 0, 0, 1, 0, 0];
  constructor(transform = "") {
    const inside = /^matrix\((.*)\)$/.exec(transform)?.[1];
    if (inside) this.six = inside.split(",").map(Number) as Six;
  }
  get a(): number {
    return this.six[0];
  }
  get b(): number {
    return this.six[1];
  }
  multiplySelf({ six: [g, h, i, j, k, l] }: FakeMatrix): this {
    const [a, b, c, d, e, f] = this.six;
    this.six = [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
    return this;
  }
  rotateFromVectorSelf(x: number, y: number): this {
    const angle = Math.atan2(y, x);
    const turn = new FakeMatrix();
    turn.six = [Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0];
    return this.multiplySelf(turn);
  }
  inverse(): FakeMatrix {
    const [a, b, c, d, e, f] = this.six;
    const inverse = new FakeMatrix();
    inverse.six = [d, -b, -c, a, c * f - d * e, b * e - a * f].map((n) => n / (a * d - b * c)) as Six;
    return inverse;
  }
  transformPoint({ x, y }: Point): Point {
    const [a, b, c, d, e, f] = this.six;
    return { x: a * x + c * y + e, y: b * x + d * y + f };
  }
}

export class FakeQuad {
  private readonly points: Point[];
  constructor(...points: Point[]) {
    this.points = points;
  }
  getBounds(): DOMRect {
    const xs = this.points.map((p) => p.x);
    const ys = this.points.map((p) => p.y);
    const [left, top] = [Math.min(...xs), Math.min(...ys)];
    return new DOMRect(left, top, Math.max(...xs) - left, Math.max(...ys) - top);
  }
}
