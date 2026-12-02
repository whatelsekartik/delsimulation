/**
 * boolexpr.ts — Boolean expression parser, evaluator and gate-level builder.
 *
 * Accepted syntax (case-insensitive, single-letter variables):
 *   OR   :  +  |  ∨  OR
 *   XOR  :  ^  ⊕  XOR
 *   AND  :  ·  *  &  .  ∧  AND  or plain juxtaposition (AB means A·B)
 *   NOT  :  prefix ~ ! ¬ NOT  or postfix '  ’  ′
 *   constants 0 / 1, parentheses, optional "F =" on the left.
 * Precedence: NOT > AND > XOR > OR.
 *
 * Used to verify AI-generated or hand-derived expressions against a golden
 * truth table, and to turn an expression into wired gates on the canvas.
 */
import { COMPONENTS, defaultParams } from "./components";
import { uid, type Circuit, type CompInstance, type Wire } from "./circuit";
import { findInput, findOutput } from "./grading";

export type Ast =
  | { t: "var"; name: string }
  | { t: "const"; v: 0 | 1 }
  | { t: "not"; a: Ast }
  | { t: "and" | "or" | "xor"; args: Ast[] };

type Tok = { k: "var"; v: string } | { k: "const"; v: 0 | 1 } | { k: "op"; v: "or" | "and" | "xor" | "not" | "post" | "(" | ")" };

export interface ParsedExpr {
  ast: Ast;
  vars: string[];
  lhs?: string;
  text: string;
}

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[A-Za-z]/.test(ch)) {
      let j = i;
      while (j < src.length && /[A-Za-z]/.test(src[j])) j++;
      const word = src.slice(i, j).toUpperCase();
      i = j;
      if (word === "AND") out.push({ k: "op", v: "and" });
      else if (word === "OR") out.push({ k: "op", v: "or" });
      else if (word === "XOR") out.push({ k: "op", v: "xor" });
      else if (word === "NOT") out.push({ k: "op", v: "not" });
      else for (const c of word) out.push({ k: "var", v: c });
      continue;
    }
    i++;
    if (ch === "0" || ch === "1") out.push({ k: "const", v: ch === "1" ? 1 : 0 });
    else if ("+|∨".includes(ch)) out.push({ k: "op", v: "or" });
    else if ("·*&.∧×⋅".includes(ch)) out.push({ k: "op", v: "and" });
    else if ("^⊕".includes(ch)) out.push({ k: "op", v: "xor" });
    else if ("~!¬".includes(ch)) out.push({ k: "op", v: "not" });
    else if ("'’′`".includes(ch)) out.push({ k: "op", v: "post" });
    else if (ch === "(" || ch === "[") out.push({ k: "op", v: "(" });
    else if (ch === ")" || ch === "]") out.push({ k: "op", v: ")" });
    else throw new Error(`Unexpected character “${ch}”`);
  }
  return out;
}

function parseTokens(toks: Tok[]): Ast {
  let pos = 0;
  const peek = () => toks[pos];
  const isOp = (v: string) => peek()?.k === "op" && (peek() as { v: string }).v === v;

  const startsUnary = () => {
    const t = peek();
    if (!t) return false;
    if (t.k === "var" || t.k === "const") return true;
    return t.v === "(" || t.v === "not";
  };

  const flat = (t: "and" | "or" | "xor", args: Ast[]): Ast => (args.length === 1 ? args[0] : { t, args });

  function parseOr(): Ast {
    const args = [parseXor()];
    while (isOp("or")) {
      pos++;
      args.push(parseXor());
    }
    return flat("or", args);
  }
  function parseXor(): Ast {
    const args = [parseAnd()];
    while (isOp("xor")) {
      pos++;
      args.push(parseAnd());
    }
    return flat("xor", args);
  }
  function parseAnd(): Ast {
    const args = [parseUnary()];
    for (;;) {
      if (isOp("and")) {
        pos++;
        args.push(parseUnary());
      } else if (startsUnary()) {
        args.push(parseUnary());
      } else break;
    }
    return flat("and", args);
  }
  function parseUnary(): Ast {
    if (isOp("not")) {
      pos++;
      return { t: "not", a: parseUnary() };
    }
    let node = parsePrimary();
    while (isOp("post")) {
      pos++;
      node = { t: "not", a: node };
    }
    return node;
  }
  function parsePrimary(): Ast {
    const t = peek();
    if (!t) throw new Error("Expression ended unexpectedly");
    if (t.k === "var") {
      pos++;
      return { t: "var", name: t.v };
    }
    if (t.k === "const") {
      pos++;
      return { t: "const", v: t.v };
    }
    if (t.v === "(") {
      pos++;
      const e = parseOr();
      if (!isOp(")")) throw new Error("Missing closing parenthesis");
      pos++;
      return e;
    }
    throw new Error(`Unexpected “${t.v === "post" ? "'" : t.v}”`);
  }

  if (!toks.length) throw new Error("Type an expression, e.g. A·B + A'·C");
  const ast = parseOr();
  if (pos < toks.length) {
    const t = toks[pos];
    throw new Error(`Unexpected “${t.k === "op" ? (t.v === "post" ? "'" : t.v) : t.v}” at the end`);
  }
  return ast;
}

