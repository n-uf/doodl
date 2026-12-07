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
 *   - a function or method that needs more arguments, takes narrower ones, or
 *     returns something that is not assignable to what it returned;
 *   - in an options, config or callbacks type (what a caller PASSES IN): an
 *     option that became required, or whose type no longer takes everything it
 *     took;
 *   - in every other type (what a caller READS): a member that became
 *     optional, or whose type no longer is assignable to what it was;
 *   - a function the CALLER supplies (a function member of an options, config or callbacks type, a
 *     `DoodlEvents` handler, a `...Callback` type) in the other direction: a function written against the old
 *     type must still fit the new one, so a handler's payload may only narrow and what it must return only widen;
 *   - in an options, config or callbacks type, or a type a caller implements (`ShapeModule`,
 *     `RenderStateProvider`, `DrawingController`, ...): a NEW member that is required (an optional one is
 *     an addition), and the methods of a type a caller implements are checked in the caller-supplied direction;
 *   - a union alias (`DrawTool`, `BlendMode`, ...) that lost a member;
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

/** Interfaces and aliases that a caller PASSES IN (options, configuration, callbacks). */
const INPUT_ROLE = /(Options|Config|Callbacks)$/;

/**
 * Types whose function members (or whose own call signature) are written by the CALLER and called by the library:
 * the members of an options, config or callbacks type, every `DoodlEvents` handler, `HistoryChangeCallback`.
 * For these the direction of a function is the reverse of a function the library offers: what the library hands
 * the caller's function may only get narrower, and what it expects back only wider (see `callbackFits`).
 */
const CALLER_SUPPLIED_NAME = /(Options|Config|Callbacks|Callback|Events|Handler)$/;

/**
 * Types a caller IMPLEMENTS and hands to the library (what `registerShape`, `registerActivationAnimation`,
 * `createRenderDriver` and a custom tool's controller take). The library calls their methods, so they are
 * checked like caller-supplied functions, and a new required member breaks every implementation.
 * Classes a caller extends (`BaseController`) are not in the list: they are compared as classes.
 */
const CALLER_IMPLEMENTED = /^(ShapeModule|RenderStateProvider|DrawingController|MultiClickController|ActivationAnimationRenderer|TextExtractor)$/;

/** Does the caller write the functions of this type? */
const isCallerSupplied = (name: string): boolean => CALLER_SUPPLIED_NAME.test(name) || CALLER_IMPLEMENTED.test(name);

/**
 * Is this an object the caller fills in (options, config, callbacks) or implements? A member it lacks cannot be
 * REQUIRED by a new version: every existing caller's object would stop type-checking. (A `...Events` map is not
 * one: handlers are given one event at a time.)
 */
const isCallerFilled = (name: string): boolean => INPUT_ROLE.test(name) || CALLER_IMPLEMENTED.test(name);

/** How much the last `diffApi` looked at (so a test can tell a real comparison from an empty one) */
export const lastRun = { names: 0, members: 0 };

