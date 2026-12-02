/**
 * components.ts — the device library.
 *
 * Each entry describes one placeable part: its body size, pins (with widths),
 * editable parameters, the combinational `outputs()` function and — for
 * sequential parts — `initState()` / `update()`.
 *
 * Conventions
 *  - Buses are LSB-first `Bit[]` (see logic.ts).
 *  - `outputs()` must be a pure function of (inputs, params, state).
 *  - `update()` is called by the simulator's clock phase and must return a new
 *    state object (never mutate) so the engine can detect convergence.
 */
import {
  addBus,
  and,
  andAll,
  bitwise,
  bitwiseUnary,
  busOf,
  compareSigned,
  fromNumber,
  hiZBus,
  isZero,
  not,
  or,
  orAll,
  reduceOr,
  shiftLeft,
  shiftRightArith,
  shiftRightLogical,
  subBus,
  toNumber,
  unknownBus,
  xor,
  ZERO,
  ONE,
  UNK,
  type Bit,
  type Bus,
} from "./logic";
import { DEMO_PROGRAM, assemble, cpuInit, cpuStep, type CpuState } from "./cpu";

export type Side = "left" | "right" | "top" | "bottom";

export interface PinDef {
  name: string;
  dir: "in" | "out";
  side: Side;
  /** Distance in px along `side`, measured from the side's start corner. */
  at: number;
  width?: number;
  label?: string;
  /** Draw the small inversion bubble. */
  bubble?: boolean;
  /** Draw the clock triangle marker. */
  clock?: boolean;
}

export type Params = Record<string, number | string | boolean>;

export interface ParamDef {
  name: string;
  label: string;
  kind: "number" | "text" | "select" | "bool" | "program";
  default: number | string | boolean;
  min?: number;
  max?: number;
  step?: number;
  options?: { value: string | number; label: string }[];
  hint?: string;
}

export type CompState = unknown;
export type Edges = Record<string, "rise" | "fall" | "none">;
export type PinInputs = Record<string, Bus>;

export type ShapeKind =
  | "gate"
  | "block"
  | "switch"
  | "led"
  | "clock"
  | "probe"
  | "port"
  | "chip"
  | "alu"
  | "const"
  | "seg7";

export type GateSymbol = "and" | "or" | "not" | "nand" | "nor" | "xor" | "xnor" | "buf" | "tristate";

export type Category = "io" | "gates" | "ic" | "comb" | "seq" | "mem" | "alu" | "sys";

export const CATEGORY_LABEL: Record<Category, string> = {
  io: "Inputs & Outputs",
  gates: "Logic Gates",
  ic: "TTL IC Library (74xx)",
  comb: "Combinational Blocks",
  seq: "Sequential / Memory Elements",
  mem: "Memory & Cache",
  alu: "Arithmetic Logic Unit",
  sys: "Systems & CPU",
};

export interface CompDef {
  type: string;
  name: string;
  category: Category;
  blurb: string;
  w: number;
  h: number;
  pins: PinDef[];
  /** Pins that depend on parameters (e.g. gate fan-in, mux size). */
  pinsFor?: (p: Params) => PinDef[];
  params?: ParamDef[];
  shape: ShapeKind;
  symbol?: GateSymbol;
  stateful?: boolean;
  clockPins?: string[];
  /** Clicking the body in the canvas toggles / activates the part. */
  interactive?: boolean;
  initState?: (p: Params) => CompState;
  outputs: (inp: PinInputs, p: Params, st: CompState) => Record<string, Bus>;
  update?: (inp: PinInputs, p: Params, st: CompState, edges: Edges, ctx: { tick: number }) => CompState;
  /** Extra read-out rows shown in the inspector for stateful parts. */
  monitor?: (st: CompState, p: Params) => { label: string; value: string }[];
  doc?: string;
  reference?: { inputs: string[]; outputs: string[]; rows: string[][] };
}

/* ------------------------------------------------------------------ *
 * Parameter helpers
 * ------------------------------------------------------------------ */

export function num(p: Params, key: string, fallback: number): number {
  const v = p[key];
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  if (typeof v === "boolean") return v ? 1 : 0;
  return fallback;
}

export function str(p: Params, key: string, fallback = ""): string {
  const v = p[key];
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : fallback;
}

export function bool(p: Params, key: string, fallback = false): boolean {
  const v = p[key];
  return typeof v === "boolean" ? v : typeof v === "number" ? v !== 0 : fallback;
}

export function width(p: Params, key: string, fallback: number, max = 16): number {
  return Math.min(max, Math.max(1, Math.floor(num(p, key, fallback))));
}

export function defaultParams(def: CompDef): Params {
  const out: Params = {};
  for (const pd of def.params ?? []) out[pd.name] = pd.default;
  return out;
}

const PIN_GRID = 10;
const PIN_CACHE = new WeakMap<object, Map<string, PinDef[]>>();

/**
 * Pins of a part for a concrete parameter set. Offsets are snapped to the
 * 10px editor grid so pins of neighbouring parts can line up into straight
 * wires, and the result is cached per params object (params are immutable).
 */
export function getPins(def: CompDef, params: Params): PinDef[] {
  let byType = PIN_CACHE.get(params);
  if (!byType) {
    byType = new Map();
    PIN_CACHE.set(params, byType);
  }
  let pins = byType.get(def.type);
  if (!pins) {
    const raw = def.pinsFor ? def.pinsFor(params) : def.pins;
    pins = raw.map((p) => ({ ...p, at: Math.round(p.at / PIN_GRID) * PIN_GRID }));
    byType.set(def.type, pins);
  }
  return pins;
}

/** Width of a pin, honouring parameterised widths. */
export function pinWidth(pin: PinDef, params: Params): number {
  return Math.max(1, Math.floor(pin.width ?? 1));
}

const inp = (inputs: PinInputs, name: string, w = 1): Bus => {
  const v = inputs[name];
  return v && v.length ? v : unknownBus(w);
};

const bitOf = (inputs: PinInputs, name: string): Bit => {
  const v = inputs[name];
  const b = v && v.length ? v[0] : UNK;
  return b === undefined ? UNK : b;
};

const one = (b: Bit): Bus => [b];

/* ------------------------------------------------------------------ *
 * Gate factory
 * ------------------------------------------------------------------ */

function gatePins(n: number, fn: (bits: Bit[]) => Bit, outName = "q"): {
  pinsFor: (p: Params) => PinDef[];
  pins: PinDef[];
  outputs: CompDef["outputs"];
} {
  const make = (count: number) => {
    const h = 20 * count + 20;
    const pins: PinDef[] = [];
    for (let i = 0; i < count; i++) pins.push({ name: `i${i}`, dir: "in", side: "left", at: 20 * i + 20 });
    pins.push({ name: outName, dir: "out", side: "right", at: h / 2 });
    return pins;
  };
  return {
    pins: make(n),
    pinsFor: (p: Params) => make(width(p, "n", n, 8)),
    outputs: (inputs) => {
      const bits: Bit[] = [];
      for (let i = 0; i < 8; i++) {
        if (inputs[`i${i}`] === undefined && i >= n && Object.keys(inputs).length <= n) break;
        const v = inputs[`i${i}`];
        if (v === undefined) break;
        bits.push(v[0] ?? UNK);
      }
      return { [outName]: one(fn(bits.length ? bits : [UNK, UNK])) };
    },
  };
}

function truthRows(n: number, fn: (bits: Bit[]) => Bit): string[][] {
  if (n > 3) return [];
  const rows: string[][] = [];
  for (let v = 0; v < 1 << n; v++) {
    const bits: Bit[] = [];
    for (let i = n - 1; i >= 0; i--) bits.push(((v >> i) & 1) === 1 ? ONE : ZERO);
    const display = bits.slice().reverse();
    rows.push([...display.map((b) => (b === ONE ? "1" : "0")), fn(bits) === ONE ? "1" : "0"]);
  }
  return rows;
}

const nParam: ParamDef = {
  name: "n",
  label: "Number of inputs",
  kind: "number",
  default: 2,
  min: 2,
  max: 8,
  hint: "Fan-in of the gate. Extra inputs are drawn on the left edge.",
};

/* ------------------------------------------------------------------ *
 * Registry
 * ------------------------------------------------------------------ */

const DEFS: CompDef[] = [];
const def = (d: CompDef) => {
  DEFS.push(d);
  return d;
};

/* ---------------- Inputs & outputs ---------------- */

def({
  type: "switch",
  name: "Input Switch",
  category: "io",
  blurb: "Manually toggled 1-bit input (click or press Enter).",
  w: 60,
  h: 40,
  shape: "switch",
  interactive: true,
  stateful: true,
  params: [
    { name: "label", label: "Signal name", kind: "text", default: "A", hint: "Used by the auto-grader to find this input." },
    { name: "value", label: "Initial value", kind: "select", default: 0, options: [{ value: 0, label: "0" }, { value: 1, label: "1" }] },
  ],
  pins: [{ name: "q", dir: "out", side: "right", at: 20 }],
  initState: (p) => ({ value: num(p, "value", 0) ? ONE : ZERO }),
  outputs: (_i, _p, st) => ({ q: one((st as { value: Bit }).value) }),
  doc: "Switches keep their value in the simulation state, so toggling them never dirties your undo history.",
});

def({
  type: "constant",
  name: "Constant / Tie",
  category: "io",
  blurb: "Ties a net permanently to logic 0 or logic 1.",
  w: 60,
  h: 40,
  shape: "const",
  params: [
    { name: "value", label: "Value", kind: "number", default: 0, min: 0, max: 65535, hint: "0 ties the net to ground, 1 to Vcc. Wider constants are entered in decimal." },
    { name: "width", label: "Bit width", kind: "number", default: 1, min: 1, max: 16 },
  ],
  pinsFor: (p) => [{ name: "q", dir: "out", side: "right", at: 20, width: width(p, "width", 1) }],
  pins: [{ name: "q", dir: "out", side: "right", at: 20 }],
  outputs: (_i, p) => ({ q: fromNumber(Math.max(0, num(p, "value", 0)), width(p, "width", 1)) }),
});

def({
  type: "clock",
  name: "Clock",
  category: "io",
  blurb: "Free-running square wave; advances one level per simulation tick.",
  w: 60,
  h: 40,
  shape: "clock",
  stateful: true,
  interactive: true,
  params: [{ name: "label", label: "Signal name", kind: "text", default: "CLK" }],
  pins: [{ name: "q", dir: "out", side: "right", at: 20, clock: true }],
  initState: () => ({ value: ZERO as Bit, tick: -1 }),
  outputs: (_i, _p, st) => ({ q: one((st as { value: Bit; tick: number }).value) }),
  // One level change per distinct global tick — this is what makes `Step`
  // advance exactly one clock transition and keeps the engine convergent.
  update: (_i, _p, st, _e, ctx) => {
    const s = st as { value: Bit; tick: number };
    if (ctx.tick <= s.tick) return st;
    return { value: s.value === ONE ? ZERO : ONE, tick: ctx.tick };
  },
});