function collectVars(ast: Ast, set: Set<string>) {
  if (ast.t === "var") set.add(ast.name);
  else if (ast.t === "not") collectVars(ast.a, set);
  else if (ast.t !== "const") ast.args.forEach((a) => collectVars(a, set));
}

export function parseExpression(src: string): ParsedExpr | { error: string } {
  try {
    let body = src;
    let lhs: string | undefined;
    const m = /^\s*([A-Za-z_][\w]*)\s*(?:\([^)]*\))?\s*=\s*/.exec(src);
    if (m) {
      lhs = m[1];
      body = src.slice(m[0].length);
    }
    const ast = parseTokens(tokenize(body));
    const set = new Set<string>();
    collectVars(ast, set);
    return { ast, vars: [...set].sort(), lhs, text: toText(ast) };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export function evaluate(ast: Ast, env: Record<string, number>): 0 | 1 {
  switch (ast.t) {
    case "var":
      return env[ast.name] ? 1 : 0;
    case "const":
      return ast.v;
    case "not":
      return evaluate(ast.a, env) ? 0 : 1;
    case "and":
      return ast.args.every((a) => evaluate(a, env)) ? 1 : 0;
    case "or":
      return ast.args.some((a) => evaluate(a, env)) ? 1 : 0;
    case "xor":
      return (ast.args.reduce((acc, a) => acc + evaluate(a, env), 0) % 2) as 0 | 1;
  }
}

/** Output column for all 2^n combinations, vars[0] = MSB. */
export function truthColumn(ast: Ast, vars: string[]): (0 | 1)[] {
  const rows: (0 | 1)[] = [];
  for (let m = 0; m < 1 << vars.length; m++) {
    const env: Record<string, number> = {};
    vars.forEach((v, idx) => (env[v] = (m >> (vars.length - 1 - idx)) & 1));
    rows.push(evaluate(ast, env));
  }
  return rows;
}

const PREC: Record<Ast["t"], number> = { or: 1, xor: 2, and: 3, not: 4, var: 5, const: 5 };

export function toText(ast: Ast, parent = 0): string {
  let s: string;
  switch (ast.t) {
    case "var":
      return ast.name;
    case "const":
      return String(ast.v);
    case "not":
      return ast.a.t === "var" || ast.a.t === "const" ? `${toText(ast.a)}'` : `(${toText(ast.a)})'`;
    case "and":
      s = ast.args.map((a) => toText(a, PREC.and)).join("·");
      break;
    case "or":
      s = ast.args.map((a) => toText(a, PREC.or)).join(" + ");
      break;
    case "xor":
      s = ast.args.map((a) => toText(a, PREC.xor)).join(" ⊕ ");
      break;
  }
  return PREC[ast.t] < parent ? `(${s})` : s;
}

/** Split n-ary nodes wider than the 8-input gate limit into a tree. */
function limitFanIn(ast: Ast): Ast {
  if (ast.t === "not") return { t: "not", a: limitFanIn(ast.a) };
  if (ast.t === "var" || ast.t === "const") return ast;
  let args = ast.args.map(limitFanIn);
  while (args.length > 8) {
    const grouped: Ast[] = [];
    for (let i = 0; i < args.length; i += 8) {
      const chunk = args.slice(i, i + 8);
      grouped.push(chunk.length === 1 ? chunk[0] : { t: ast.t, args: chunk });
    }
    args = grouped;
  }
  return { t: ast.t, args };
}

type P = [string, string];

interface Emitter {
  comps: CompInstance[];
  wires: Wire[];
  varSrc: Record<string, P>;
  memo: Map<string, { p: P; col: number }>;
  rows: number[];
  baseX: number;
  baseY: number;
}

function place(e: Emitter, type: string, col: number, params: Record<string, number | string | boolean> = {}): string {
  const def = COMPONENTS[type];
  const id = uid("x");
  const row = e.rows[col] ?? 0;
  e.rows[col] = row + 1;
  e.comps.push({ id, type, x: e.baseX + (col - 1) * 130, y: e.baseY + row * 80, rot: 0, params: { ...defaultParams(def), ...params } });
  return id;
}

function emit(e: Emitter, node: Ast): { p: P; col: number } {
  const key = toText(node);
  const hit = e.memo.get(key);
  if (hit) return hit;
  let res: { p: P; col: number };
  if (node.t === "var") {
    const src = e.varSrc[node.name];
    if (!src) throw new Error(`No input switch labelled ${node.name}`);
    res = { p: src, col: 0 };
  } else if (node.t === "const") {
    res = { p: [place(e, "constant", 1, { value: node.v }), "q"], col: 1 };
  } else if (node.t === "not") {
    const child = emit(e, node.a);
    const col = child.col + 1;
    const id = place(e, "not", col);
    e.wires.push({ id: uid("w"), from: { comp: child.p[0], pin: child.p[1] }, to: { comp: id, pin: "i0" } });
    res = { p: [id, "q"], col };
  } else {
    const kids = node.args.map((a) => emit(e, a));
    const col = Math.max(...kids.map((k) => k.col)) + 1;
    const id = place(e, node.t, col, { n: kids.length });
    kids.forEach((k, idx) => e.wires.push({ id: uid("w"), from: { comp: k.p[0], pin: k.p[1] }, to: { comp: id, pin: `i${idx}` } }));
    res = { p: [id, "q"], col };
  }
  e.memo.set(key, res);
  return res;
}

/** A complete new circuit: one switch per variable, the gates, and an LED. */
export function expressionToCircuit(ast: Ast, vars: string[], outLabel = "F"): Circuit {
  const e: Emitter = { comps: [], wires: [], varSrc: {}, memo: new Map(), rows: [], baseX: 220, baseY: 40 };
  vars.forEach((v, i) => {
    const id = uid("s");
    e.comps.push({ id, type: "switch", x: 40, y: 50 + i * 80, rot: 0, params: { ...defaultParams(COMPONENTS.switch), label: v, value: 0 } });
    e.varSrc[v] = [id, "q"];
  });
  const result = emit(e, limitFanIn(ast));
  const ledId = uid("s");
  const maxCol = Math.max(1, ...e.rows.map((_, i) => i));
  e.comps.push({ id: ledId, type: "led", x: e.baseX + maxCol * 130 + 40, y: 60, rot: 0, params: { ...defaultParams(COMPONENTS.led), label: outLabel } });
  e.wires.push({ id: uid("w"), from: { comp: result.p[0], pin: result.p[1] }, to: { comp: ledId, pin: "in" } });
  return { version: 1, name: `${outLabel} = ${toText(ast)}`, components: e.comps, wires: e.wires };
}

/**
 * Add the gates for an expression to an existing circuit, wired from the
 * switches labelled with the variable names to the LED labelled `outLabel`.
 * Any wire that already drives that LED is replaced.
 */
export function addExpressionToCircuit(circuit: Circuit, ast: Ast, outLabel: string): { circuit: Circuit } | { error: string } {
  const set = new Set<string>();
  collectVars(ast, set);
  const e: Emitter = { comps: [], wires: [], varSrc: {}, memo: new Map(), rows: [], baseX: 0, baseY: 0 };
  for (const v of set) {
    const sw = findInput(circuit, v);
    if (!sw || sw.type !== "switch") return { error: `No input switch labelled ${v} on the canvas` };
    e.varSrc[v] = [sw.id, "q"];
  }
  const led = findOutput(circuit, outLabel);
  if (!led || (led.type !== "led" && led.type !== "probe")) return { error: `No output LED labelled ${outLabel} on the canvas` };
  const switches = circuit.components.filter((c) => c.type === "switch");
  e.baseX = Math.max(160, ...switches.map((s) => s.x)) + 180;
  e.baseY = Math.max(0, ...circuit.components.map((c) => c.y)) + 120;
  try {
    const result = emit(e, limitFanIn(ast));
    const wires = circuit.wires.filter((w) => !(w.to.comp === led.id && w.to.pin === "in") && !(w.from.comp === led.id && w.from.pin === "in"));
    wires.push(...e.wires, { id: uid("w"), from: { comp: result.p[0], pin: result.p[1] }, to: { comp: led.id, pin: "in" } });
    return { circuit: { ...circuit, components: [...circuit.components, ...e.comps], wires } };
  } catch (err) {
    return { error: (err as Error).message };
  }
}
