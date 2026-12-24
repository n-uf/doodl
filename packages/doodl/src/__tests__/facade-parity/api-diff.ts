/**
 * API diff of the package entry against a published release's `.d.ts`.
 *
 * One TypeScript program holds the old declaration file and today's entry
 * (`index.ts`, read from source), so their types can be compared with the
 * checker. Reported, per export of the OLD file:
 *
 * - `lost name`: the name is no longer exported, or lost its value meaning
 *   (class, function, const) or its type meaning (interface, alias);
 * - `lost member`: a public property, method or static of a class or
 *   interface is gone;
 * - `narrowed member`: a member that used to be offered or accepted is not any
 *   more:
 *   - a function or method of the library that needs more arguments, takes narrower ones, or
 *     returns something that is not assignable to what it returned;
 *   - by the DIRECTION of the type it is a member of (`TYPE_FLOW`, below: every exported interface and type
 *     alias has a row, and the test fails on an export without one):
 *     - `in` (the caller builds or implements it): a NEW member that is required, an optional member that became
 *       required, a member whose type no longer takes what it took; a function in it is checked the caller's way
 *       (a handler's payload may only narrow, what it must return only widen); a union may not lose a value;
 *     - `out` (the library gives it): a member that became optional, or whose type is wider than it was; a union
 *       may not gain a value;
 *     - `both` (shapes, state, options a caller builds and reads back): either list;
 *   - a type or an exported value that is no longer a type or a value.
 *
 * Additions are never a problem. A change that a human has judged and accepts
 * goes in the allowlist of the test, with a reason. Values of literal-typed
 * constants (`HANDLE_SIZE = 9`) are not API: only their widened type counts.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export interface ApiProblem {
  kind: "lost name" | "lost member" | "narrowed member";
  /** `Name` or `Name.member` */
  at: string;
  detail: string;
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PACKAGE_ROOT = path.resolve(HERE, "../../..");

/**
 * Which way does a value of this type travel between a caller and the library?
 *
 * - `in`: the caller BUILDS it (or writes it: a function, an object it implements) and the library takes it. A
 *   new member that is required, an optional member that became required, or a member that takes less than it
 *   took is a break, because every object a caller already writes stops type-checking. Functions in it are
 *   written by the caller and called by the library, so they are checked in the other direction (a handler's
 *   payload may only narrow, what it must return only widen: `callbackFits`).
 * - `out`: the library GIVES it and the caller reads it. A removed member, a member that became optional, or a
 *   member that gives more than it gave (wider) is a break, because every reader of it stops type-checking.
 * - `both`: the caller builds it AND reads it (a shape passed to `addShape` and read back from `getShapes`):
 *   either rule, so a member must keep its type exactly and nothing new may be required.
 *
 * EVERY exported interface and type alias has a row (the test fails on one without, in the old file or in
 * today's entry), so adding an export forces the question "who builds it?". This is also why a member typed by a
 * NAMED type can be compared by name alone (`compat` calls equal printed names the same): what is inside that
 * named type is checked by its own row, once, by the rule of its own direction, not by its place of use.
 * Classes are compared as classes (the library offers them), and are not in the table.
 */
export type Flow = "in" | "out" | "both";