def({
  type: "led",
  name: "Output LED",
  category: "io",
  blurb: "Single-bit indicator. Shows the value as text as well as colour.",
  w: 40,
  h: 40,
  shape: "led",
  params: [{ name: "label", label: "Signal name", kind: "text", default: "Y" }],
  pins: [{ name: "in", dir: "in", side: "left", at: 20 }],
  outputs: () => ({}),
});

def({
  type: "probe",
  name: "Bus Probe",
  category: "io",
  blurb: "Numeric read-out for multi-bit buses (binary + decimal).",
  w: 90,
  h: 40,
  shape: "probe",
  params: [
    { name: "label", label: "Signal name", kind: "text", default: "OUT" },
    { name: "width", label: "Bit width", kind: "number", default: 4, min: 1, max: 16 },
  ],
  pinsFor: (p) => [{ name: "in", dir: "in", side: "left", at: 20, width: width(p, "width", 4) }],
  pins: [{ name: "in", dir: "in", side: "left", at: 20, width: 4 }],
  outputs: () => ({}),
});

def({
  type: "port_in",
  name: "Subcircuit Input Port",
  category: "io",
  blurb: "Entry point of a hierarchical subcircuit (drives signals inward).",
  w: 70,
  h: 40,
  shape: "port",
  params: [
    { name: "label", label: "Port name", kind: "text", default: "IN" },
    { name: "width", label: "Bit width", kind: "number", default: 1, min: 1, max: 16 },
  ],
  pinsFor: (p) => [{ name: "q", dir: "out", side: "right", at: 20, width: width(p, "width", 1) }],
  pins: [{ name: "q", dir: "out", side: "right", at: 20 }],
  outputs: (i, p) => ({ q: inp(i, "__override", width(p, "width", 1)) }),
});

def({
  type: "port_out",
  name: "Subcircuit Output Port",
  category: "io",
  blurb: "Exit point of a hierarchical subcircuit (collects signals outward).",
  w: 70,
  h: 40,
  shape: "port",
  params: [
    { name: "label", label: "Port name", kind: "text", default: "OUT" },
    { name: "width", label: "Bit width", kind: "number", default: 1, min: 1, max: 16 },
  ],
  pinsFor: (p) => [{ name: "in", dir: "in", side: "left", at: 20, width: width(p, "width", 1) }],
  pins: [{ name: "in", dir: "in", side: "left", at: 20 }],
  outputs: () => ({}),
});

/* ---------------- Gates ---------------- */

const gateCommon = {
  w: 80,
  h: 60,
  shape: "gate" as ShapeKind,
  category: "gates" as Category,
  params: [nParam],
};

def({
  ...gateCommon,
  type: "not",
  name: "NOT (Inverter)",
  blurb: "Output is the complement of the input. X in → X out.",
  w: 60,
  h: 40,
  symbol: "not",
  params: [],
  pins: [
    { name: "i0", dir: "in", side: "left", at: 20 },
    { name: "q", dir: "out", side: "right", at: 20, bubble: true },
  ],
  outputs: (i) => ({ q: one(not(bitOf(i, "i0"))) }),
  reference: { inputs: ["A"], outputs: ["Y"], rows: [["0", "1"], ["1", "0"], ["X", "X"]] },
  doc: "The bubble on the output edge is the standard inversion marker.",
});

def({
  ...gateCommon,
  type: "buf",
  name: "Buffer",
  blurb: "Passes the value through; used to isolate or strengthen a net.",
  w: 60,
  h: 40,
  symbol: "buf",
  params: [],
  pins: [
    { name: "i0", dir: "in", side: "left", at: 20 },
    { name: "q", dir: "out", side: "right", at: 20 },
  ],
  outputs: (i) => ({ q: one(bitOf(i, "i0") === 3 ? UNK : bitOf(i, "i0")) }),
});

function binaryGate(type: string, name: string, symbol: GateSymbol, fn: (bits: Bit[]) => Bit, blurb: string, rows: (a: number, b: number) => number) {
  const g = gatePins(2, fn);
  const ref: string[][] = [];
  for (let a = 0; a <= 1; a++) for (let b = 0; b <= 1; b++) ref.push([String(a), String(b), String(rows(a, b))]);
  ref.push(["X", "0", type === "and" || type === "nand" ? (type === "and" ? "0" : "1") : "X"]);
  return def({
    ...gateCommon,
    type,
    name,
    blurb,
    symbol,
    pins: g.pins,
    pinsFor: g.pinsFor,
    outputs: g.outputs,
    reference: { inputs: ["A", "B"], outputs: ["Y"], rows: ref },
  });
}

binaryGate("and", "AND", "and", andAll, "Y = 1 only when every input is 1. A dominant 0 wins over X.", (a, b) => a & b);
binaryGate("or", "OR", "or", orAll, "Y = 1 when any input is 1. A dominant 1 wins over X.", (a, b) => a | b);
binaryGate("nand", "NAND", "nand", (b) => not(andAll(b)), "Universal gate: NOT/AND/OR can all be built from NANDs alone.", (a, b) => (a & b) ^ 1);
binaryGate("nor", "NOR", "nor", (b) => not(orAll(b)), "Universal gate: any boolean function can be built from NORs.", (a, b) => (a | b) ^ 1);
binaryGate("xor", "XOR", "xor", (b) => b.reduce((acc, v) => xor(acc, v), ZERO as Bit), "Y = 1 when an odd number of inputs are 1 (parity).", (a, b) => a ^ b);
binaryGate("xnor", "XNOR", "xnor", (b) => not(b.reduce((acc, v) => xor(acc, v), ZERO as Bit)), "Equality detector: Y = 1 when both inputs match.", (a, b) => (a ^ b) ^ 1);

def({
  type: "tristate",
  name: "Tri-state Buffer",
  category: "gates",
  blurb: "Drives the output only when EN=1, otherwise releases the line to Z.",
  w: 60,
  h: 40,
  shape: "gate",
  symbol: "tristate",
  params: [{ name: "width", label: "Bit width", kind: "number", default: 1, min: 1, max: 16 }],
  pinsFor: (p) => [
    { name: "a", dir: "in", side: "left", at: 20, width: width(p, "width", 1) },
    { name: "en", dir: "in", side: "bottom", at: 30 },
    { name: "q", dir: "out", side: "right", at: 20, width: width(p, "width", 1) },
  ],
  pins: [
    { name: "a", dir: "in", side: "left", at: 20 },
    { name: "en", dir: "in", side: "bottom", at: 30 },
    { name: "q", dir: "out", side: "right", at: 20 },
  ],
  outputs: (i, p) => {
    const w = width(p, "width", 1);
    const en = bitOf(i, "en");
    if (en === ONE) return { q: inp(i, "a", w) };
    if (en === ZERO) return { q: hiZBus(w) };
    return { q: unknownBus(w) };
  },
  doc: "Two tri-state buffers may share a wire as long as at most one is enabled. If both drive, the net resolves to X and the simulator raises a contention error.",
});

/* ---------------- 7-segment display & TTL IC library ----------------
 * Pin labels starting with "!" are active-low and are drawn with an overbar.
 * Every IC follows its datasheet function table, including the 4-valued
 * behaviour: an unknown select/enable line yields X instead of a guess.
 * ------------------------------------------------------------------- */

/** Select value from single-bit pins listed LSB first, or null if any is X. */
const selIndex = (i: PinInputs, namesLsbFirst: string[]): number | null => {
  let v = 0;
  for (let k = namesLsbFirst.length - 1; k >= 0; k--) {
    const b = bitOf(i, namesLsbFirst[k]);
    if (b !== ZERO && b !== ONE) return null;
    v = v * 2 + (b === ONE ? 1 : 0);
  }
  return v;
};

const range = (n: number) => Array.from({ length: n }, (_, k) => k);

def({
  type: "seg7",
  name: "7-Segment Display (BCD/Hex)",
  category: "io",
  blurb: "Shows the 4-bit value on D C B A as a digit 0–9 (A–F above 9).",
  w: 90,
  h: 110,
  shape: "seg7",
  params: [{ name: "label", label: "Signal name", kind: "text", default: "DISP" }],
  pins: [
    { name: "d", dir: "in", side: "left", at: 20, label: "D" },
    { name: "c", dir: "in", side: "left", at: 40, label: "C" },
    { name: "b", dir: "in", side: "left", at: 60, label: "B" },
    { name: "a", dir: "in", side: "left", at: 80, label: "A" },
  ],
  outputs: () => ({}),
  doc: "Built-in BCD-to-7-segment decoding, as a 7447 decoder driving a common-anode display would do. D is the MSB (weight 8) and A the LSB (weight 1). If any input is unknown, only a dashed middle bar is shown.",
});

def({
  type: "ic74151",
  name: "IC 74151 — 8:1 Multiplexer",
  category: "ic",
  blurb: "8-input data selector, active-low strobe G̅, outputs Y and W = Y̅.",
  w: 110,
  h: 180,
  shape: "chip",
  pins: [
    ...range(8).map((k): PinDef => ({ name: `d${k}`, dir: "in", side: "left", at: 20 + 20 * k, label: `D${k}` })),
    { name: "g", dir: "in", side: "top", at: 50, label: "!G" },
    { name: "a", dir: "in", side: "bottom", at: 30, label: "A" },
    { name: "b", dir: "in", side: "bottom", at: 60, label: "B" },
    { name: "c", dir: "in", side: "bottom", at: 90, label: "C" },
    { name: "y", dir: "out", side: "right", at: 60, label: "Y" },
    { name: "w", dir: "out", side: "right", at: 110, label: "W" },
  ],
  outputs: (i) => {
    const g = bitOf(i, "g");
    if (g === ONE) return { y: one(ZERO), w: one(ONE) };
    if (g !== ZERO) return { y: one(UNK), w: one(UNK) };
    const sel = selIndex(i, ["a", "b", "c"]);
    if (sel === null) return { y: one(UNK), w: one(UNK) };
    const d = bitOf(i, `d${sel}`);
    return { y: one(d), w: one(not(d)) };
  },
  doc: "Select inputs C B A (C = MSB) choose one of D0–D7. The strobe G̅ is active low: with G̅ = 1 the chip is disabled, Y = 0 and W = 1. Because a disabled 74151 outputs 0, two chips can be cascaded into a 16:1 MUX by driving one strobe with the MSB and the other with its complement, then OR-ing the Y outputs.",
  reference: {
    inputs: ["G̅", "C B A"],
    outputs: ["Y"],
    rows: [["1", "x x x", "0"], ["0", "0 0 0", "D0"], ["0", "0 0 1", "D1"], ["0", "…", "…"], ["0", "1 1 1", "D7"]],
  },
});

