/**
 * grading.ts — automatic verification of student circuits.
 *
 * Check flavours:
 *  - `truth`:    every combination of the named input switches is applied and
 *                the named outputs are compared with a golden table. A cell
 *                of "-" is a don't-care (e.g. BCD codes 10–15) and is skipped.
 *  - `script`:   an ordered list of steps that set switches, optionally advance
 *                the clock and assert outputs — latches, counters, memories…
 *  - `coverage`: structural checks for open-ended work (the micro project):
 *                which kinds of parts are used, size, and a clean DRC.
 *
 * Truth and script checks may carry an implementation rule (`cone`): the logic
 * that actually drives the graded outputs is traced backwards through the
 * netlist and must only use the allowed part types (e.g. NAND/NOR only), must
 * include a required part (e.g. a 74138), and may be required to be clocked
 * synchronously or asynchronously. Passing the truth table with the wrong
 * implementation therefore does not pass the checkpoint.
 *
 * Parts are located by their *signal label*, so placement is free.
 */
import { buildNetlist, pinKey, type Circuit, type CompInstance } from "./circuit";
import { COMPONENTS, getPins, str } from "./components";
import { simulate, type SimResult } from "./simulate";
import { busToString, toNumber, type Bus } from "./logic";

/** Number, decimal string, bit pattern, "X", or "-" for don't-care. */
export type Expected = number | string;

export interface ConeRule {
  /** Graded outputs whose driving logic is inspected. */
  outputs: string[];
  /** Human readable name of the rule, e.g. "universal gates only". */
  title?: string;
  /** Only these part types may appear (inputs, constants and splitters are always fine). */
  allowed?: string[];
  /** At least one of these part types must appear. */
  require?: string[];
  /** Clocking discipline for the flip-flops that drive the outputs. */
  clock?: { input: string; mode: "sync" | "async" };
}

export interface TruthCheck {
  kind: "truth";
  inputs: string[];
  outputs: string[];
  /** One row per input combination, in ascending binary order (inputs[0] = MSB). */
  rows: Expected[][];
  cone?: ConeRule;
}

export interface ScriptStep {
  set?: Record<string, Expected>;
  tick?: boolean;
  expect?: Record<string, Expected>;
  note?: string;
  /** Re-initialise all sequential state before this step. */
  reset?: boolean;
}

export interface ScriptCheck {
  kind: "script";
  steps: ScriptStep[];
  cone?: ConeRule;
}

export interface CoverageCheck {
  kind: "coverage";
  groups: { label: string; types: string[] }[];
  minParts: number;
  noErrors?: boolean;
}

export type LabCheck = TruthCheck | ScriptCheck | CoverageCheck;

export interface StepResult {
  label: string;
  ok: boolean;
  detail: string;
  expected?: string;
  actual?: string;
}

export interface GradeResult {
  passed: boolean;
  score: number;
  total: number;
  results: StepResult[];
  missing: string[];
  summary: string;
}

const labelOf = (c: CompInstance) => (str(c.params, "label", "") || c.label || "").trim();
const typeName = (t: string) => COMPONENTS[t]?.name.replace(/\s*\(.*\)$/, "") ?? t;

export function findInput(circuit: Circuit, name: string): CompInstance | undefined {
  const target = name.trim().toLowerCase();
  return (
    circuit.components.find((c) => labelOf(c).toLowerCase() === target && ["switch", "clock", "constant", "port_in"].includes(c.type)) ??
    circuit.components.find((c) => labelOf(c).toLowerCase() === target)
  );
}

export function findOutput(circuit: Circuit, name: string): CompInstance | undefined {
  const target = name.trim().toLowerCase();
  const candidates = circuit.components.filter((c) => labelOf(c).toLowerCase() === target);
  if (!candidates.length) return undefined;
  return candidates.find((c) => c.type === "led" || c.type === "probe") ?? candidates[0];
}