/** Compare the exports of `oldFile` (a .d.ts) with those of `newFile` (the entry source). */
export function diffApi(oldFile: string, newFile: string): ApiProblem[] {
  lastRun.names = 0;
  lastRun.members = 0;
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
    problems.push({ kind, at, detail });
  };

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

  function memberProblems(at: string, o: ts.Symbol, n: ts.Symbol, inputRole: boolean, callerSupplies = false): void {
    lastRun.members++;
    const ot = memberType(o);
    const nt = memberType(n);
    if (calls(ot).length > 0 && calls(nt).length > 0) {
      // (a function member can lose or gain its `?` too: an optional one that became required breaks every caller's
      // object; a required one that became optional breaks every caller's call)
      if (inputRole && isOptional(o) && !isOptional(n)) add("narrowed member", at, "an option that was optional is now required");
      if (!inputRole && !isOptional(o) && isOptional(n)) add("narrowed member", at, "a member that was always there is now optional");
      if (callerSupplies) callbackProblems(at, ot, nt);
      else signatureProblems(at, ot, nt, ts.SignatureKind.Call);
      return;
    }
    if (inputRole) {
      if (isOptional(o) && !isOptional(n)) add("narrowed member", at, "an option that was optional is now required");
      else if (!compat(ot, nt)) add("narrowed member", at, `no longer takes everything it took: ${text(ot)} -> ${text(nt)}`);
      return;
    }
    if (!isOptional(o) && isOptional(n)) add("narrowed member", at, "a member that was always there is now optional");
    else if (!compat(nt, ot)) add("narrowed member", at, `no longer gives what it gave: ${text(ot)} -> ${text(nt)}`);
  }

  function membersOf(type: ts.Type): Map<string, ts.Symbol> {
    return new Map(checker.getPropertiesOfType(type).filter((p) => !isPrivate(p)).map((p) => [p.getName(), p]));
  }

  function compareMembers(name: string, oldType: ts.Type, newType: ts.Type, inputRole: boolean): void {
    const callerSupplies = isCallerSupplied(name);
    const have = membersOf(newType);
    const before = membersOf(oldType);
    for (const [member, o] of before) {
      const n = have.get(member);
      if (!n) {
        add("lost member", `${name}.${member}`, "removed");
        continue;
      }
      memberProblems(`${name}.${member}`, o, n, inputRole, callerSupplies);
    }
    if (isCallerFilled(name)) {
      for (const [member, n] of have) {
        if (!before.has(member) && !isOptional(n)) {
          add("narrowed member", `${name}.${member}`, "a new member that is required: every object a caller already has lacks it");
        }
      }
    }
    // a callback type keeps its call signature: for one the caller writes, the caller's functions must still fit
    if (callerSupplies) callbackProblems(name, oldType, newType);
    else signatureProblems(name, oldType, newType, ts.SignatureKind.Call);
  }

  // --- exports ----------------------------------------------------------------

  /** The written-out body of a generic alias or interface, for a comparison that needs no instantiation. */
  const declText = (s: ts.Symbol): string =>
    (s.declarations ?? [])
      .map((d) => d.getText().replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "").replace(/\s+/g, " "))
      .join("\n");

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
      if (ot.flags & ts.TypeFlags.Union && !generic) {
        // a union alias (DrawTool, BlendMode ...): every old member is still in it
        if (!assignable(ot, nt)) add("narrowed member", name, `lost a member: ${text(ot)} -> ${text(nt)}`);
      } else if (generic && CALLER_IMPLEMENTED.test(name)) {
        // a generic type a caller implements (ShapeModule<T>, TextExtractor<T>): the type parameter prints as the same
        // name in both files, so its members compare by what a caller's implementation still has to be
        if (declText(o).replace(/ {2,}/g, " ") !== declText(n).replace(/ {2,}/g, " ")) compareMembers(name, ot, nt, true);
      } else if (generic && !(o.flags & ts.SymbolFlags.Class)) {
        // a generic type: type parameters of the two files do not compare; the written-out declaration must read the same
        if (declText(o).replace(/ {2,}/g, " ") !== declText(n).replace(/ {2,}/g, " ")) {
          const ok = compareGenericMembers(name, ot, nt);
          if (!ok) add("narrowed member", name, "generic declaration changed (review it)");
        }
      } else if (!(ot.flags & ts.TypeFlags.Union)) {
        compareMembers(name, ot, nt, isCallerFilled(name));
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
          else memberProblems(`${name}.${member}`, ostat, nstat, false);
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

  /** Members of a generic interface or alias, compared by the printed type of each (type parameters print by name). */
  function compareGenericMembers(name: string, ot: ts.Type, nt: ts.Type): boolean {
    const have = membersOf(nt);
    const before = problems.length;
    for (const [member, o] of membersOf(ot)) {
      const n = have.get(member);
      if (!n) {
        add("lost member", `${name}.${member}`, "removed");
        continue;
      }
      if (text(memberType(o)) !== text(memberType(n)) || isOptional(o) !== isOptional(n)) {
        // an added optional parameter on a function member is the one change that is safe
        const oc = calls(memberType(o));
        const nc = calls(memberType(n));
        const safe = oc.length === 1 && nc.length === 1 && addedOnlyOptionalParams(oc[0]!, nc[0]!);
        if (!safe) add("narrowed member", `${name}.${member}`, `${text(memberType(o))} -> ${text(memberType(n))}`);
      }
    }
    return problems.length === before;
  }

  function addedOnlyOptionalParams(o: ts.Signature, n: ts.Signature): boolean {
    const op = o.getParameters();
    const np = n.getParameters();
    if (np.length < op.length) return false;
    if (!op.every((p, i) => text(paramType(p)) === text(paramType(np[i]!)) && paramIsOptional(p) === paramIsOptional(np[i]!))) return false;
    if (!np.slice(op.length).every(paramIsOptional)) return false;
    return text(checker.getReturnTypeOfSignature(o)) === text(checker.getReturnTypeOfSignature(n));
  }

  return problems;
}