def({
  type: "ic74153",
  name: "IC 74153 — Dual 4:1 Multiplexer",
  category: "ic",
  blurb: "Two 4:1 MUX sections sharing select lines B A, each with its own active-low strobe.",
  w: 110,
  h: 190,
  shape: "chip",
  pins: [
    ...range(4).map((k): PinDef => ({ name: `i1_${k}`, dir: "in", side: "left", at: 20 + 20 * k, label: `1C${k}` })),
    ...range(4).map((k): PinDef => ({ name: `i2_${k}`, dir: "in", side: "left", at: 110 + 20 * k, label: `2C${k}` })),
    { name: "g1", dir: "in", side: "top", at: 30, label: "!1G" },
    { name: "g2", dir: "in", side: "top", at: 80, label: "!2G" },
    { name: "a", dir: "in", side: "bottom", at: 40, label: "A" },
    { name: "b", dir: "in", side: "bottom", at: 70, label: "B" },
    { name: "y1", dir: "out", side: "right", at: 50, label: "1Y" },
    { name: "y2", dir: "out", side: "right", at: 140, label: "2Y" },
  ],
  outputs: (i) => {
    const sel = selIndex(i, ["a", "b"]);
    const section = (g: string, prefix: string): Bit => {
      const strobe = bitOf(i, g);
      if (strobe === ONE) return ZERO;
      if (strobe !== ZERO || sel === null) return UNK;
      return bitOf(i, `${prefix}${sel}`);
    };
    return { y1: one(section("g1", "i1_")), y2: one(section("g2", "i2_")) };
  },
  doc: "B is the MSB of the shared select. Section 1 routes 1C0–1C3 to 1Y, section 2 routes 2C0–2C3 to 2Y. Each strobe (1G̅, 2G̅) is active low; a disabled section outputs 0. A full adder fits on one chip: select = A B, section 1 produces SUM and section 2 produces COUT.",
});

def({
  type: "ic74138",
  name: "IC 74138 — 3:8 Decoder / Demultiplexer",
  category: "ic",
  blurb: "3-to-8 line decoder with active-low outputs and enables G1, G̅2A, G̅2B.",
  w: 100,
  h: 180,
  shape: "chip",
  pins: [
    { name: "a", dir: "in", side: "left", at: 20, label: "A" },
    { name: "b", dir: "in", side: "left", at: 40, label: "B" },
    { name: "c", dir: "in", side: "left", at: 60, label: "C" },
    { name: "g1", dir: "in", side: "left", at: 100, label: "G1" },
    { name: "g2a", dir: "in", side: "left", at: 120, label: "!G2A" },
    { name: "g2b", dir: "in", side: "left", at: 140, label: "!G2B" },
    ...range(8).map((k): PinDef => ({ name: `y${k}`, dir: "out", side: "right", at: 20 + 20 * k, label: `!Y${k}` })),
  ],
  outputs: (i) => {
    const g1 = bitOf(i, "g1");
    const g2a = bitOf(i, "g2a");
    const g2b = bitOf(i, "g2b");
    const out: Record<string, Bus> = {};
    const disabled = g1 === ZERO || g2a === ONE || g2b === ONE;
    const enabled = g1 === ONE && g2a === ZERO && g2b === ZERO;
    const sel = selIndex(i, ["a", "b", "c"]);
    for (let k = 0; k < 8; k++) {
      if (disabled) out[`y${k}`] = one(ONE);
      else if (!enabled || sel === null) out[`y${k}`] = one(UNK);
      else out[`y${k}`] = one(k === sel ? ZERO : ONE);
    }
    return out;
  },
  doc: "C is the MSB. The chip is enabled only when G1 = 1, G̅2A = 0 and G̅2B = 0; the selected output then goes LOW and all others stay HIGH. Because outputs are active low, a NAND gate over the chosen outputs gives the OR of those minterms: SUM = NAND(Y̅1, Y̅2, Y̅4, Y̅7). Two 74138s cascade into a 4:16 decoder by using the 4th variable on G1 of one chip and G̅2A of the other.",
});

def({
  type: "ic74148",
  name: "IC 74148 — 8:3 Priority Encoder",
  category: "ic",
  blurb: "Encodes the highest-numbered active-low input; outputs A̅2A̅1A̅0, G̅S and E̅O.",
  w: 110,
  h: 210,
  shape: "chip",
  pins: [
    ...range(8).map((k): PinDef => ({ name: `i${k}`, dir: "in", side: "left", at: 20 + 20 * k, label: `!${k}` })),
    { name: "ei", dir: "in", side: "left", at: 190, label: "!EI" },
    { name: "a0", dir: "out", side: "right", at: 30, label: "!A0" },
    { name: "a1", dir: "out", side: "right", at: 50, label: "!A1" },
    { name: "a2", dir: "out", side: "right", at: 70, label: "!A2" },
    { name: "gs", dir: "out", side: "right", at: 120, label: "!GS" },
    { name: "eo", dir: "out", side: "right", at: 150, label: "!EO" },
  ],
  outputs: (i) => {
    const all = (v: Bit) => ({ a0: one(v), a1: one(v), a2: one(v), gs: one(v), eo: one(v) });
    const ei = bitOf(i, "ei");
    if (ei === ONE) return all(ONE);
    if (ei !== ZERO) return all(UNK);
    for (let k = 7; k >= 0; k--) {
      const b = bitOf(i, `i${k}`);
      if (b === ONE) continue;
      if (b !== ZERO) return all(UNK);
      const code = 7 - k; // outputs are active low
      return {
        a0: one(code & 1 ? ONE : ZERO),
        a1: one(code & 2 ? ONE : ZERO),
        a2: one(code & 4 ? ONE : ZERO),
        gs: one(ZERO),
        eo: one(ONE),
      };
    }
    return { a0: one(ONE), a1: one(ONE), a2: one(ONE), gs: one(ONE), eo: one(ZERO) };
  },
  doc: "All inputs and outputs are active low. With E̅I = 0, the highest-numbered input that is LOW is encoded in inverted binary on A̅2 A̅1 A̅0 (input 7 → 000, input 0 → 111), G̅S goes LOW and E̅O goes HIGH. If no input is active, A = 111, G̅S = 1 and E̅O = 0, so E̅O can enable a lower-priority chip in a cascade. With E̅I = 1 every output is HIGH.",
});

def({
  type: "ic7476",
  name: "IC 7476 — Master-Slave JK Flip-Flop (½)",
  category: "ic",
  blurb: "MS-JK flip-flop: output changes on the falling clock edge; active-low P̅R̅E̅ and C̅L̅R̅.",
  w: 100,
  h: 80,
  shape: "chip",
  stateful: true,
  clockPins: ["clk"],
  params: [{ name: "label", label: "Signal name", kind: "text", default: "" }],
  pins: [
    { name: "j", dir: "in", side: "left", at: 20, label: "J" },
    { name: "clk", dir: "in", side: "left", at: 40, clock: true, label: "CLK" },
    { name: "k", dir: "in", side: "left", at: 60, label: "K" },
    { name: "pre", dir: "in", side: "top", at: 50, label: "!PRE" },
    { name: "clr", dir: "in", side: "bottom", at: 50, label: "!CLR" },
    { name: "q", dir: "out", side: "right", at: 20, label: "Q" },
    { name: "qn", dir: "out", side: "right", at: 60, label: "!Q" },
  ],
  initState: () => ({ q: ZERO as Bit, both: false }),
  outputs: (_i, _p, st) => {
    const s = st as { q: Bit; both?: boolean };
    if (s.both) return { q: one(ONE), qn: one(ONE) };
    return { q: one(s.q), qn: one(not(s.q)) };
  },
  update: (i, _p, st, edges) => {
    const s = st as { q: Bit; both?: boolean };
    const pre = bitOf(i, "pre");
    const clr = bitOf(i, "clr");
    // Asynchronous inputs override the clock (datasheet function table).
    if (pre === ZERO && clr === ZERO) return { q: ONE, both: true };
    if (pre === ZERO) return { q: ONE, both: false };
    if (clr === ZERO) return { q: ZERO, both: false };
    if (edges.clk !== "fall") return { q: s.q, both: false };
    const j = bitOf(i, "j");
    const k = bitOf(i, "k");
    let next: Bit = s.q;
    if (j === ONE && k === ONE) next = not(s.q);
    else if (j === ONE && k === ZERO) next = ONE;
    else if (j === ZERO && k === ONE) next = ZERO;
    else if (j === ZERO && k === ZERO) next = s.q;
    else next = UNK;
    return { q: next, both: false };
  },
  monitor: (st) => [{ label: "Q", value: String((st as { q: Bit }).q === ONE ? 1 : (st as { q: Bit }).q === ZERO ? 0 : "X") }],
  doc: "One half of the 7476 package. The master latches J/K while CLK is high and the slave copies it when CLK falls, so Q changes on the falling edge. J = K = 1 toggles, J = 1 K = 0 sets, J = 0 K = 1 resets, J = K = 0 holds. P̅R̅E̅ and C̅L̅R̅ are asynchronous and active low. On a real trainer kit floating TTL inputs read HIGH; in the simulator a floating J or K is unknown (X), so tie them to Constant 1 explicitly.",
  reference: {
    inputs: ["P̅R̅E̅", "C̅L̅R̅", "CLK", "J K"],
    outputs: ["Q"],
    rows: [["0", "1", "x", "x x", "1"], ["1", "0", "x", "x x", "0"], ["1", "1", "↓", "0 0", "Q"], ["1", "1", "↓", "1 0", "1"], ["1", "1", "↓", "0 1", "0"], ["1", "1", "↓", "1 1", "Q̅"]],
  },
});