/** Which pin of a component carries the observable value? */
function observePin(comp: CompInstance): string {
  const def = COMPONENTS[comp.type];
  if (!def) return "q";
  const pins = getPins(def, comp.params);
  if (comp.type === "led" || comp.type === "probe" || comp.type === "port_out") return "in";
  const outNames = ["q", "res", "sum", "s", "dout", "bus", "out", "acc", "y"];
  for (const n of outNames) if (pins.some((p) => p.dir === "out" && p.name === n)) return n;
  return pins.find((p) => p.dir === "out")?.name ?? pins[0]?.name ?? "q";
}

function readValue(result: SimResult, comp: CompInstance): Bus | undefined {
  const key = `${comp.id}.${observePin(comp)}`;
  return result.pinValues.get(key) ?? result.outValues.get(key);
}

function describe(actual: Bus | undefined): string {
  if (!actual || !actual.length) return "disconnected";
  const n = toNumber(actual);
  if (actual.length === 1) return busToString(actual);
  return n === null ? busToString(actual) : `${n} (${busToString(actual)})`;
}

/** Compare a bus with an expected literal (number, decimal string, or bit pattern). */
export function matchValue(actual: Bus | undefined, expected: Expected): boolean {
  if (expected === "-") return true;
  if (!actual || !actual.length) return false;
  if (typeof expected === "number") return toNumber(actual) === expected;
  const text = expected.trim();
  if (/^-?\d+$/.test(text)) return toNumber(actual) === parseInt(text, 10);
  if (/^[01xXzZ]+$/.test(text)) {
    const pattern = text.toUpperCase();
    const bits = busToString(actual).toUpperCase();
    if (pattern.length !== bits.length) {
      const padded = bits.padStart(pattern.length, "0");
      return padded.length === pattern.length && padded === pattern;
    }
    return bits === pattern;
  }
  if (text.toUpperCase() === "X" || text.toUpperCase() === "UNKNOWN") return toNumber(actual) === null;
  return false;
}

const expectedText = (expected: Expected) => (typeof expected === "number" ? String(expected) : expected);

function freshStates(circuit: Circuit) {
  const r = simulate(circuit, { states: {}, tick: -1 });
  return { states: r.states as Record<string, unknown>, nets: r.netValues };
}

function applySwitches(circuit: Circuit, states: Record<string, unknown>, set: Record<string, Expected>) {
  for (const [name, value] of Object.entries(set)) {
    const comp = findInput(circuit, name);
    if (!comp) continue;
    if (comp.type === "switch") {
      states[comp.id] = { ...(states[comp.id] as object), value: Number(value) ? 1 : 0 };
    } else if (comp.type === "constant") {
      comp.params = { ...comp.params, value: Number(value) ? 1 : 0 };
    }
  }
}

function truthToScript(check: TruthCheck): ScriptCheck {
  const steps: ScriptStep[] = [];
  const total = 1 << check.inputs.length;
  for (let v = 0; v < total; v++) {
    const set: Record<string, Expected> = {};
    check.inputs.forEach((name, idx) => {
      set[name] = (v >> (check.inputs.length - 1 - idx)) & 1;
    });
    const row = check.rows[v];
    const expect: Record<string, Expected> = {};
    if (row) check.outputs.forEach((out, idx) => (expect[out] = row[idx]));
    steps.push({ set, expect, note: check.inputs.map((n) => `${n}=${set[n]}`).join(", "), reset: true });
  }
  return { kind: "script", steps, cone: check.cone };
}

/* ------------------------------------------------------------------ *
 * Implementation rules (cone of logic behind the graded outputs)
 * ------------------------------------------------------------------ */

const SOURCES = new Set(["switch", "clock", "constant", "port_in"]);
const ALWAYS_OK = new Set(["switch", "clock", "constant", "port_in", "splitter_in", "splitter_out", "led", "probe", "seg7"]);

