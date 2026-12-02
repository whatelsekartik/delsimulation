/**
 * simulate.ts — the discrete-event logic simulator.
 *
 * Evaluation model
 *  1. Compile: the circuit becomes arrays of nodes (parts) and nets with
 *     driver / reader lists.
 *  2. Settle (delta cycles): only *dirty* nodes are evaluated. A node becomes
 *     dirty when one of its input nets changes value or its stored state
 *     changes. Each delta evaluates the dirty set in document order, then
 *     re-resolves the nets whose drivers changed. Work is proportional to the
 *     number of events, not to circuit size × depth.
 *  3. Clock phase: every sequential part samples its inputs and clock edges
 *     from the settled values *before* any of them commits, so a chain of
 *     flip-flops shifts by exactly one stage per edge.
 *  4. Parts whose state changed are marked dirty and we settle again, until
 *     nothing moves or the budget is exhausted (reported as oscillation).
 *
 * Logic values are 0 / 1 / X (unknown) / Z (high impedance). An input pin that
 * sees Z reads X. Nets with conflicting drivers resolve to X and are reported.
 * Evaluation order is deterministic, so identical inputs give identical runs.
 */
import {
  COMPONENTS,
  getPins,
  pinWidth,
  str,
  type CompDef,
  type CompState,
  type Edges,
  type PinInputs,
} from "./components";
import {
  analyseCircuit,
  buildNetlist,
  normaliseCircuit,
  pinKey,
  type Circuit,
  type CompInstance,
  type Issue,
  type Netlist,
} from "./circuit";
import { HI, ONE, UNK, ZERO, equalBus, type Bit, type Bus } from "./logic";

export const MAX_DELTA_CYCLES = 5000;
export const MAX_OUTER_PASSES = 64;
export const MAX_SUBCIRCUIT_DEPTH = 4;

export interface SimOptions {
  /** Persisted sequential state (pass the previous result's `states` back in). */
  states?: Record<string, CompState>;
  /** Clock parts toggle once when they see a tick greater than their last one. */
  tick?: number;
  /** Injected values for `port_in` parts (used for subcircuit bodies). */
  overrides?: Record<string, Bus>;
  /** Net values of the previous run — this is where gate-built latches keep their memory. */
  prevNetValues?: Map<string, Bus>;
  depth?: number;
  skipStaticChecks?: boolean;
}

export interface SimResult {
  /** Resolved value of every net (Z preserved so tri-state is visible). */
  netValues: Map<string, Bus>;
  /** Value each input pin reads (Z folded to X, resized to the pin width). */
  pinValues: Map<string, Bus>;
  /** Value each output pin drives. */
  outValues: Map<string, Bus>;
  states: Record<string, CompState>;
  issues: Issue[];
  oscillation: boolean;
  /** Delta cycles used. */
  settleIterations: number;
  /** Individual part evaluations (events processed). */
  evaluations: number;
  outerPasses: number;
  tick: number;
  portOutputs: Record<string, Bus>;
  netlist: Netlist;
  elapsedMs: number;
}

const RESERVED = "__prevClk";
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** Structural equality for part state (the engine's convergence test). */
function sameState(a: unknown, b: unknown, depth = 0): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (depth > 5) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameState(a[i], b[i], depth + 1)) return false;
    return true;
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  let countA = 0;
  for (const k of Object.keys(ao)) {
    if (depth === 0 && k === RESERVED) continue;
    countA++;
    if (!sameState(ao[k], bo[k], depth + 1)) return false;
  }
  let countB = 0;
  for (const k of Object.keys(bo)) if (!(depth === 0 && k === RESERVED)) countB++;
  return countA === countB;
}

/** What an input pin reads from a net: Z becomes X, width follows the pin. */
function netRead(netValue: Bus | undefined, width: number): Bus {
  const out: Bus = new Array(width);
  for (let i = 0; i < width; i++) {
    const b = netValue && i < netValue.length ? netValue[i] : HI;
    out[i] = b === HI ? UNK : b;
  }
  return out;
}

interface Port {
  name: string;
  key: string;
  width: number;
  net: number;
}

interface Node {
  comp: CompInstance;
  def: CompDef;
  ins: Port[];
  outs: Port[];
  outVals: (Bus | undefined)[];
  inputs: PinInputs;
}