export const TYPE_FLOW: Readonly<Record<string, Flow>> = {
  // --- what a caller writes or implements, and the library takes
  ActivationAnimationRenderer: "in",
  ActivationAnimationType: "in",
  BatchShapeUpdate: "in",
  BoundsPolicy: "in",
  BuiltinActivationAnimation: "in",
  CanvasBounds: "in",
  CoreDoodlOptions: "in",
  CreateInkBracketShapesOptions: "in",
  DoodlEvents: "in",
  DoodlOptions: "in",
  DrawingController: "in",
  ExtractTextOptions: "in",
  FindTextAccept: "in",
  FindTextOptions: "in",
  HighlightMergeOptions: "in",
  HistoryChangeCallback: "in",
  HistoryDriverOptions: "in",
  InkBracketBounds: "in",
  KeyboardDriverCallbacks: "in",
  KeyboardDriverOptions: "in",
  MouseDriverCallbacks: "in",
  MouseDriverOptions: "in",
  MultiClickController: "in",
  PingOptions: "in",
  PointerDriverCallbacks: "in",
  PointerDriverOptions: "in",
  RenderDriverOptions: "in",
  RenderStateProvider: "in",
  SelectionDriverCallbacks: "in",
  SelectionDriverOptions: "in",
  ShapeModule: "in",
  ShapeUpdate: "in",
  TextSnapMode: "in",
  ToolCursors: "in",
  UnderlineAlign: "in",
  UnderlineBelowRectOptions: "in",
  UnderlineRect: "in",
  // --- what the library gives, and a caller reads
  ActivationAnimationFrame: "out",
  ActiveDrawingState: "out",
  BoundsEnforcementResult: "out",
  BoundsOverflow: "out",
  CoreDoodl: "out",
  DoodlPart: "out", // opaque: a caller only passes it on
  DoodlRuntimeState: "out",
  DrawToolConfig: "out",
  ExtendedKeyboardCommand: "out",
  FindTextResult: "out",
  HistoryState: "out",
  HitTestResult: "out",
  KeyboardCommand: "out",
  PointerPoint: "out",
  SelectionState: "out",
  TextExtractionContext: "out",
  TextMatch: "out",
  TransformState: "out",
  // --- what a caller builds AND reads (shapes and their parts, state, values a caller computes with)
  BlendMode: "both",
  Bounds: "both",
  CanvasDrawTool: "both",
  ControllerAction: "both",
  ControllerContext: "both",
  DrawModifiers: "both",
  DrawShape: "both",
  DrawTool: "both",
  DrawingMetadata: "both",
  DrawingState: "both",
  EllipseShape: "both",
  ExtractedText: "both",
  FreehandPathMode: "both",
  FreehandShape: "both",
  HandlePosition: "both",
  MarkerSettings: "both",
  Point: "both",
  PolygonShape: "both",
  RectShape: "both",
  ShapeBehavior: "both",
  ShapeBehaviorPreset: "both",
  ShapeBehaviorValue: "both",
  ShapeCreationBehavior: "both",
  ShapeCreationMode: "both",
  ShapeOutline: "both",
  ShapeOutlineGlow: "both",
  ShapeOutlineStyle: "both",
  ShapeShadow: "both",
  ShapeStyle: "both",
  ShapeStyleMode: "both",
  Size: "both",
  StrokeAlign: "both",
  TextAlign: "both",
  TextBaseline: "both",
  TextHighlightAnchor: "both",
  TextHighlightShape: "both",
  TextShape: "both",
  TextStyle: "both",
  Transform: "both",
  TransformOrigin: "both",
  TransformType: "both",
};

/** `in` types whose new members are additions: a map of handlers is registered one event at a time. */
const ADDITIVE_IN = new Set(["DoodlEvents"]);

/**
 * The direction of a type that has no row. Only a synthetic API in a self-test gets here (a real export without a
 * row fails the floor check): the old naming rules, so a self-test names its types as the real ones are named.
 */
const flowOfUnlisted = (name: string): Flow =>
  /(Options|Config|Callbacks|Callback|Events|Handler)$/.test(name) ||
  /^(ShapeModule|RenderStateProvider|DrawingController|MultiClickController|ActivationAnimationRenderer|TextExtractor)$/.test(name)
    ? "in"
    : "out";

const flowOf = (name: string): Flow => TYPE_FLOW[name] ?? flowOfUnlisted(name);
const takesIn = (flow: Flow): boolean => flow === "in" || flow === "both";
const givesOut = (flow: Flow): boolean => flow === "out" || flow === "both";

/** How much the last `diffApi` looked at (so a test can tell a real comparison from an empty one) */
export const lastRun = {
  names: 0,
  members: 0,
  /** exported interfaces and aliases (of the old file and of the new entry) by direction */
  classified: { in: 0, out: 0, both: 0 },
  /** exported interfaces and aliases with no row in TYPE_FLOW */
  unclassified: [] as string[],
  /** rows of TYPE_FLOW whose name is exported by neither file */
  stale: [] as string[],
};