def({
  type: "ic7490",
  name: "IC 7490 — Decade Counter",
  category: "ic",
  blurb: "÷2 + ÷5 ripple counter (falling-edge) with reset-to-0 and set-to-9 inputs.",
  w: 110,
  h: 180,
  shape: "chip",
  stateful: true,
  clockPins: ["cka", "ckb"],
  params: [{ name: "label", label: "Signal name", kind: "text", default: "" }],
  pins: [
    { name: "cka", dir: "in", side: "left", at: 20, clock: true, label: "CKA" },
    { name: "ckb", dir: "in", side: "left", at: 50, clock: true, label: "CKB" },
    { name: "r01", dir: "in", side: "left", at: 90, label: "R0(1)" },
    { name: "r02", dir: "in", side: "left", at: 110, label: "R0(2)" },
    { name: "r91", dir: "in", side: "left", at: 140, label: "R9(1)" },
    { name: "r92", dir: "in", side: "left", at: 160, label: "R9(2)" },
    { name: "qa", dir: "out", side: "right", at: 30, label: "QA" },
    { name: "qb", dir: "out", side: "right", at: 60, label: "QB" },
    { name: "qc", dir: "out", side: "right", at: 90, label: "QC" },
    { name: "qd", dir: "out", side: "right", at: 120, label: "QD" },
  ],
  initState: () => ({ a: 0, b: 0 }),
  outputs: (_i, _p, st) => {
    const s = st as { a: number; b: number };
    const bit = (v: number) => one(v ? ONE : ZERO);
    return { qa: bit(s.a), qb: bit(s.b & 1), qc: bit((s.b >> 1) & 1), qd: bit((s.b >> 2) & 1) };
  },
  update: (i, _p, st, edges) => {
    const s = st as { a: number; b: number };
    const r9 = bitOf(i, "r91") === ONE && bitOf(i, "r92") === ONE;
    const r0 = bitOf(i, "r01") === ONE && bitOf(i, "r02") === ONE;
    if (r9) return { a: 1, b: 4 }; // set to 9 (1001)
    if (r0) return { a: 0, b: 0 }; // asynchronous reset to 0
    return {
      a: edges.cka === "fall" ? 1 - s.a : s.a,
      b: edges.ckb === "fall" ? (s.b + 1) % 5 : s.b,
    };
  },
  monitor: (st) => {
    const s = st as { a: number; b: number };
    return [{ label: "Count (QD QC QB QA)", value: String(s.a + 2 * s.b) }];
  },
  doc: "Two independent counters in one package: QA is a ÷2 stage clocked by CKA, and QB QC QD form a ÷5 stage clocked by CKB. Both count on the falling edge. Wire QA → CKB and clock CKA to get a BCD decade counter (0–9). R0(1)·R0(2) = 1 resets to 0 asynchronously, and R9(1)·R9(2) = 1 sets 9 (R9 wins). For a modulo-N counter, feed back the outputs that are 1 at count N to R0(1) and R0(2): N = 6 uses QB and QC.",
});

/* ---------------- Combinational blocks ---------------- */

def({
  type: "halfadder",
  name: "Half Adder",
  category: "comb",
  blurb: "Adds two bits: S = A⊕B, C = A·B.",
  w: 80,
  h: 60,
  shape: "block",
  pins: [
    { name: "a", dir: "in", side: "left", at: 20 },
    { name: "b", dir: "in", side: "left", at: 40 },
    { name: "s", dir: "out", side: "right", at: 20 },
    { name: "c", dir: "out", side: "right", at: 40 },
  ],
  outputs: (i) => {
    const a = bitOf(i, "a");
    const b = bitOf(i, "b");
    return { s: one(xor(a, b)), c: one(and(a, b)) };
  },
  reference: {
    inputs: ["A", "B"],
    outputs: ["S", "C"],
    rows: [["0", "0", "0", "0"], ["0", "1", "1", "0"], ["1", "0", "1", "0"], ["1", "1", "0", "1"]],
  },
});

def({
  type: "fulladder",
  name: "Full Adder",
  category: "comb",
  blurb: "Adds three bits: S = A⊕B⊕Cin, Cout = majority(A,B,Cin).",
  w: 80,
  h: 80,
  shape: "block",
  pins: [
    { name: "a", dir: "in", side: "left", at: 20 },
    { name: "b", dir: "in", side: "left", at: 44 },
    { name: "cin", dir: "in", side: "left", at: 68 },
    { name: "s", dir: "out", side: "right", at: 20 },
    { name: "cout", dir: "out", side: "right", at: 56 },
  ],
  outputs: (i) => {
    const a = bitOf(i, "a");
    const b = bitOf(i, "b");
    const c = bitOf(i, "cin");
    return { s: one(xor(xor(a, b), c)), cout: one(or(and(a, b), and(c, or(a, b)))) };
  },
  reference: {
    inputs: ["A", "B", "Cin"],
    outputs: ["S", "Cout"],
    rows: [
      ["0", "0", "0", "0", "0"],
      ["0", "0", "1", "1", "0"],
      ["0", "1", "0", "1", "0"],
      ["0", "1", "1", "0", "1"],
      ["1", "0", "0", "1", "0"],
      ["1", "0", "1", "0", "1"],
      ["1", "1", "0", "0", "1"],
      ["1", "1", "1", "1", "1"],
    ],
  },
});

def({
  type: "adder",
  name: "Ripple-Carry Adder",
  category: "comb",
  blurb: "N-bit adder built as a ripple chain of full adders.",
  w: 110,
  h: 90,
  shape: "block",
  params: [{ name: "width", label: "Bit width", kind: "number", default: 4, min: 1, max: 16 }],
  pinsFor: (p) => {
    const w = width(p, "width", 4);
    return [
      { name: "a", dir: "in", side: "left", at: 24, width: w },
      { name: "b", dir: "in", side: "left", at: 52, width: w },
      { name: "cin", dir: "in", side: "left", at: 76 },
      { name: "sum", dir: "out", side: "right", at: 32, width: w },
      { name: "cout", dir: "out", side: "right", at: 66 },
    ];
  },
  pins: [
    { name: "a", dir: "in", side: "left", at: 24, width: 4 },
    { name: "b", dir: "in", side: "left", at: 52, width: 4 },
    { name: "cin", dir: "in", side: "left", at: 76 },
    { name: "sum", dir: "out", side: "right", at: 32, width: 4 },
    { name: "cout", dir: "out", side: "right", at: 66 },
  ],
  outputs: (i, p) => {
    const w = width(p, "width", 4);
    const r = addBus(inp(i, "a", w), inp(i, "b", w), bitOf(i, "cin"));
    return { sum: r.sum, cout: one(r.cout) };
  },
  doc: "Carry ripples through every stage, so the worst-case delay grows linearly with the width — the motivation for carry-lookahead adders.",
});

def({
  type: "mux",
  name: "Multiplexer",
  category: "comb",
  blurb: "Routes one of 2^n data inputs to the output, chosen by SEL.",
  w: 90,
  h: 100,
  shape: "block",
  params: [
    { name: "selects", label: "Select lines", kind: "select", default: 2, options: [{ value: 1, label: "1 (2:1)" }, { value: 2, label: "2 (4:1)" }, { value: 3, label: "3 (8:1)" }] },
    { name: "width", label: "Data width", kind: "number", default: 1, min: 1, max: 16 },
  ],
  pinsFor: (p) => {
    const n = Math.min(3, Math.max(1, Math.floor(num(p, "selects", 2))));
    const w = width(p, "width", 1);
    const count = 1 << n;
    const pins: PinDef[] = [];
    for (let i = 0; i < count; i++) pins.push({ name: `i${i}`, dir: "in", side: "left", at: 22 * i + 22, width: w });
    pins.push({ name: "sel", dir: "in", side: "bottom", at: p && w ? 45 : 45, width: n });
    pins.push({ name: "q", dir: "out", side: "right", at: (22 * count + 22) / 2, width: w });
    return pins;
  },
  pins: [
    { name: "i0", dir: "in", side: "left", at: 22 },
    { name: "i1", dir: "in", side: "left", at: 44 },
    { name: "i2", dir: "in", side: "left", at: 66 },
    { name: "i3", dir: "in", side: "left", at: 88 },
    { name: "sel", dir: "in", side: "bottom", at: 45, width: 2 },
    { name: "q", dir: "out", side: "right", at: 55 },
  ],
  outputs: (i, p) => {
    const n = Math.min(3, Math.max(1, Math.floor(num(p, "selects", 2))));
    const w = width(p, "width", 1);
    const count = 1 << n;
    const sel = inp(i, "sel", n);
    const idx = toNumber(sel);
    if (idx === null || idx < 0 || idx >= count) return { q: unknownBus(w) };
    return { q: inp(i, `i${idx}`, w) };
  },
  doc: "A 2^n:1 mux is a lookup table: any boolean function of n select variables can be realised by tying the data inputs to 0/1.",
});

def({
  type: "demux",
  name: "Demultiplexer / Decoder",
  category: "comb",
  blurb: "Steers the input to the output line selected by SEL (others get 0).",
  w: 90,
  h: 100,
  shape: "block",
  params: [
    { name: "selects", label: "Select lines", kind: "select", default: 2, options: [{ value: 1, label: "1 (1:2)" }, { value: 2, label: "2 (2:4)" }, { value: 3, label: "3 (3:8)" }] },
    { name: "width", label: "Data width", kind: "number", default: 1, min: 1, max: 16 },
    { name: "decode", label: "Decoder mode (output = 1 on selected line)", kind: "bool", default: false },
  ],
  pinsFor: (p) => {
    const n = Math.min(3, Math.max(1, Math.floor(num(p, "selects", 2))));
    const w = width(p, "width", 1);
    const count = 1 << n;
    const pins: PinDef[] = [{ name: "a", dir: "in", side: "left", at: 30, width: w }];
    pins.push({ name: "sel", dir: "in", side: "left", at: 62, width: n });
    pins.push({ name: "en", dir: "in", side: "top", at: 45 });
    for (let i = 0; i < count; i++) pins.push({ name: `o${i}`, dir: "out", side: "right", at: 22 * i + 22, width: w });
    return pins;
  },
  pins: [
    { name: "a", dir: "in", side: "left", at: 30 },
    { name: "sel", dir: "in", side: "left", at: 62, width: 2 },
    { name: "en", dir: "in", side: "top", at: 45 },
    { name: "o0", dir: "out", side: "right", at: 22 },
    { name: "o1", dir: "out", side: "right", at: 44 },
    { name: "o2", dir: "out", side: "right", at: 66 },
    { name: "o3", dir: "out", side: "right", at: 88 },
  ],
  outputs: (i, p) => {
    const n = Math.min(3, Math.max(1, Math.floor(num(p, "selects", 2))));
    const w = width(p, "width", 1);
    const count = 1 << n;
    const decodeMode = bool(p, "decode", false);
    const en = bitOf(i, "en");
    const idx = toNumber(inp(i, "sel", n));
    const out: Record<string, Bus> = {};
    const a = inp(i, "a", w);
    for (let k = 0; k < count; k++) {
      if (en === ZERO) out[`o${k}`] = busOf(w, ZERO);
      else if (idx === null) out[`o${k}`] = unknownBus(w);
      else if (decodeMode) out[`o${k}`] = busOf(w, k === idx ? ONE : ZERO);
      else out[`o${k}`] = k === idx ? a : busOf(w, ZERO);
    }
    return out;
  },
});