/** Every part that (transitively) drives the given outputs, stopping at inputs. */
export function coneOf(circuit: Circuit, outputs: string[]): { comps: CompInstance[]; missing: string[] } {
  const netlist = buildNetlist(circuit);
  const byId = new Map(circuit.components.map((c) => [c.id, c]));
  const visited = new Set<string>();
  const comps: CompInstance[] = [];
  const missing: string[] = [];
  const stack: string[] = [];
  const pushInputs = (c: CompInstance) => {
    const def = COMPONENTS[c.type];
    if (!def) return;
    for (const p of getPins(def, c.params)) if (p.dir === "in") stack.push(pinKey(c.id, p.name));
  };
  for (const name of outputs) {
    const c = findOutput(circuit, name);
    if (c) pushInputs(c);
    else missing.push(name);
  }
  while (stack.length) {
    const net = netlist.netOfPin.get(stack.pop()!);
    if (!net) continue;
    for (const np of net.pins) {
      if (np.dir !== "out" || visited.has(np.comp)) continue;
      visited.add(np.comp);
      const c = byId.get(np.comp);
      if (!c || SOURCES.has(c.type)) continue;
      comps.push(c);
      pushInputs(c);
    }
  }
  return { comps, missing };
}

export function checkCone(circuit: Circuit, rule: ConeRule): StepResult {
  const { comps, missing } = coneOf(circuit, rule.outputs);
  const types = new Set(comps.map((c) => c.type));
  const problems: string[] = [];
  if (missing.length) problems.push(`missing output(s) ${missing.join(", ")}`);
  if (!comps.length && !missing.length) problems.push("nothing drives these outputs yet");
  if (rule.allowed) {
    const allowed = new Set([...rule.allowed, ...ALWAYS_OK]);
    const bad = [...types].filter((t) => !allowed.has(t));
    if (bad.length) problems.push(`not allowed here: ${bad.map(typeName).join(", ")}`);
  }
  if (rule.require && comps.length && !rule.require.some((t) => types.has(t))) {
    problems.push(`must use ${rule.require.map(typeName).join(" or ")}`);
  }
  if (rule.clock && comps.length) {
    const netlist = buildNetlist(circuit);
    const clk = findInput(circuit, rule.clock.input);
    const clkDef = clk ? COMPONENTS[clk.type] : undefined;
    const clkNet = clk && clkDef ? netlist.netOfPin.get(pinKey(clk.id, getPins(clkDef, clk.params)[0].name))?.id : undefined;
    const seq = comps.filter((c) => COMPONENTS[c.type]?.stateful && (COMPONENTS[c.type]?.clockPins?.length ?? 0) > 0);
    if (!seq.length) problems.push("no clocked flip-flop drives these outputs");
    else {
      const onClk = seq.filter((c) => clkNet !== undefined && netlist.netOfPin.get(pinKey(c.id, COMPONENTS[c.type].clockPins![0]))?.id === clkNet);
      if (rule.clock.mode === "sync" && onClk.length !== seq.length) {
        problems.push(`synchronous counters clock every flip-flop directly from ${rule.clock.input} (${seq.length - onClk.length} of ${seq.length} are not)`);
      }
      if (rule.clock.mode === "async" && onClk.length === seq.length) {
        problems.push(`asynchronous (ripple) counters clock only the first stage from ${rule.clock.input}; each later stage is clocked by the previous flip-flop`);
      }
    }
  }
  const title = rule.title ?? "implementation";
  return {
    label: `Design rule — ${title}`,
    ok: problems.length === 0,
    detail: problems.join("; "),
    expected: title,
    actual: problems.length ? problems.join("; ") : "satisfied",
  };
}

/* ------------------------------------------------------------------ */

function gradeCoverage(circuit: Circuit, check: CoverageCheck): GradeResult {
  const present = new Set(circuit.components.map((c) => c.type));
  const results: StepResult[] = check.groups.map((g) => {
    const hit = g.types.filter((t) => present.has(t));
    return { label: `Uses ${g.label}`, ok: hit.length > 0, detail: "", expected: g.label, actual: hit.length ? hit.map(typeName).join(", ") : "none" };
  });
  const n = circuit.components.length;
  results.push({ label: `Has at least ${check.minParts} parts`, ok: n >= check.minParts, detail: "", expected: `≥ ${check.minParts} parts`, actual: `${n} parts` });
  if (check.noErrors) {
    const errors = simulate(circuit, {}).issues.filter((i) => i.severity === "error");
    results.push({
      label: "Design-rule check reports no errors",
      ok: errors.length === 0,
      detail: errors.map((e) => e.message).join(" | "),
      expected: "0 errors",
      actual: `${errors.length} error(s)`,
    });
  }
  const score = results.filter((r) => r.ok).length;
  const passed = score === results.length;
  return {
    passed,
    score,
    total: results.length,
    results,
    missing: [],
    summary: `${score}/${results.length} project requirements met${passed ? " — checkpoint passed ✓" : "."}`,
  };
}