/** Compare the exports of `oldFile` (a .d.ts) with those of `newFile` (the entry source). */
export function diffApi(oldFile: string, newFile: string): ApiProblem[] {
  lastRun.names = 0;
  lastRun.members = 0;
  lastRun.classified = { in: 0, out: 0, both: 0 };
  lastRun.unclassified = [];
  lastRun.stale = [];
  const configPath = path.join(PACKAGE_ROOT, "tsconfig.json");
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, PACKAGE_ROOT);
  const program = ts.createProgram([oldFile, newFile], {
    ...parsed.options,
    noEmit: true,
    skipLibCheck: true,
  });
  const checker = program.getTypeChecker();

  const moduleOf = (file: string): ts.Symbol => {
    const sf = program.getSourceFile(file);
    const sym = sf && checker.getSymbolAtLocation(sf);
    if (!sym) throw new Error(`${file} has no exports`);
    return sym;
  };
  const resolve = (s: ts.Symbol): ts.Symbol => (s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s);
  const exportsOf = (file: string): Map<string, ts.Symbol> =>
    new Map(checker.getExportsOfModule(moduleOf(file)).map((s) => [s.getName(), resolve(s)]));

  const oldExports = exportsOf(oldFile);
  const newExports = exportsOf(newFile);
  const problems: ApiProblem[] = [];
  const add = (kind: ApiProblem["kind"], at: string, detail: string): void => {
    // one report per place and kind: a `both` member that broke in each direction is still one finding
    if (problems.some((p) => p.kind === kind && p.at === at)) return;
    problems.push({ kind, at, detail });
  };

  // every exported interface and type alias has a direction (see TYPE_FLOW)
  const isPlainType = (s: ts.Symbol): boolean => (s.flags & ts.SymbolFlags.Type) !== 0 && (s.flags & ts.SymbolFlags.Class) === 0;
  const typeNames = new Set<string>();
  for (const exports of [oldExports, newExports]) {
    for (const [name, s] of exports) if (isPlainType(s)) typeNames.add(name);
  }
  for (const name of [...typeNames].sort()) {
    const flow = TYPE_FLOW[name];
    if (flow) lastRun.classified[flow]++;
    else lastRun.unclassified.push(name);
  }
  lastRun.stale = Object.keys(TYPE_FLOW).filter((name) => !typeNames.has(name));

  const text = (t: ts.Type): string =>
    checker.typeToString(t, undefined, ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope);
  const isPrivate = (s: ts.Symbol): boolean =>
    s.getName().startsWith("_") ||
    (s.declarations ?? []).some(
      (d) => (ts.getCombinedModifierFlags(d as ts.Declaration) & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected)) !== 0
    );
  const isOptional = (s: ts.Symbol): boolean => (s.flags & ts.SymbolFlags.Optional) !== 0;
  const assignable = (from: ts.Type, to: ts.Type): boolean =>
    (checker as unknown as { isTypeAssignableTo(a: ts.Type, b: ts.Type): boolean }).isTypeAssignableTo(from, to);
  /**
   * `from` is usable where `to` is expected. Types that print the same count as the same: a class declared in
   * both files is not assignable to itself when it has private members, and the type parameters of a generic
   * declaration differ between the files. Their members are compared on their own.
   */
  const compat = (from: ts.Type, to: ts.Type): boolean => text(from) === text(to) || assignable(from, to);
  /** The name a type is known by (an alias, a class or an interface), else what it prints as */
  const shortName = (t: ts.Type): string => t.aliasSymbol?.getName() ?? t.symbol?.getName() ?? text(t);
  /** The type of a member, with the `| undefined` of an optional one left out (a .d.ts spells it, a source does not). */
  const memberType = (s: ts.Symbol): ts.Type => {
    const t = checker.getTypeOfSymbol(s);
    return isOptional(s) ? checker.getNonNullableType(t) : t;
  };
  const calls = (t: ts.Type): readonly ts.Signature[] => checker.getSignaturesOfType(t, ts.SignatureKind.Call);

  // --- signatures ---------------------------------------------------------

  const paramIsOptional = (p: ts.Symbol): boolean => {
    const d = p.valueDeclaration as ts.ParameterDeclaration | undefined;
    return (p.flags & ts.SymbolFlags.Optional) !== 0 || !!d?.questionToken || !!d?.initializer || !!d?.dotDotDotToken;
  };
  const paramIsRest = (p: ts.Symbol): boolean => !!(p.valueDeclaration as ts.ParameterDeclaration | undefined)?.dotDotDotToken;
  const paramType = (p: ts.Symbol): ts.Type => {
    const t = checker.getTypeOfSymbol(p);
    return paramIsOptional(p) ? checker.getNonNullableType(t) : t;
  };

  /** Does `n` take every call `o` took, and return something assignable to what `o` returned? */
  function signatureAccepts(n: ts.Signature, o: ts.Signature): boolean {
    const oParams = o.getParameters();
    const nParams = n.getParameters();
    const generic = (o.typeParameters?.length ?? 0) > 0 || (n.typeParameters?.length ?? 0) > 0;
    const ret = (s: ts.Signature): ts.Type => checker.getReturnTypeOfSignature(s);
    if (generic) {
      // Type parameters of the two files are not comparable: the generic signature must read the same.
      return (
        shortName(ret(o)) === shortName(ret(n)) &&
        nParams.length >= oParams.length &&
        oParams.every((p, i) => text(paramType(p)) === text(paramType(nParams[i]!))) &&
        nParams.slice(oParams.length).every(paramIsOptional) &&
        (o.typeParameters?.length ?? 0) === (n.typeParameters?.length ?? 0)
      );
    }
    // The new one must not need more arguments than the old one's callers always gave.
    if (nParams.filter((p) => !paramIsOptional(p)).length > oParams.filter((p) => !paramIsOptional(p)).length) return false;
    const nRest = nParams.some(paramIsRest);
    if (nParams.length < oParams.length && !nRest) return false;
    for (let i = 0; i < oParams.length; i++) {
      const np = nParams[Math.min(i, nParams.length - 1)];
      if (!np) return false;
      // contravariant: whatever the old one took, the new one takes
      if (!compat(paramType(oParams[i]!), paramType(np))) return false;
    }
    const oRet = ret(o);
    // A function that returned nothing may return something now (a caller ignores it)
    if (oRet.flags & ts.TypeFlags.Void) return true;
    return compat(ret(n), oRet);
  }

  function signatureProblems(at: string, oldType: ts.Type, newType: ts.Type, kind: ts.SignatureKind): void {
    const oldSigs = checker.getSignaturesOfType(oldType, kind);
    const newSigs = checker.getSignaturesOfType(newType, kind);
    for (const o of oldSigs) {
      if (newSigs.some((n) => signatureAccepts(n, o))) continue;
      add(
        "narrowed member",
        at,
        `${kind === ts.SignatureKind.Construct ? "constructor" : "call"} ${checker.signatureToString(o)} is not accepted any more; now ${
          newSigs.map((n) => checker.signatureToString(n)).join(" | ") || "(none)"
        }`
      );
    }
  }

  /**
   * A function a CALLER wrote against the old type `o` still fits the new signature `n`: it takes everything the
   * library now hands it (each parameter of `n` is usable as the parameter of `o`), it asks for no more arguments,
   * and what it returns is what `n` expects (a new `void` expects nothing).
   */
  function callbackFits(n: ts.Signature, o: ts.Signature): boolean {
    const oParams = o.getParameters();
    const nParams = n.getParameters();
    if ((o.typeParameters?.length ?? 0) > 0 || (n.typeParameters?.length ?? 0) > 0) {
      return checker.signatureToString(o) === checker.signatureToString(n);
    }
    if (oParams.filter((p) => !paramIsOptional(p)).length > nParams.length) return false;
    for (let i = 0; i < Math.min(oParams.length, nParams.length); i++) {
      if (!compat(paramType(nParams[i]!), paramType(oParams[i]!))) return false;
    }
    const nRet = checker.getReturnTypeOfSignature(n);
    if (nRet.flags & ts.TypeFlags.Void) return true;
    return compat(checker.getReturnTypeOfSignature(o), nRet);
  }

  /** The caller's functions of the old type are still accepted where the new type is expected. */
  function callbackProblems(at: string, oldType: ts.Type, newType: ts.Type): void {
    const newSigs = calls(newType);
    for (const o of calls(oldType)) {
      // `assignable` first: it is exact; the signature check is for what two files cannot share (a class with
      // private members declared in both, an alias that prints the same in both)
      if (assignable(oldType, newType) || newSigs.some((n) => callbackFits(n, o))) continue;
      add(
        "narrowed member",
        at,
        `a function the caller supplies, ${checker.signatureToString(o)}, no longer fits; now ${
          newSigs.map((n) => checker.signatureToString(n)).join(" | ") || "(none)"
        }`
      );
    }
  }

  // --- members --------------------------------------------------------------

  /** Calls of a function type, by the direction its type travels: the caller's functions must still fit (in), the library's must still serve (out) */
  function callProblems(at: string, ot: ts.Type, nt: ts.Type, flow: Flow): void {
    if (takesIn(flow)) callbackProblems(at, ot, nt);
    if (givesOut(flow)) signatureProblems(at, ot, nt, ts.SignatureKind.Call);
  }

  function memberProblems(at: string, o: ts.Symbol, n: ts.Symbol, flow: Flow): void {
    lastRun.members++;
    const ot = memberType(o);
    const nt = memberType(n);
    // a `?` lost or gained: an optional member that became required breaks every object a caller builds; a required
    // one that became optional breaks every reader of it
    if (takesIn(flow) && isOptional(o) && !isOptional(n)) add("narrowed member", at, "a member that was optional is now required");
    if (givesOut(flow) && !isOptional(o) && isOptional(n)) add("narrowed member", at, "a member that was always there is now optional");
    if (calls(ot).length > 0 && calls(nt).length > 0) {
      callProblems(at, ot, nt, flow);
      return;
    }
    if (takesIn(flow) && !compat(ot, nt)) add("narrowed member", at, `no longer takes everything it took: ${text(ot)} -> ${text(nt)}`);
    if (givesOut(flow) && !compat(nt, ot)) add("narrowed member", at, `no longer gives what it gave: ${text(ot)} -> ${text(nt)}`);
  }

  function membersOf(type: ts.Type): Map<string, ts.Symbol> {
    return new Map(checker.getPropertiesOfType(type).filter((p) => !isPrivate(p)).map((p) => [p.getName(), p]));
  }

  function compareMembers(name: string, oldType: ts.Type, newType: ts.Type, flow: Flow): void {
    const have = membersOf(newType);
    const before = membersOf(oldType);
    for (const [member, o] of before) {
      const n = have.get(member);
      if (!n) {
        add("lost member", `${name}.${member}`, "removed");
        continue;
      }
      memberProblems(`${name}.${member}`, o, n, flow);
    }
    if (takesIn(flow) && !ADDITIVE_IN.has(name)) {
      for (const [member, n] of have) {
        if (!before.has(member) && !isOptional(n)) {
          add("narrowed member", `${name}.${member}`, "a new member that is required: every object a caller builds lacks it");
        }
      }
    }
    // a callback type keeps its call signature
    if (calls(oldType).length > 0) callProblems(name, oldType, newType, flow);
  }

  /** A union alias: what a caller passes in is still accepted (in), what the library gives is still what it gave (out). */
  function unionProblems(name: string, ot: ts.Type, nt: ts.Type, flow: Flow, generic: boolean): void {
    // (the type parameter of a generic union is not the same symbol in the two files: its parts compare by what they print)
    const parts = (t: ts.Type): ts.Type[] => ((t.flags & ts.TypeFlags.Union ? (t as ts.UnionType).types : [t]) as ts.Type[]);
    const within = (a: ts.Type, b: ts.Type): boolean =>
      generic ? parts(a).every((x) => parts(b).some((y) => text(x) === text(y) || assignable(x, y))) : assignable(a, b);
    if (takesIn(flow) && !within(ot, nt)) add("narrowed member", name, `a value a caller passed is not accepted any more: ${text(ot)} -> ${text(nt)}`);
    if (givesOut(flow) && !within(nt, ot)) add("narrowed member", name, `a value the library did not give can now come back: ${text(ot)} -> ${text(nt)}`);
  }

  // --- exports ----------------------------------------------------------------

  /** The written-out body of a generic alias or interface, for a comparison that needs no instantiation. */
  const declText = (s: ts.Symbol): string =>
    (s.declarations ?? [])
      .map((d) => d.getText().replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").replace(/\s+/g, " "))
      .join("\n");
  const sameDeclaration = (a: ts.Symbol, b: ts.Symbol): boolean => declText(a).replace(/ {2,}/g, " ") === declText(b).replace(/ {2,}/g, " ");

  for (const [name, o] of oldExports) {
    lastRun.names++;
    const n = newExports.get(name);
    if (!n) {
      add("lost name", name, "no longer exported");
      continue;
    }
    const oValue = (o.flags & ts.SymbolFlags.Value) !== 0;
    const oType = (o.flags & ts.SymbolFlags.Type) !== 0;
    const nValue = (n.flags & ts.SymbolFlags.Value) !== 0;
    const nType = (n.flags & ts.SymbolFlags.Type) !== 0;
    if (oValue && !nValue) add("lost name", name, "is no longer a value (class, function or constant)");
    if (oType && !nType) add("lost name", name, "is no longer a type (interface or alias)");

    if (oType && nType) {
      const ot = checker.getDeclaredTypeOfSymbol(o);
      const nt = checker.getDeclaredTypeOfSymbol(n);
      const generic = !!(ot as ts.InterfaceType).typeParameters?.length || !!ot.aliasTypeArguments?.length;
      // a class is offered by the library: its instance members are read and called
      const flow: Flow = o.flags & ts.SymbolFlags.Class ? "out" : flowOf(name);
      if (ot.flags & ts.TypeFlags.Union) {
        // a union alias (DrawTool, BlendMode ...)
        unionProblems(name, ot, nt, flow, generic);
      } else if (generic && !(o.flags & ts.SymbolFlags.Class) && sameDeclaration(o, n)) {
        // a generic type whose written-out declaration did not change: nothing to compare (its type parameters are
        // not comparable between two files; their names print the same, which `compat` takes as equal)
      } else {
        compareMembers(name, ot, nt, flow);
      }
    }

    if (oValue && nValue) {
      const ov = checker.getTypeOfSymbol(o);
      const nv = checker.getTypeOfSymbol(n);
      if (o.flags & ts.SymbolFlags.Class) {
        signatureProblems(name, ov, nv, ts.SignatureKind.Construct);
        const haveStatics = membersOf(nv);
        for (const [member, ostat] of membersOf(ov)) {
          if (member === "prototype") continue;
          const nstat = haveStatics.get(member);
          if (!nstat) add("lost member", `${name}.${member}`, "removed (static)");
          else memberProblems(`${name}.${member}`, ostat, nstat, "out");
        }
      } else if (calls(ov).length > 0) {
        signatureProblems(name, ov, nv, ts.SignatureKind.Call);
      } else if (!(o.flags & ts.SymbolFlags.Interface)) {
        // a constant: it keeps the shape it had (its literal value is not API)
        const ow = checker.getBaseTypeOfLiteralType(ov);
        const nw = checker.getBaseTypeOfLiteralType(nv);
        if (!assignable(nw, ow)) add("narrowed member", name, `${text(ow)} -> ${text(nw)}`);
      }
    }
  }

  return problems;
}