export function simulate(circuit: Circuit, opts: SimOptions = {}): SimResult {
  const started = now();
  const depth = opts.depth ?? 0;
  const tick = opts.tick ?? 0;
  const netlist = buildNetlist(circuit);
  const issues: Issue[] = opts.skipStaticChecks || depth > 0 ? [] : analyseCircuit(circuit, netlist);
  const prior = opts.states ?? {};
  const states: Record<string, CompState> = {};

  /* ---------------- compile ---------------- */

  const nNets = netlist.nets.length;
  const netIndex = new Map<string, number>();
  const netWidth: number[] = new Array(nNets);
  const netVals: Bus[] = new Array(nNets);
  const netDrivers: { node: number; out: number; width: number }[][] = new Array(nNets);
  const netReaders: number[][] = new Array(nNets);
  netlist.nets.forEach((net, i) => {
    netIndex.set(net.id, i);
    let w = 1;
    for (const p of net.pins) w = Math.max(w, p.width);
    netWidth[i] = w;
    const previous = opts.prevNetValues?.get(net.id);
    const init: Bus = new Array(w);
    for (let b = 0; b < w; b++) init[b] = previous && b < previous.length ? previous[b] : HI;
    netVals[i] = init;
    netDrivers[i] = [];
    netReaders[i] = [];
  });

  const nodes: Node[] = [];
  for (const comp of circuit.components) {
    const def = COMPONENTS[comp.type];
    if (!def) continue;
    const idx = nodes.length;
    const node: Node = { comp, def, ins: [], outs: [], outVals: [], inputs: {} };
    for (const pin of getPins(def, comp.params)) {
      const key = pinKey(comp.id, pin.name);
      const net = netIndex.get(netlist.netOfPin.get(key)?.id ?? "") ?? -1;
      if (net < 0) continue;
      const port: Port = { name: pin.name, key, width: pinWidth(pin, comp.params), net };
      if (pin.dir === "in") {
        node.ins.push(port);
        const readers = netReaders[net];
        if (readers[readers.length - 1] !== idx) readers.push(idx);
      } else {
        node.outs.push(port);
        node.outVals.push(undefined);
        netDrivers[net].push({ node: idx, out: node.outs.length - 1, width: port.width });
      }
    }
    if (prior[comp.id] !== undefined) states[comp.id] = prior[comp.id];
    else if (def.stateful) states[comp.id] = def.initState ? def.initState(comp.params) : null;
    nodes.push(node);
  }

  const pinValues = new Map<string, Bus>();
  const outValues = new Map<string, Bus>();
  const portOutputs: Record<string, Bus> = {};
  const failed = new Set<number>();
  let evaluations = 0;
  let deltas = 0;
  let oscillation = false;

  /* ---------------- event queue ---------------- */

  const queued = new Uint8Array(nodes.length);
  let queue: number[] = [];
  const netDirty = new Uint8Array(nNets);
  let dirtyNets: number[] = [];
  const markNode = (i: number) => {
    if (!queued[i]) {
      queued[i] = 1;
      queue.push(i);
    }
  };
  const markNet = (n: number) => {
    if (!netDirty[n]) {
      netDirty[n] = 1;
      dirtyNets.push(n);
    }
  };

  const evalNode = (i: number) => {
    const node = nodes[i];
    const { comp, def } = node;
    evaluations++;
    const inputs: PinInputs = {};
    for (const p of node.ins) {
      const v = netRead(netVals[p.net], p.width);
      inputs[p.name] = v;
      pinValues.set(p.key, v);
    }
    node.inputs = inputs;

    let outs: Record<string, Bus>;
    const override = def.type === "port_in" ? opts.overrides?.[comp.id] : undefined;
    if (override) {
      outs = { q: override };
    } else if (def.type === "subcircuit") {
      const res = evalSubcircuit(comp, node.outs, inputs, states[comp.id], tick, depth);
      states[comp.id] = res.state;
      outs = res.outputs;
    } else {
      try {
        outs = def.outputs(inputs, comp.params, states[comp.id]) ?? {};
      } catch (err) {
        if (!failed.has(i)) {
          failed.add(i);
          issues.push({ code: "eval-error", severity: "error", message: `${def.name} failed to evaluate: ${(err as Error).message}`, compId: comp.id });
        }
        outs = {};
      }
    }
    if (def.type === "port_out") portOutputs[comp.id] = inputs.in ?? [];

    for (let o = 0; o < node.outs.length; o++) {
      const port = node.outs[o];
      let value = outs[port.name];
      if (!value || value.length !== port.width) {
        const fixed: Bus = new Array(port.width);
        for (let b = 0; b < port.width; b++) fixed[b] = value && b < value.length ? value[b] : UNK;
        value = fixed;
      }
      const prev = node.outVals[o];
      if (!prev || !equalBus(prev, value)) {
        node.outVals[o] = value;
        outValues.set(port.key, value);
        markNet(port.net);
      }
    }
  };

  /** Resolve one bit of a net; returns -1 when the drivers conflict. */
  const resolveBit = (n: number, b: number): Bit | -1 => {
    const drivers = netDrivers[n];
    let driven: Bit | -1 = -1;
    let covered = false;
    for (const d of drivers) {
      if (b >= d.width) continue; // a narrower driver only reaches the low bits
      const v = nodes[d.node].outVals[d.out];
      if (!v) continue;
      covered = true;
      const bit = v[b] ?? HI;
      if (bit === HI) continue;
      if (driven === -1) driven = bit;
      else if (driven !== bit) return -1;
    }
    if (driven !== -1) return driven;
    if (covered) return HI; // every driver is tri-stated
    return drivers.length ? ZERO : HI; // zero-extend above a narrow driver; otherwise floating
  };

  const resolveNet = (n: number) => {
    const w = netWidth[n];
    const next: Bus = new Array(w);
    for (let b = 0; b < w; b++) {
      const r = resolveBit(n, b);
      next[b] = r === -1 ? UNK : r;
    }
    // Inputs read Z as X, so a Z ↔ X change is recorded but is not an event for
    // the readers — only a change they can actually observe wakes them up.
    const prev = netVals[n];
    let changed = false;
    let visible = false;
    for (let b = 0; b < w; b++) {
      if (prev[b] === next[b]) continue;
      changed = true;
      if ((prev[b] === HI ? UNK : prev[b]) !== (next[b] === HI ? UNK : next[b])) visible = true;
    }
    if (changed) netVals[n] = next;
    if (visible) for (const r of netReaders[n]) markNode(r);
  };

  const settle = (): boolean => {
    while (queue.length || dirtyNets.length) {
      if (++deltas > MAX_DELTA_CYCLES) {
        oscillation = true;
        return false;
      }
      const batch = queue;
      queue = [];
      batch.sort((a, b) => a - b); // document order → deterministic
      for (const i of batch) queued[i] = 0;
      for (const i of batch) evalNode(i);
      const nets = dirtyNets;
      dirtyNets = [];
      for (const n of nets) netDirty[n] = 0;
      for (const n of nets) resolveNet(n);
    }
    return true;
  };

  for (let i = 0; i < nodes.length; i++) markNode(i);
  for (let n = 0; n < nNets; n++) markNet(n);
  settle();

  /* ---------------- clock phase ---------------- */

  const sequential: number[] = [];
  nodes.forEach((node, i) => {
    if (node.def.stateful && node.def.update) sequential.push(i);
  });

  let outerPasses = 0;
  for (let pass = 0; !oscillation && sequential.length > 0 && pass < MAX_OUTER_PASSES; pass++) {
    outerPasses = pass + 1;
    // 1. Sample everything from the settled values…
    const samples = sequential.map((i) => {
      const node = nodes[i];
      const prev = (states[node.comp.id] as Record<string, unknown> | null | undefined)?.[RESERVED] as Record<string, Bit> | undefined;
      const edges: Edges = {};
      const level: Record<string, Bit> = {};
      for (const cp of node.def.clockPins ?? []) {
        const cur = (node.inputs[cp]?.[0] ?? UNK) as Bit;
        const old = prev?.[cp];
        level[cp] = cur;
        edges[cp] = old === ZERO && cur === ONE ? "rise" : old === ONE && cur === ZERO ? "fall" : "none";
      }
      return { i, inputs: node.inputs, edges, level };
    });
    // 2. …then commit, so every part saw the same pre-edge world.
    let changed = false;
    for (const s of samples) {
      const node = nodes[s.i];
      const st = states[node.comp.id];
      let next: CompState;
      try {
        next = node.def.update!(s.inputs, node.comp.params, st, s.edges, { tick });
      } catch (err) {
        if (!failed.has(s.i)) {
          failed.add(s.i);
          issues.push({ code: "eval-error", severity: "error", message: `${node.def.name} state update failed: ${(err as Error).message}`, compId: node.comp.id });
        }
        next = st;
      }
      const merged = { ...(typeof next === "object" && next !== null ? (next as Record<string, unknown>) : { value: next }), [RESERVED]: s.level };
      if (!sameState(st, merged)) {
        changed = true;
        markNode(s.i);
      }
      states[node.comp.id] = merged;
    }
    if (!changed) break;
    if (!settle()) break;
    if (pass === MAX_OUTER_PASSES - 1) oscillation = true;
  }

  /* ---------------- report ---------------- */

  if (oscillation) {
    issues.push({
      code: "oscillation",
      severity: "error",
      message: "The circuit did not settle: signals keep changing (an unstable feedback loop).",
      hint: "Break the loop with a flip-flop, or check for an odd number of inversions in a ring.",
    });
  }
  // Contention is judged on the final values only, so a harmless glitch while
  // two tri-state drivers hand over is not reported as an error.
  for (let n = 0; n < nNets; n++) {
    if (netDrivers[n].length < 2) continue;
    let conflict = false;
    for (let b = 0; b < netWidth[n] && !conflict; b++) conflict = resolveBit(n, b) === -1;
    if (conflict) {
      issues.push({
        code: "bus-contention",
        severity: "error",
        message: "Bus contention: two outputs drive different values onto the same net, so it reads X.",
        compId: nodes[netDrivers[n][0].node].comp.id,
        hint: "Enable only one tri-state driver at a time, or separate the nets.",
      });
    }
  }

  const netValues = new Map<string, Bus>();
  netlist.nets.forEach((net, i) => netValues.set(net.id, netVals[i]));

  return {
    netValues,
    pinValues,
    outValues,
    states,
    issues,
    oscillation,
    settleIterations: deltas,
    evaluations,
    outerPasses,
    tick,
    portOutputs,
    netlist,
    elapsedMs: Math.round((now() - started) * 100) / 100,
  };
}