def({
  type: "comparator",
  name: "Magnitude Comparator",
  category: "comb",
  blurb: "Compares A and B, driving EQ / LT / GT (signed).",
  w: 100,
  h: 80,
  shape: "block",
  params: [{ name: "width", label: "Bit width", kind: "number", default: 4, min: 1, max: 16 }],
  pinsFor: (p) => {
    const w = width(p, "width", 4);
    return [
      { name: "a", dir: "in", side: "left", at: 24, width: w },
      { name: "b", dir: "in", side: "left", at: 52, width: w },
      { name: "eq", dir: "out", side: "right", at: 18 },
      { name: "lt", dir: "out", side: "right", at: 40 },
      { name: "gt", dir: "out", side: "right", at: 62 },
    ];
  },
  pins: [
    { name: "a", dir: "in", side: "left", at: 24, width: 4 },
    { name: "b", dir: "in", side: "left", at: 52, width: 4 },
    { name: "eq", dir: "out", side: "right", at: 18 },
    { name: "lt", dir: "out", side: "right", at: 40 },
    { name: "gt", dir: "out", side: "right", at: 62 },
  ],
  outputs: (i, p) => {
    const w = width(p, "width", 4);
    const c = compareSigned(inp(i, "a", w), inp(i, "b", w));
    if (c === null) return { eq: one(UNK), lt: one(UNK), gt: one(UNK) };
    return { eq: one(c === 0 ? ONE : ZERO), lt: one(c < 0 ? ONE : ZERO), gt: one(c > 0 ? ONE : ZERO) };
  },
});

function splitterPins(p: Params, dir: "out" | "in"): PinDef[] {
  const w = width(p, "width", 4, 8);
  const pins: PinDef[] = [];
  if (dir === "out") {
    pins.push({ name: "bus", dir: "in", side: "left", at: (20 * w + 20) / 2, width: w });
    for (let i = 0; i < w; i++) pins.push({ name: `b${i}`, dir: "out", side: "right", at: 20 * i + 20 });
  } else {
    for (let i = 0; i < w; i++) pins.push({ name: `b${i}`, dir: "in", side: "left", at: 20 * i + 20 });
    pins.push({ name: "bus", dir: "out", side: "right", at: (20 * w + 20) / 2, width: w });
  }
  return pins;
}

def({
  type: "splitter_out",
  name: "Bus Splitter (bus → bits)",
  category: "comb",
  blurb: "Fans a multi-bit bus out into individual 1-bit wires.",
  w: 70,
  h: 100,
  shape: "block",
  params: [{ name: "width", label: "Bit width", kind: "number", default: 4, min: 2, max: 8 }],
  pinsFor: (p) => splitterPins(p, "out"),
  pins: splitterPins({ width: 4 }, "out"),
  outputs: (i, p) => {
    const w = width(p, "width", 4, 8);
    const bus = inp(i, "bus", w);
    const out: Record<string, Bus> = {};
    for (let k = 0; k < w; k++) out[`b${k}`] = one(bus[k] ?? UNK);
    return out;
  },
});

def({
  type: "splitter_in",
  name: "Bus Joiner (bits → bus)",
  category: "comb",
  blurb: "Collects individual wires into one multi-bit bus.",
  w: 70,
  h: 100,
  shape: "block",
  params: [{ name: "width", label: "Bit width", kind: "number", default: 4, min: 2, max: 8 }],
  pinsFor: (p) => splitterPins(p, "in"),
  pins: splitterPins({ width: 4 }, "in"),
  outputs: (i, p) => {
    const w = width(p, "width", 4, 8);
    const out: Bus = busOf(w, ZERO);
    for (let k = 0; k < w; k++) out[k] = bitOf(i, `b${k}`);
    return { bus: out };
  },
});

/* ---------------- Sequential ---------------- */

def({
  type: "dlatch",
  name: "D Latch (level-sensitive)",
  category: "seq",
  blurb: "Transparent while EN=1; holds the last value when EN=0.",
  w: 90,
  h: 70,
  shape: "block",
  stateful: true,
  clockPins: ["en"],
  params: [{ name: "label", label: "Signal name", kind: "text", default: "" }],
  pins: [
    { name: "d", dir: "in", side: "left", at: 22 },
    { name: "en", dir: "in", side: "left", at: 48 },
    { name: "q", dir: "out", side: "right", at: 22 },
    { name: "qn", dir: "out", side: "right", at: 48, bubble: true },
  ],
  initState: () => ({ q: UNK as Bit }),
  outputs: (_i, _p, st) => {
    const q = (st as { q: Bit }).q;
    return { q: one(q), qn: one(not(q)) };
  },
  update: (i, _p, st) => {
    const en = bitOf(i, "en");
    if (en !== ONE) return st;
    const d = bitOf(i, "d");
    const q = (st as { q: Bit }).q;
    return q === d ? st : { q: d };
  },
  doc: "Level-sensitive: the output follows D for the whole time EN is high (that is why it is a latch, not a flip-flop).",
});

def({
  type: "srlatch",
  name: "SR Latch",
  category: "seq",
  blurb: "Set/Reset memory cell. S=R=1 is the forbidden combination → X.",
  w: 90,
  h: 70,
  shape: "block",
  stateful: true,
  clockPins: [],
  params: [{ name: "mode", label: "Implementation", kind: "select", default: "nor", options: [{ value: "nor", label: "NOR (S,R active high)" }, { value: "nand", label: "NAND (S̄,R̄ active low)" }] }],
  pins: [
    { name: "s", dir: "in", side: "left", at: 22 },
    { name: "r", dir: "in", side: "left", at: 48 },
    { name: "q", dir: "out", side: "right", at: 22 },
    { name: "qn", dir: "out", side: "right", at: 48, bubble: true },
  ],
  initState: () => ({ q: UNK as Bit }),
  outputs: (_i, _p, st) => {
    const q = (st as { q: Bit }).q;
    return { q: one(q), qn: one(not(q)) };
  },
  update: (i, p, st) => {
    const nandMode = str(p, "mode", "nor") === "nand";
    let s = bitOf(i, "s");
    let r = bitOf(i, "r");
    if (nandMode) {
      s = not(s);
      r = not(r);
    }
    const cur = (st as { q: Bit }).q;
    let next: Bit = cur;
    if (s === ONE && r === ONE) next = UNK;
    else if (s === ONE) next = ONE;
    else if (r === ONE) next = ZERO;
    else if (s === UNK || r === UNK) next = cur === UNK ? UNK : cur;
    return next === cur ? st : { q: next };
  },
  doc: "S=R=1 forces both outputs to the same level, which breaks the complementary invariant; the simulator therefore reports X instead of pretending.",
});

def({
  type: "dff",
  name: "D Flip-Flop",
  category: "seq",
  blurb: "Edge-triggered: Q samples D on the active clock edge.",
  w: 90,
  h: 90,
  shape: "block",
  stateful: true,
  clockPins: ["clk"],
  params: [
    { name: "edge", label: "Trigger", kind: "select", default: "rise", options: [{ value: "rise", label: "Rising edge" }, { value: "fall", label: "Falling edge" }] },
    { name: "label", label: "Signal name", kind: "text", default: "" },
  ],
  pins: [
    { name: "d", dir: "in", side: "left", at: 24 },
    { name: "clk", dir: "in", side: "left", at: 50, clock: true },
    { name: "clr", dir: "in", side: "left", at: 74, bubble: true },
    { name: "q", dir: "out", side: "right", at: 30 },
    { name: "qn", dir: "out", side: "right", at: 62, bubble: true },
  ],
  initState: () => ({ q: ZERO as Bit }),
  outputs: (_i, _p, st) => {
    const q = (st as { q: Bit }).q;
    return { q: one(q), qn: one(not(q)) };
  },
  update: (i, p, st, edges) => {
    if (bitOf(i, "clr") === ONE) return { q: ZERO };
    const want = str(p, "edge", "rise") === "fall" ? "fall" : "rise";
    if (edges.clk !== want) return st;
    const d = bitOf(i, "d");
    return (st as { q: Bit }).q === d ? st : { q: d };
  },
  doc: "Asynchronous CLR wins over the clock edge — that is how a global reset is wired in real designs.",
});

def({
  type: "tff",
  name: "T Flip-Flop (toggle)",
  category: "seq",
  blurb: "Toggles Q on every active clock edge while T=1.",
  w: 90,
  h: 90,
  shape: "block",
  stateful: true,
  clockPins: ["clk"],
  pins: [
    { name: "t", dir: "in", side: "left", at: 24 },
    { name: "clk", dir: "in", side: "left", at: 50, clock: true },
    { name: "clr", dir: "in", side: "left", at: 74, bubble: true },
    { name: "q", dir: "out", side: "right", at: 30 },
    { name: "qn", dir: "out", side: "right", at: 62, bubble: true },
  ],
  initState: () => ({ q: ZERO as Bit }),
  outputs: (_i, _p, st) => {
    const q = (st as { q: Bit }).q;
    return { q: one(q), qn: one(not(q)) };
  },
  update: (i, _p, st, edges) => {
    if (bitOf(i, "clr") === ONE) return { q: ZERO };
    if (edges.clk !== "rise") return st;
    if (bitOf(i, "t") !== ONE) return st;
    return { q: not((st as { q: Bit }).q) };
  },
  doc: "Chain toggle flip-flops with Q̄ → next T and you get a binary ripple counter; each stage divides the clock by two.",
});

def({
  type: "jkff",
  name: "JK Flip-Flop",
  category: "seq",
  blurb: "J/K memory element; J=K=1 toggles (no forbidden state).",
  w: 90,
  h: 90,
  shape: "block",
  stateful: true,
  clockPins: ["clk"],
  pins: [
    { name: "j", dir: "in", side: "left", at: 22 },
    { name: "clk", dir: "in", side: "left", at: 46, clock: true },
    { name: "k", dir: "in", side: "left", at: 70 },
    { name: "q", dir: "out", side: "right", at: 30 },
    { name: "qn", dir: "out", side: "right", at: 62, bubble: true },
  ],
  initState: () => ({ q: ZERO as Bit }),
  outputs: (_i, _p, st) => {
    const q = (st as { q: Bit }).q;
    return { q: one(q), qn: one(not(q)) };
  },
  update: (i, _p, st, edges) => {
    if (edges.clk !== "rise") return st;
    const j = bitOf(i, "j");
    const k = bitOf(i, "k");
    const q = (st as { q: Bit }).q;
    let next = q;
    if (j === ONE && k === ONE) next = not(q);
    else if (j === ONE) next = ONE;
    else if (k === ONE) next = ZERO;
    else if (j === UNK || k === UNK) next = UNK;
    return next === q ? st : { q: next };
  },
});