export function grade(circuit: Circuit, check: LabCheck): GradeResult {
  if (check.kind === "coverage") return gradeCoverage(circuit, check);
  const script = check.kind === "truth" ? truthToScript(check) : check;
  const missing: string[] = [];
  const results: StepResult[] = [];
  let fresh = freshStates(circuit);
  let states: Record<string, unknown> = fresh.states;
  let nets = fresh.nets;
  let tick = 0;
  let score = 0;
  let total = 0;

  const referenced = new Set<string>();
  for (const step of script.steps) {
    Object.keys(step.set ?? {}).forEach((k) => referenced.add(`in:${k}`));
    Object.keys(step.expect ?? {}).forEach((k) => referenced.add(`out:${k}`));
  }
  for (const ref of referenced) {
    const [kind, name] = ref.split(":");
    const found = kind === "in" ? findInput(circuit, name) : findOutput(circuit, name);
    if (!found) missing.push(`${kind === "in" ? "input" : "output"} labelled "${name}"`);
  }

  const working = JSON.parse(JSON.stringify(circuit)) as Circuit;

  for (const step of script.steps) {
    if (step.reset) {
      fresh = freshStates(working);
      states = fresh.states;
      nets = fresh.nets;
    }
    if (step.set) applySwitches(working, states, step.set);
    const result = simulate(working, { states, tick: step.tick ? tick++ : -1, prevNetValues: nets });
    states = result.states;
    nets = result.netValues;

    const expectedParts: string[] = [];
    const actualParts: string[] = [];
    let ok = true;
    let asserted = 0;
    for (const [name, expected] of Object.entries(step.expect ?? {})) {
      if (expected === "-") continue; // don't-care
      asserted += 1;
      total += 1;
      const comp = findOutput(working, name);
      if (!comp) {
        ok = false;
        expectedParts.push(`${name}=${expectedText(expected)}`);
        actualParts.push(`${name}=missing`);
        continue;
      }
      const actual = readValue(result, comp);
      if (matchValue(actual, expected)) score += 1;
      else ok = false;
      expectedParts.push(`${name}=${expectedText(expected)}`);
      actualParts.push(`${name}=${describe(actual)}`);
    }
    if (!asserted) ok = true;
    results.push({
      label: step.note ?? (step.set ? Object.entries(step.set).map(([k, v]) => `${k}=${v}`).join(", ") : step.tick ? "clock tick" : "step"),
      ok,
      detail: asserted ? "" : "don't-care / setup step",
      expected: expectedParts.join("  ") || undefined,
      actual: actualParts.join("  ") || undefined,
    });
  }

  if (script.cone) {
    const rule = checkCone(circuit, script.cone);
    total += 1;
    if (rule.ok) score += 1;
    results.push(rule);
  }

  const passed = total > 0 && score === total && missing.length === 0;
  const ruleFail = script.cone && !results[results.length - 1].ok ? ` ${results[results.length - 1].actual}.` : "";
  const summary = missing.length
    ? `Could not find: ${missing.join(", ")}. Rename the "Signal name" of your switches / LEDs to match the lab sheet.`
    : total === 0
      ? "No assertions were defined for this checkpoint."
      : `${score}/${total} assertions matched${passed ? " — checkpoint passed ✓" : "."}${passed ? "" : ruleFail}`;

  return { passed, score, total, results, missing, summary };
}

/** Read the current value of a labelled output for ad-hoc display. */
export function readLabelled(circuit: Circuit, result: SimResult, name: string): Bus | undefined {
  const comp = findOutput(circuit, name);
  return comp ? readValue(result, comp) : undefined;
}