/* ------------------------------------------------------------------ *
 * Subcircuits (hierarchy)
 * ------------------------------------------------------------------ */

interface SubState {
  nested?: Record<string, CompState>;
  nets?: Map<string, Bus>;
}

const BODY_CACHE = new Map<string, Circuit | null>();

function parseBody(source: string): Circuit | null {
  const hit = BODY_CACHE.get(source);
  if (hit !== undefined) return hit;
  let body: Circuit | null = null;
  try {
    body = normaliseCircuit(JSON.parse(source));
  } catch {
    body = null;
  }
  if (BODY_CACHE.size > 64) BODY_CACHE.clear();
  BODY_CACHE.set(source, body);
  return body;
}

function evalSubcircuit(
  comp: CompInstance,
  outPorts: Port[],
  inputs: PinInputs,
  state: CompState,
  tick: number,
  depth: number,
): { outputs: Record<string, Bus>; state: CompState } {
  const outputs: Record<string, Bus> = {};
  for (const p of outPorts) outputs[p.name] = new Array(p.width).fill(UNK) as Bus;
  if (depth >= MAX_SUBCIRCUIT_DEPTH) return { outputs, state };
  const body = parseBody(str(comp.params, "body", ""));
  if (!body) return { outputs, state };

  const overrides: Record<string, Bus> = {};
  const outIds: string[] = [];
  let inIdx = 0;
  for (const c of body.components) {
    if (c.type === "port_in") {
      const v = inputs[`in_${inIdx++}`];
      if (v) overrides[c.id] = v;
    } else if (c.type === "port_out") {
      outIds.push(c.id);
    }
  }
  const prev = state as SubState | null | undefined;
  const nested = simulate(body, {
    states: prev?.nested ?? {},
    overrides,
    tick,
    depth: depth + 1,
    prevNetValues: prev?.nets,
    skipStaticChecks: true,
  });
  outIds.forEach((id, idx) => {
    const v = nested.portOutputs[id];
    if (v && v.length) outputs[`out_${idx}`] = v;
  });
  return { outputs, state: { nested: nested.states, nets: nested.netValues } };
}