def({
  type: "register",
  name: "N-bit Register",
  category: "seq",
  blurb: "Parallel register with load enable and asynchronous clear.",
  w: 110,
  h: 100,
  shape: "block",
  stateful: true,
  clockPins: ["clk"],
  params: [
    { name: "width", label: "Bit width", kind: "number", default: 4, min: 1, max: 16 },
    { name: "label", label: "Signal name", kind: "text", default: "R" },
  ],
  pinsFor: (p) => {
    const w = width(p, "width", 4);
    return [
      { name: "d", dir: "in", side: "left", at: 26, width: w },
      { name: "clk", dir: "in", side: "left", at: 54, clock: true },
      { name: "en", dir: "in", side: "left", at: 78 },
      { name: "clr", dir: "in", side: "bottom", at: 55 },
      { name: "q", dir: "out", side: "right", at: 50, width: w },
    ];
  },
  pins: [
    { name: "d", dir: "in", side: "left", at: 26, width: 4 },
    { name: "clk", dir: "in", side: "left", at: 54, clock: true },
    { name: "en", dir: "in", side: "left", at: 78 },
    { name: "clr", dir: "in", side: "bottom", at: 55 },
    { name: "q", dir: "out", side: "right", at: 50, width: 4 },
  ],
  initState: (p) => ({ v: busOf(width(p, "width", 4), ZERO) }),
  outputs: (_i, p, st) => ({ q: (st as { v: Bus }).v.slice(0, width(p, "width", 4)) }),
  update: (i, p, st, edges) => {
    const w = width(p, "width", 4);
    if (bitOf(i, "clr") === ONE) return { v: busOf(w, ZERO) };
    if (edges.clk !== "rise") return st;
    if (bitOf(i, "en") !== ONE) return st;
    return { v: inp(i, "d", w).slice(0, w) };
  },
  monitor: (st, p) => [{ label: "Stored", value: toNumber((st as { v: Bus }).v)?.toString() ?? "unknown" }],
});

def({
  type: "counter",
  name: "Counter",
  category: "seq",
  blurb: "Synchronous up/down counter with enable, load and clear.",
  w: 120,
  h: 130,
  shape: "block",
  stateful: true,
  clockPins: ["clk"],
  params: [
    { name: "width", label: "Bit width", kind: "number", default: 4, min: 1, max: 16 },
    { name: "dir", label: "Direction", kind: "select", default: "up", options: [{ value: "up", label: "Count up" }, { value: "down", label: "Count down" }] },
    { name: "modulus", label: "Modulus (0 = 2^n)", kind: "number", default: 0, min: 0, max: 65535 },
  ],
  pinsFor: (p) => {
    const w = width(p, "width", 4);
    return [
      { name: "clk", dir: "in", side: "left", at: 26, clock: true },
      { name: "en", dir: "in", side: "left", at: 52 },
      { name: "load", dir: "in", side: "left", at: 78 },
      { name: "d", dir: "in", side: "left", at: 104, width: w },
      { name: "clr", dir: "in", side: "bottom", at: 60 },
      { name: "q", dir: "out", side: "right", at: 45, width: w },
      { name: "tc", dir: "out", side: "right", at: 90, label: "TC" },
    ];
  },
  pins: [
    { name: "clk", dir: "in", side: "left", at: 26, clock: true },
    { name: "en", dir: "in", side: "left", at: 52 },
    { name: "load", dir: "in", side: "left", at: 78 },
    { name: "d", dir: "in", side: "left", at: 104, width: 4 },
    { name: "clr", dir: "in", side: "bottom", at: 60 },
    { name: "q", dir: "out", side: "right", at: 45, width: 4 },
    { name: "tc", dir: "out", side: "right", at: 90 },
  ],
  initState: () => ({ v: ZERO as Bit, tc: ZERO as Bit, count: 0 }),
  outputs: (i, p, st) => {
    const w = width(p, "width", 4);
    const s = st as { count: number; tc?: Bit };
    return { q: fromNumber(s.count ?? 0, w), tc: one((s.tc ?? ZERO) as Bit) };
  },
  update: (i, p, st, edges) => {
    const w = width(p, "width", 4);
    const s = st as { count: number; tc: Bit };
    if (bitOf(i, "clr") === ONE) return { count: 0, tc: ZERO };
    if (edges.clk !== "rise") return st;
    if (bitOf(i, "load") === ONE) {
      const d = toNumber(inp(i, "d", w));
      return { count: d === null ? 0 : d, tc: ZERO };
    }
    if (bitOf(i, "en") !== ONE) return st;
    const mod = num(p, "modulus", 0);
    const max = mod > 0 ? mod : 1 << w;
    const dir = str(p, "dir", "up") === "down" ? -1 : 1;
    let next = s.count + dir;
    if (next < 0) next = max - 1;
    const tc = next >= max ? ONE : ZERO;
    next = next % max;
    return { count: next, tc };
  },
  monitor: (st) => [{ label: "Count", value: String((st as { count: number }).count ?? 0) }],
  doc: "A synchronous counter updates every stage on the same clock edge, so its delay does not accumulate with width the way a ripple counter's does.",
});

def({
  type: "shiftreg",
  name: "Shift Register",
  category: "seq",
  blurb: "Serial-in / parallel-out shift register with parallel load.",
  w: 130,
  h: 140,
  shape: "block",
  stateful: true,
  clockPins: ["clk"],
  params: [
    { name: "width", label: "Bit width", kind: "number", default: 4, min: 1, max: 16 },
    { name: "dir", label: "Shift direction", kind: "select", default: "left", options: [{ value: "left", label: "Left (MSB first out)" }, { value: "right", label: "Right" }] },
  ],
  pinsFor: (p) => {
    const w = width(p, "width", 4);
    return [
      { name: "clk", dir: "in", side: "left", at: 26, clock: true },
      { name: "en", dir: "in", side: "left", at: 52 },
      { name: "load", dir: "in", side: "left", at: 78 },
      { name: "d", dir: "in", side: "left", at: 104, width: w },
      { name: "sin", dir: "in", side: "top", at: 40 },
      { name: "clr", dir: "in", side: "bottom", at: 40 },
      { name: "q", dir: "out", side: "right", at: 55, width: w },
      { name: "sout", dir: "out", side: "right", at: 100 },
    ];
  },
  pins: [
    { name: "clk", dir: "in", side: "left", at: 26, clock: true },
    { name: "en", dir: "in", side: "left", at: 52 },
    { name: "load", dir: "in", side: "left", at: 78 },
    { name: "d", dir: "in", side: "left", at: 104, width: 4 },
    { name: "sin", dir: "in", side: "top", at: 40 },
    { name: "clr", dir: "in", side: "bottom", at: 40 },
    { name: "q", dir: "out", side: "right", at: 55, width: 4 },
    { name: "sout", dir: "out", side: "right", at: 100 },
  ],
  initState: (p) => ({ v: busOf(width(p, "width", 4), ZERO) }),
  outputs: (_i, p, st) => {
    const w = width(p, "width", 4);
    const v = (st as { v: Bus }).v;
    const left = str(p, "dir", "left") === "left";
    return { q: v.slice(0, w), sout: one(left ? (v[w - 1] ?? ZERO) : (v[0] ?? ZERO)) };
  },
  update: (i, p, st, edges) => {
    const w = width(p, "width", 4);
    if (bitOf(i, "clr") === ONE) return { v: busOf(w, ZERO) };
    if (edges.clk !== "rise") return st;
    if (bitOf(i, "load") === ONE) return { v: inp(i, "d", w).slice(0, w) };
    if (bitOf(i, "en") !== ONE) return st;
    const cur = (st as { v: Bus }).v.slice(0, w);
    const sin = bitOf(i, "sin");
    const next = busOf(w, ZERO);
    if (str(p, "dir", "left") === "left") {
      for (let k = w - 1; k > 0; k--) next[k] = cur[k - 1];
      next[0] = sin;
    } else {
      for (let k = 0; k < w - 1; k++) next[k] = cur[k + 1];
      next[w - 1] = sin;
    }
    return { v: next };
  },
  monitor: (st) => [{ label: "Contents", value: String(toNumber((st as { v: Bus }).v) ?? "X") }],
});

/* ---------------- Memory & cache ---------------- */

function parseMemInit(text: string, size: number, w: number): number[] {
  const out = new Array(size).fill(0);
  const tokens = (text || "").split(/[\s,;]+/).filter(Boolean);
  tokens.forEach((t, i) => {
    if (i >= size) return;
    const v = /^0x/i.test(t) ? parseInt(t.slice(2), 16) : parseInt(t, 10);
    if (Number.isFinite(v)) out[i] = v & ((1 << w) - 1);
  });
  return out;
}

def({
  type: "ram",
  name: "RAM",
  category: "mem",
  blurb: "Synchronous write, asynchronous read memory.",
  w: 130,
  h: 110,
  shape: "chip",
  stateful: true,
  clockPins: ["clk"],
  params: [
    { name: "addrWidth", label: "Address lines", kind: "number", default: 3, min: 1, max: 10 },
    { name: "dataWidth", label: "Word size", kind: "number", default: 4, min: 1, max: 16 },
    { name: "init", label: "Initial contents (space separated)", kind: "text", default: "" },
  ],
  pinsFor: (p) => {
    const aw = width(p, "addrWidth", 3, 10);
    const dw = width(p, "dataWidth", 4);
    return [
      { name: "addr", dir: "in", side: "left", at: 28, width: aw },
      { name: "din", dir: "in", side: "left", at: 56, width: dw },
      { name: "we", dir: "in", side: "left", at: 82 },
      { name: "clk", dir: "in", side: "left", at: 100, clock: true },
      { name: "dout", dir: "out", side: "right", at: 55, width: dw },
    ];
  },
  pins: [
    { name: "addr", dir: "in", side: "left", at: 28, width: 3 },
    { name: "din", dir: "in", side: "left", at: 56, width: 4 },
    { name: "we", dir: "in", side: "left", at: 82 },
    { name: "clk", dir: "in", side: "left", at: 100, clock: true },
    { name: "dout", dir: "out", side: "right", at: 55, width: 4 },
  ],
  initState: (p) => {
    const size = 1 << width(p, "addrWidth", 3, 10);
    const dw = width(p, "dataWidth", 4);
    return { cells: parseMemInit(str(p, "init", ""), size, dw) };
  },
  outputs: (i, p, st) => {
    const aw = width(p, "addrWidth", 3, 10);
    const dw = width(p, "dataWidth", 4);
    const cells = (st as { cells: number[] }).cells;
    const a = toNumber(inp(i, "addr", aw));
    if (a === null || a < 0 || a >= cells.length) return { dout: unknownBus(dw) };
    return { dout: fromNumber(cells[a], dw) };
  },
  update: (i, p, st, edges) => {
    const aw = width(p, "addrWidth", 3, 10);
    const dw = width(p, "dataWidth", 4);
    if (edges.clk !== "rise") return st;
    if (bitOf(i, "we") !== ONE) return st;
    const a = toNumber(inp(i, "addr", aw));
    const d = toNumber(inp(i, "din", dw));
    if (a === null || d === null) return st;
    const cells = (st as { cells: number[] }).cells.slice();
    if (a >= 0 && a < cells.length) cells[a] = d & ((1 << dw) - 1);
    return { cells };
  },
  monitor: (st) => {
    const cells = (st as { cells: number[] }).cells || [];
    return [
      { label: "Words", value: String(cells.length) },
      { label: "Contents", value: cells.slice(0, 16).join(" ") },
    ];
  },
});

def({
  type: "rom",
  name: "ROM",
  category: "mem",
  blurb: "Read-only memory initialised from a list of words.",
  w: 120,
  h: 90,
  shape: "chip",
  params: [
    { name: "addrWidth", label: "Address lines", kind: "number", default: 3, min: 1, max: 10 },
    { name: "dataWidth", label: "Word size", kind: "number", default: 4, min: 1, max: 16 },
    { name: "init", label: "Contents (space separated)", kind: "text", default: "0 1 2 3 4 5 6 7" },
  ],
  pinsFor: (p) => {
    const aw = width(p, "addrWidth", 3, 10);
    const dw = width(p, "dataWidth", 4);
    return [
      { name: "addr", dir: "in", side: "left", at: 45, width: aw },
      { name: "dout", dir: "out", side: "right", at: 45, width: dw },
    ];
  },
  pins: [
    { name: "addr", dir: "in", side: "left", at: 45, width: 3 },
    { name: "dout", dir: "out", side: "right", at: 45, width: 4 },
  ],
  outputs: (i, p, st) => {
    const aw = width(p, "addrWidth", 3, 10);
    const dw = width(p, "dataWidth", 4);
    const cells = parseMemInit(str(p, "init", ""), 1 << aw, dw);
    const a = toNumber(inp(i, "addr", aw));
    if (a === null || a < 0 || a >= cells.length) return { dout: unknownBus(dw) };
    return { dout: fromNumber(cells[a], dw) };
  },
});

def({
  type: "cache",
  name: "Cache (direct-mapped / associative)",
  category: "mem",
  blurb: "Configurable cache with hit/miss counters and LRU or FIFO replacement.",
  w: 170,
  h: 130,
  shape: "chip",
  stateful: true,
  clockPins: ["clk"],
  params: [
    { name: "addrWidth", label: "Address width", kind: "number", default: 6, min: 3, max: 12 },
    { name: "dataWidth", label: "Word size", kind: "number", default: 8, min: 1, max: 16 },
    { name: "lines", label: "Cache lines", kind: "select", default: 4, options: [{ value: 2, label: "2" }, { value: 4, label: "4" }, { value: 8, label: "8" }, { value: 16, label: "16" }] },
    { name: "assoc", label: "Associativity (ways)", kind: "select", default: 1, options: [{ value: 1, label: "1 (direct mapped)" }, { value: 2, label: "2-way" }, { value: 4, label: "4-way" }, { value: 0, label: "Fully associative" }] },
    { name: "replace", label: "Replacement", kind: "select", default: "lru", options: [{ value: "lru", label: "LRU" }, { value: "fifo", label: "FIFO" }] },
  ],
  pinsFor: (p) => {
    const aw = width(p, "addrWidth", 6, 12);
    const dw = width(p, "dataWidth", 8);
    return [
      { name: "addr", dir: "in", side: "left", at: 28, width: aw },
      { name: "din", dir: "in", side: "left", at: 58, width: dw },
      { name: "we", dir: "in", side: "left", at: 84 },
      { name: "clk", dir: "in", side: "left", at: 108, clock: true },
      { name: "dout", dir: "out", side: "right", at: 34, width: dw },
      { name: "hit", dir: "out", side: "right", at: 74 },
      { name: "miss", dir: "out", side: "right", at: 98 },
    ];
  },
  pins: [
    { name: "addr", dir: "in", side: "left", at: 28, width: 6 },
    { name: "din", dir: "in", side: "left", at: 58, width: 8 },
    { name: "we", dir: "in", side: "left", at: 84 },
    { name: "clk", dir: "in", side: "left", at: 108, clock: true },
    { name: "dout", dir: "out", side: "right", at: 34, width: 8 },
    { name: "hit", dir: "out", side: "right", at: 74 },
    { name: "miss", dir: "out", side: "right", at: 98 },
  ],
  initState: (p) => {
    const lines = num(p, "lines", 4);
    return { valid: new Array(lines).fill(false), tags: new Array(lines).fill(0), data: new Array(lines).fill(0), age: new Array(lines).fill(0), hits: 0, misses: 0, dout: 0, hit: false, clock: 0, lastAddr: -1 };
  },
  outputs: (i, p, st) => {
    const dw = width(p, "dataWidth", 8);
    const s = st as { dout: number; hit: boolean; lastAddr?: number; clock?: number };
    const accessed = (s.clock ?? 0) > 0;
    return {
      dout: fromNumber(s.dout ?? 0, dw),
      hit: one(accessed && s.hit ? ONE : ZERO),
      miss: one(accessed && !s.hit ? ONE : ZERO),
    };
  },
  update: (i, p, st, edges) => {
    if (edges.clk !== "rise") return st;
    const aw = width(p, "addrWidth", 6, 12);
    const dw = width(p, "dataWidth", 8);
    const lines = Math.max(1, num(p, "lines", 4));
    const assocRaw = num(p, "assoc", 1);
    const assoc = assocRaw === 0 ? lines : Math.min(lines, Math.max(1, assocRaw));
    const sets = Math.max(1, lines / assoc);
    const indexBits = Math.round(Math.log2(sets));
    const addr = toNumber(inp(i, "addr", aw));
    if (addr === null) return st;
    const s = st as { valid: boolean[]; tags: number[]; data: number[]; age: number[]; hits: number; misses: number; dout: number; hit: boolean; clock: number; lastAddr: number };
    const index = sets === 1 ? 0 : addr & (sets - 1);
    const tag = addr >> indexBits;
    const wayStart = index * assoc;
    const valid = s.valid.slice();
    const tags = s.tags.slice();
    const data = s.data.slice();
    const age = s.age.slice();
    let hit = false;
    let hitWay = -1;
    for (let w = wayStart; w < wayStart + assoc; w++) {
      if (valid[w] && tags[w] === tag) {
        hit = true;
        hitWay = w;
        break;
      }
    }
    let dout = s.dout;
    if (hit) {
      dout = data[hitWay] & ((1 << dw) - 1);
      if (bitOf(i, "we") === ONE) {
        const d = toNumber(inp(i, "din", dw));
        if (d !== null) data[hitWay] = d & ((1 << dw) - 1);
      }
      // LRU refreshes a line on every hit; FIFO only ever ages by insertion order.
      const lru = str(p, "replace", "lru") !== "fifo";
      if (lru) age[hitWay] = 0;
      for (let w = wayStart; w < wayStart + assoc; w++) if (!(lru && w === hitWay)) age[w] += 1;
    } else {
      // Miss: pick a victim line, "fetch from main memory" (deterministic fill).
      let victim = -1;
      for (let w = wayStart; w < wayStart + assoc; w++) if (!valid[w]) { victim = w; break; }
      if (victim === -1) {
        if (str(p, "replace", "lru") === "fifo") {
          let best = wayStart;
          for (let w = wayStart; w < wayStart + assoc; w++) if (age[w] > age[best]) best = w;
          victim = best;
        } else {
          let best = wayStart;
          for (let w = wayStart; w < wayStart + assoc; w++) if (age[w] > age[best]) best = w;
          victim = best;
        }
      }
      const fill = (addr * 11 + 5) & ((1 << dw) - 1);
      const fetched = bitOf(i, "we") === ONE ? (toNumber(inp(i, "din", dw)) ?? fill) : fill;
      valid[victim] = true;
      tags[victim] = tag;
      data[victim] = fetched & ((1 << dw) - 1);
      age[victim] = 0;
      for (let w = wayStart; w < wayStart + assoc; w++) if (w !== victim) age[w] += 1;
      dout = data[victim] & ((1 << dw) - 1);
    }
    return {
      valid,
      tags,
      data,
      age,
      hits: s.hits + (hit ? 1 : 0),
      misses: s.misses + (hit ? 0 : 1),
      dout,
      hit,
      clock: (s.clock ?? 0) + 1,
      lastAddr: addr,
    };
  },
  monitor: (st) => {
    const s = st as { hits: number; misses: number; valid: boolean[]; tags: number[]; data: number[] };
    const total = (s.hits || 0) + (s.misses || 0);
    return [
      { label: "Hits", value: String(s.hits ?? 0) },
      { label: "Misses", value: String(s.misses ?? 0) },
      { label: "Hit rate", value: total ? `${((100 * (s.hits ?? 0)) / total).toFixed(1)} %` : "—" },
      { label: "Lines", value: (s.valid ?? []).map((v, i) => (v ? `[${i}] tag=${s.tags[i]} data=${s.data[i]}` : `[${i}] —`)).join("  ") },
    ];
  },
  doc: "Direct mapped: index bits select exactly one line, so two addresses with the same index thrash each other. Increase associativity to let a set hold several tags.",
});

/* ---------------- ALU ---------------- */

export const ALU_OPS = [
  { code: 0, name: "A + B", short: "ADD" },
  { code: 1, name: "A − B", short: "SUB" },
  { code: 2, name: "A AND B", short: "AND" },
  { code: 3, name: "A OR B", short: "OR" },
  { code: 4, name: "A XOR B", short: "XOR" },
  { code: 5, name: "NOT A", short: "NOT" },
  { code: 6, name: "A << B", short: "SHL" },
  { code: 7, name: "A >> B (arith)", short: "SHR" },
] as const;

export function aluCompute(a: Bus, b: Bus, op: number, cin: Bit, w: number) {
  const shift = toNumber(b) ?? 0;
  switch (op) {
    case 0: {
      const r = addBus(a, b, cin);
      return { res: r.sum, cout: r.cout };
    }
    case 1: {
      const r = subBus(a, b);
      return { res: r.diff, cout: r.borrow };
    }
    case 2:
      return { res: bitwise(a, b, and), cout: ZERO as Bit };
    case 3:
      return { res: bitwise(a, b, or), cout: ZERO as Bit };
    case 4:
      return { res: bitwise(a, b, xor), cout: ZERO as Bit };
    case 5:
      return { res: bitwiseUnary(a, not), cout: ZERO as Bit };
    case 6:
      return { res: shiftLeft(a, Math.min(shift, w), ZERO), cout: ZERO as Bit };
    case 7:
      return { res: shiftRightArith(a, Math.min(shift, w)), cout: ZERO as Bit };
    default:
      return { res: unknownBus(w), cout: UNK as Bit };
  }
}

def({
  type: "alu1",
  name: "1-bit ALU Slice",
  category: "alu",
  blurb: "One bit slice: add / logic / shift, selected by a 3-bit opcode.",
  w: 110,
  h: 100,
  shape: "alu",
  params: [{ name: "label", label: "Signal name", kind: "text", default: "ALU1" }],
  pins: [
    { name: "a", dir: "in", side: "left", at: 24 },
    { name: "b", dir: "in", side: "left", at: 50 },
    { name: "cin", dir: "in", side: "left", at: 76 },
    { name: "op", dir: "in", side: "bottom", at: 55, width: 3 },
    { name: "res", dir: "out", side: "right", at: 24 },
    { name: "cout", dir: "out", side: "right", at: 52 },
    { name: "zero", dir: "out", side: "right", at: 78 },
  ],
  outputs: (i) => {
    const op = toNumber(inp(i, "op", 3));
    const r = aluCompute(one(bitOf(i, "a")), one(bitOf(i, "b")), op === null ? -1 : op, bitOf(i, "cin"), 1);
    return { res: r.res, cout: one(r.cout), zero: one(isZero(r.res)) };
  },
});

def({
  type: "alu",
  name: "N-bit ALU",
  category: "alu",
  blurb: "Full ALU with ADD, SUB, AND, OR, XOR, NOT, SHL, SHR + flags.",
  w: 160,
  h: 140,
  shape: "alu",
  params: [
    { name: "width", label: "Bit width", kind: "number", default: 4, min: 1, max: 16 },
    { name: "label", label: "Signal name", kind: "text", default: "ALU" },
  ],
  pinsFor: (p) => {
    const w = width(p, "width", 4);
    return [
      { name: "a", dir: "in", side: "left", at: 32, width: w },
      { name: "b", dir: "in", side: "left", at: 72, width: w },
      { name: "cin", dir: "in", side: "left", at: 108 },
      { name: "op", dir: "in", side: "bottom", at: 80, width: 3 },
      { name: "res", dir: "out", side: "right", at: 34, width: w },
      { name: "cout", dir: "out", side: "right", at: 78 },
      { name: "zero", dir: "out", side: "right", at: 100 },
      { name: "neg", dir: "out", side: "right", at: 122 },
    ];
  },
  pins: [
    { name: "a", dir: "in", side: "left", at: 32, width: 4 },
    { name: "b", dir: "in", side: "left", at: 72, width: 4 },
    { name: "cin", dir: "in", side: "left", at: 108 },
    { name: "op", dir: "in", side: "bottom", at: 80, width: 3 },
    { name: "res", dir: "out", side: "right", at: 34, width: 4 },
    { name: "cout", dir: "out", side: "right", at: 78 },
    { name: "zero", dir: "out", side: "right", at: 100 },
    { name: "neg", dir: "out", side: "right", at: 122 },
  ],
  outputs: (i, p) => {
    const w = width(p, "width", 4);
    const op = toNumber(inp(i, "op", 3));
    const r = aluCompute(inp(i, "a", w), inp(i, "b", w), op === null ? -1 : op, bitOf(i, "cin"), w);
    const res = r.res.slice(0, w);
    return {
      res,
      cout: one(op === null ? UNK : r.cout),
      zero: one(isZero(res)),
      neg: one(res[w - 1] ?? UNK),
    };
  },
  doc: "Subtraction is performed as A + (NOT B) + 1 — the same adder hardware does both, which is why the opcode only has to flip B and the carry-in.",
  reference: { inputs: ["OP"], outputs: ["Function"], rows: ALU_OPS.map((o) => [String(o.code), o.name]) },
});

/* ---------------- Systems ---------------- */

def({
  type: "micro_cpu",
  name: "Single-cycle CPU (SBN machine)",
  category: "sys",
  blurb: "Fetch-decode-execute accumulator CPU with its own RAM and assembler.",
  w: 200,
  h: 190,
  shape: "chip",
  stateful: true,
  clockPins: ["clk"],
  params: [
    { name: "width", label: "Data width", kind: "number", default: 8, min: 4, max: 16 },
    { name: "memSize", label: "Memory words", kind: "number", default: 16, min: 8, max: 256 },
    { name: "program", label: "Program (assembly)", kind: "program", default: DEMO_PROGRAM },
  ],
  pinsFor: (p) => {
    const w = width(p, "width", 8);
    return [
      { name: "clk", dir: "in", side: "left", at: 40, clock: true },
      { name: "rst", dir: "in", side: "left", at: 76 },
      { name: "inport", dir: "in", side: "left", at: 120, width: w },
      { name: "pc", dir: "out", side: "right", at: 26, width: w },
      { name: "ir", dir: "out", side: "right", at: 52, width: w },
      { name: "acc", dir: "out", side: "right", at: 78, width: w },
      { name: "memaddr", dir: "out", side: "right", at: 104, width: w },
      { name: "memdata", dir: "out", side: "right", at: 130, width: w },
      { name: "outport", dir: "out", side: "right", at: 156, width: w },
      { name: "flags", dir: "out", side: "bottom", at: 60, width: 3 },
      { name: "halted", dir: "out", side: "bottom", at: 120 },
      { name: "phase", dir: "out", side: "top", at: 100, width: 2 },
    ];
  },
  pins: [
    { name: "clk", dir: "in", side: "left", at: 40, clock: true },
    { name: "rst", dir: "in", side: "left", at: 76 },
    { name: "inport", dir: "in", side: "left", at: 120, width: 8 },
    { name: "pc", dir: "out", side: "right", at: 26, width: 8 },
    { name: "ir", dir: "out", side: "right", at: 52, width: 8 },
    { name: "acc", dir: "out", side: "right", at: 78, width: 8 },
    { name: "memaddr", dir: "out", side: "right", at: 104, width: 8 },
    { name: "memdata", dir: "out", side: "right", at: 130, width: 8 },
    { name: "outport", dir: "out", side: "right", at: 156, width: 8 },
    { name: "flags", dir: "out", side: "bottom", at: 60, width: 3 },
    { name: "halted", dir: "out", side: "bottom", at: 120 },
    { name: "phase", dir: "out", side: "top", at: 100, width: 2 },
  ],
  initState: (p) => {
    const memSize = Math.min(256, Math.max(8, num(p, "memSize", 16)));
    const asm = assemble(str(p, "program", ""), memSize);
    return cpuInit(memSize, asm.code);
  },
  outputs: (i, p, st) => {
    const w = width(p, "width", 8);
    const s = st as CpuState;
    return {
      pc: fromNumber(s.pc, w),
      ir: fromNumber(s.ir, w),
      acc: fromNumber(s.acc, w),
      memaddr: fromNumber(s.memAddr, w),
      memdata: fromNumber(s.memData, w),
      outport: fromNumber(s.outPort, w),
      flags: [s.z ? ONE : ZERO, s.n ? ONE : ZERO, s.cout ? ONE : ZERO],
      halted: one(s.halted ? ONE : ZERO),
      phase: fromNumber(s.phase & 3, 2),
    };
  },
  update: (i, p, st, edges) => {
    const w = width(p, "width", 8);
    if (bitOf(i, "rst") === ONE) {
      const memSize = Math.min(256, Math.max(8, num(p, "memSize", 16)));
      const asm = assemble(str(p, "program", ""), memSize);
      return cpuInit(memSize, asm.code, toNumber(inp(i, "inport", w)) ?? 0);
    }
    if (edges.clk !== "rise") return st;
    const s = cpuStep(st as CpuState, w);
    s.inPort = toNumber(inp(i, "inport", w)) ?? s.inPort;
    return s;
  },
  monitor: (st, p) => {
    const s = st as CpuState;
    const memSize = Math.min(256, Math.max(8, num(p, "memSize", 16)));
    const asm = assemble(str(p, "program", ""), memSize);
    return [
      { label: "Cycle", value: String(s.cycles ?? 0) },
      { label: "Last instruction", value: `${s.lastMnemonic ?? "—"} @ ${String(s.pc ?? 0)}` },
      { label: "ACC", value: String(s.acc ?? 0) },
      { label: "Flags", value: `Z=${s.z ? 1 : 0} N=${s.n ? 1 : 0} C=${s.cout ? 1 : 0}` },
      { label: "Memory", value: (s.mem ?? []).map((m, idx) => `${idx}:${m}`).join(" ") },
      { label: "Assembler", value: asm.errors.length ? asm.errors.join(" | ") : "no errors" },
    ];
  },
  doc: "Each rising clock edge runs one complete instruction cycle: FETCH (PC → memory address), DECODE (opcode nibble), EXECUTE (ALU / memory), WRITEBACK (ACC, flags, next PC).",
});

def({
  type: "subcircuit",
  name: "Subcircuit Instance",
  category: "sys",
  blurb: "Hierarchical block: embeds a whole circuit with declared ports.",
  w: 140,
  h: 120,
  shape: "chip",
  params: [
    { name: "label", label: "Instance name", kind: "text", default: "SUB" },
    { name: "body", label: "Body (JSON)", kind: "program", default: '{"version":1,"name":"sub","components":[],"wires":[]}' },
  ],
  pinsFor: (p) => {
    const body = parseBody(str(p, "body", ""));
    const pins: PinDef[] = [];
    let inIdx = 0;
    let outIdx = 0;
    for (const c of body?.components ?? []) {
      if (c.type === "port_in") {
        pins.push({ name: `in_${inIdx}`, dir: "in", side: "left", at: 20 * inIdx + 30, width: Number(c.params?.width ?? 1), label: String(c.params?.label ?? `in${inIdx}`).slice(0, 8) });
        inIdx++;
      } else if (c.type === "port_out") {
        pins.push({ name: `out_${outIdx}`, dir: "out", side: "right", at: 20 * outIdx + 30, width: Number(c.params?.width ?? 1), label: String(c.params?.label ?? `out${outIdx}`).slice(0, 8) });
        outIdx++;
      }
    }
    if (!pins.length) pins.push({ name: "in_0", dir: "in", side: "left", at: 40 });
    return pins;
  },
  pins: [{ name: "in_0", dir: "in", side: "left", at: 40 }],
  outputs: () => ({}),
  doc: "Subcircuits are evaluated recursively by the simulator (maximum depth 4). Their ports are created automatically from the wires that crossed the selection boundary.",
});

interface BodyCircuit {
  components: { id: string; type: string; params?: Params }[];
}
function parseBody(text: string): BodyCircuit | null {
  try {
    const parsed = JSON.parse(text) as BodyCircuit;
    if (parsed && Array.isArray(parsed.components)) return parsed;
    return null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ *
 * Public accessors
 * ------------------------------------------------------------------ */

export const COMPONENTS: Record<string, CompDef> = Object.fromEntries(DEFS.map((d) => [d.type, d]));
export const COMPONENT_LIST: CompDef[] = DEFS;

export function getDef(type: string): CompDef | undefined {
  return COMPONENTS[type];
}

export const COMPONENT_CATEGORIES: Category[] = ["io", "gates", "ic", "comb", "seq", "mem", "alu", "sys"];

/** Searchable palette index (name + type + blurb). */
export function searchComponents(query: string): CompDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return COMPONENT_LIST;
  return COMPONENT_LIST.filter(
    (d) => d.name.toLowerCase().includes(q) || d.type.includes(q) || d.blurb.toLowerCase().includes(q) || d.category.includes(q),
  );
}

/** Width of a pin for a concrete component instance. */
export function instancePinWidth(def: CompDef, params: Params, pinName: string): number {
  const pin = getPins(def, params).find((p) => p.name === pinName);
  return pin ? pinWidth(pin, params) : 1;
}

export const LOGIC_HELPERS = { and, or, not, xor, reduceOr, orAll, andAll, busOf, unknownBus, toNumber, fromNumber };
