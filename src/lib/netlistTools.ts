/**
 * netlistTools.ts — engineering & pedagogical tools built on top of the
 * circuit model:
 *  1. Live combinational truth-table analyzer (sweeps switches on the canvas)
 *  2. Exact 2–4 variable Karnaugh-map / Quine-McCluskey SOP minimizer &
 *     one-click schematic synthesizer (AND-OR-NOT or NAND-only)
 *  3. Structural Verilog-2001 HDL netlist generator
 *  4. Crisp vector SVG schematic exporter for lab reports
 */
import { COMPONENTS, defaultParams, getPins, num, pinWidth, str } from "./components";
import { buildNetlist, circuitBounds, pinKey, uid, type Circuit, type CompInstance, type Wire } from "./circuit";
import { busToString, ONE, UNK, ZERO } from "./logic";
import { simulate } from "./simulate";
import { geometryOf, themeFor, busBit } from "../components/editor/render";

/* ================================================================== *
 * 1. Live Circuit Truth-Table Analyzer
 * ================================================================== */

export interface TruthSweep {
  inputs: string[];
  outputs: string[];
  rows: { ins: number[]; outs: string[] }[];
  truncated: boolean;
  hasSequential: boolean;
}

export function analyseCircuitTruthTable(circuit: Circuit): TruthSweep {
  const switches = circuit.components
    .filter((c) => c.type === "switch")
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const probes = circuit.components
    .filter((c) => c.type === "led" || c.type === "probe")
    .sort((a, b) => a.y - b.y || a.x - b.x);

  const hasSequential = circuit.components.some((c) => {
    const d = COMPONENTS[c.type];
    return d?.stateful && c.type !== "switch";
  });

  const truncated = switches.length > 6;
  const activeSwitches = switches.slice(0, 6);
  const inputs = activeSwitches.map((c, i) => str(c.params, "label", "") || c.label || `IN${i}`);
  const outputs = probes.map((c, i) => str(c.params, "label", "") || c.label || `OUT${i}`);

  if (!activeSwitches.length || !probes.length) {
    return { inputs, outputs, rows: [], truncated, hasSequential };
  }

  const total = 1 << activeSwitches.length;
  const rows: { ins: number[]; outs: string[] }[] = [];

  for (let mask = 0; mask < total; mask++) {
    const states: Record<string, unknown> = {};
    const ins: number[] = [];
    activeSwitches.forEach((sw, idx) => {
      const bit = (mask >> (activeSwitches.length - 1 - idx)) & 1;
      ins.push(bit);
      states[sw.id] = { value: bit ? ONE : ZERO };
    });
    const sim = simulate(circuit, { states, tick: -1, skipStaticChecks: true });
    const outs = probes.map((p) => {
      const v = sim.pinValues.get(pinKey(p.id, "in"));
      return v ? busToString(v) : "X";
    });
    rows.push({ ins, outs });
  }

  return { inputs, outputs, rows, truncated, hasSequential };
}

/* ================================================================== *
 * 2. Exact K-Map / Quine-McCluskey Minimizer & Circuit Synthesizer
 * ================================================================== */

export interface Implicant {
  /** Bit values where the implicant is fixed (0 or 1), or -1 for eliminated ("don't care") variable. */
  pattern: (-1 | 0 | 1)[];
  minterms: number[];
  term: string;
}

export interface MinimizedBoolean {
  vars: string[];
  expression: string;
  constant: 0 | 1 | null;
  implicants: Implicant[];
}

function implicantTerm(pattern: (-1 | 0 | 1)[], vars: string[]): string {
  const parts: string[] = [];
  pattern.forEach((v, i) => {
    if (v === 1) parts.push(vars[i]);
    else if (v === 0) parts.push(`${vars[i]}'`);
  });
  return parts.length ? parts.join("·") : "1";
}

function covers(pattern: (-1 | 0 | 1)[], minterm: number): boolean {
  const n = pattern.length;
  for (let i = 0; i < n; i++) {
    const bit = (minterm >> (n - 1 - i)) & 1;
    if (pattern[i] !== -1 && pattern[i] !== bit) return false;
  }
  return true;
}

/**
 * Exact Quine-McCluskey + minimal cover for 2..4 variables.
 * `values[m]` is 0, 1, or 2 for a don't-care (X): don't-cares may be covered
 * to make larger groups but never need to be covered.
 */
export function minimizeTruthColumn(vars: string[], values: (0 | 1 | 2)[]): MinimizedBoolean {
  const n = vars.length;
  const size = 1 << n;
  const ones: number[] = [];
  let zeros = 0;
  for (let m = 0; m < size; m++) {
    if (values[m] === 1) ones.push(m);
    else if (values[m] !== 2) zeros++;
  }
  if (ones.length === 0) {
    return { vars, expression: "0", constant: 0, implicants: [] };
  }
  if (zeros === 0) {
    const all: (-1 | 0 | 1)[] = new Array(n).fill(-1);
    return {
      vars,
      expression: "1",
      constant: 1,
      implicants: [{ pattern: all, minterms: Array.from({ length: size }, (_, i) => i), term: "1" }],
    };
  }

  // Generate all valid cube patterns (-1, 0, 1)^n (at most 3^4 = 81 cubes).
  // `minterms` lists every covered cell (1s and don't-cares) for display;
  // `onesCovered` is what the cover must account for.
  const validCubes: { pattern: (-1 | 0 | 1)[]; minterms: number[]; literals: number; onesCovered: number[] }[] = [];
  const totalCubes = Math.pow(3, n);
  for (let code = 0; code < totalCubes; code++) {
    let tmp = code;
    const pattern: (-1 | 0 | 1)[] = new Array(n);
    let literals = 0;
    for (let i = 0; i < n; i++) {
      const d = tmp % 3;
      tmp = Math.floor(tmp / 3);
      pattern[i] = d === 2 ? -1 : (d as 0 | 1);
      if (pattern[i] !== -1) literals++;
    }
    let ok = true;
    const covered: number[] = [];
    for (let m = 0; m < size; m++) {
      if (covers(pattern, m)) {
        if (values[m] !== 1 && values[m] !== 2) {
          ok = false;
          break;
        }
        covered.push(m);
      }
    }
    const onesCovered = covered.filter((m) => values[m] === 1);
    if (ok && covered.length > 0) {
      validCubes.push({ pattern, minterms: covered, literals, onesCovered });
    }
  }

  // Prime implicants (no strictly larger valid cube contains all its cells)
  // that cover at least one 1 — a group of only don't-cares is never needed.
  const primes = validCubes.filter(
    (c, idx) =>
      c.onesCovered.length > 0 &&
      !validCubes.some(
        (other, oIdx) =>
          oIdx !== idx &&
          other.minterms.length > c.minterms.length &&
          c.minterms.every((m) => other.minterms.includes(m)),
      ),
  );

  // Exact minimal cover search over prime implicants (very small for n <= 4)
  let bestChoice: typeof primes | null = null;
  let bestCost = Infinity;

  const essential: typeof primes = [];
  const remainingPrimes: typeof primes = [];
  const coveredSet = new Set<number>();

  for (const m of ones) {
    const holders = primes.filter((p) => p.onesCovered.includes(m));
    if (holders.length === 1 && !essential.includes(holders[0])) {
      essential.push(holders[0]);
      holders[0].onesCovered.forEach((x) => coveredSet.add(x));
    }
  }
  for (const p of primes) {
    if (!essential.includes(p) && p.onesCovered.some((m) => !coveredSet.has(m))) {
      remainingPrimes.push(p);
    }
  }

  const uncovered = ones.filter((m) => !coveredSet.has(m));
  if (uncovered.length === 0) {
    bestChoice = essential;
  } else {
    const limit = Math.min(remainingPrimes.length, 16);
    const pool = remainingPrimes.slice(0, limit);
    const combos = 1 << pool.length;
    for (let mask = 0; mask < combos; mask++) {
      let allCovered = true;
      for (const m of uncovered) {
        let hit = false;
        for (let b = 0; b < pool.length; b++) {
          if ((mask & (1 << b)) && pool[b].onesCovered.includes(m)) {
            hit = true;
            break;
          }
        }
        if (!hit) {
          allCovered = false;
          break;
        }
      }
      if (!allCovered) continue;
      const chosen = [...essential];
      for (let b = 0; b < pool.length; b++) if (mask & (1 << b)) chosen.push(pool[b]);
      const cost = chosen.length * 100 + chosen.reduce((s, c) => s + c.literals, 0);
      if (cost < bestCost) {
        bestCost = cost;
        bestChoice = chosen;
      }
    }
  }

  const implicants: Implicant[] = (bestChoice ?? primes.slice(0, 1)).map((c) => ({
    pattern: c.pattern,
    minterms: c.minterms,
    term: implicantTerm(c.pattern, vars),
  }));

  return {
    vars,
    expression: implicants.map((i) => i.term).join(" + "),
    constant: null,
    implicants,
  };
}

/** Gray-code row & column headers for rendering a 2-, 3-, or 4-variable K-Map. */
export function kmapLayout(varCount: 2 | 3 | 4): {
  rowVars: string;
  colVars: string;
  rowCodes: number[];
  colCodes: number[];
  rowLabels: string[];
  colLabels: string[];
  mintermAt: (r: number, c: number) => number;
} {
  if (varCount === 2) {
    return {
      rowVars: "A",
      colVars: "B",
      rowCodes: [0, 1],
      colCodes: [0, 1],
      rowLabels: ["0", "1"],
      colLabels: ["0", "1"],
      mintermAt: (r, c) => (r << 1) | c,
    };
  }
  if (varCount === 3) {
    const gray = [0, 1, 3, 2];
    return {
      rowVars: "A",
      colVars: "BC",
      rowCodes: [0, 1],
      colCodes: gray,
      rowLabels: ["0", "1"],
      colLabels: ["00", "01", "11", "10"],
      mintermAt: (r, c) => (r << 2) | gray[c],
    };
  }
  const gray = [0, 1, 3, 2];
  return {
    rowVars: "AB",
    colVars: "CD",
    rowCodes: gray,
    colCodes: gray,
    rowLabels: ["00", "01", "11", "10"],
    colLabels: ["00", "01", "11", "10"],
    mintermAt: (r, c) => (gray[r] << 2) | gray[c],
  };
}

/**
 * Synthesize a clean schematic Circuit from a MinimizedBoolean result.
 * Supports standard AND-OR-NOT gates or universal 2-input/N-input NAND-only!
 */
export function synthesizeBooleanCircuit(
  min: MinimizedBoolean,
  outputLabel = "F",
  nandOnly = false,
): Circuit {
  const comps: CompInstance[] = [];
  const wires: Wire[] = [];
  const add = (type: string, x: number, y: number, params: Record<string, string | number | boolean> = {}, label?: string) => {
    const def = COMPONENTS[type];
    const id = uid("s");
    comps.push({
      id,
      type,
      x,
      y,
      rot: 0,
      params: { ...defaultParams(def), ...params },
      label,
    });
    return id;
  };
  const connect = (fromComp: string, fromPin: string, toComp: string, toPin: string) => {
    wires.push({ id: uid("w"), from: { comp: fromComp, pin: fromPin }, to: { comp: toComp, pin: toPin } });
  };

  const swIds = min.vars.map((v, i) => add("switch", 60, 60 + i * 80, { label: v, value: 0 }, v));
  const outId = add("led", 780, 140, { label: outputLabel }, outputLabel);

  if (min.constant !== null) {
    const cId = add("constant", 420, 140, { value: min.constant, width: 1 });
    connect(cId, "q", outId, "in");
    return { version: 1, name: `Synthesized ${outputLabel} = ${min.expression}`, components: comps, wires };
  }

  // Build inverters only for variables that appear complemented
  const needInv = new Map<number, string>();
  min.implicants.forEach((imp) => {
    imp.pattern.forEach((val, idx) => {
      if (val === 0 && !needInv.has(idx)) {
        if (nandOnly) {
          const inv = add("nand", 220, 60 + idx * 80, { n: 2 });
          connect(swIds[idx], "q", inv, "i0");
          connect(swIds[idx], "q", inv, "i1");
          needInv.set(idx, inv);
        } else {
          const inv = add("not", 220, 60 + idx * 80);
          connect(swIds[idx], "q", inv, "i0");
          needInv.set(idx, inv);
        }
      }
    });
  });

  // Single implicant with 1 literal: wire directly (or buffer)
  if (min.implicants.length === 1) {
    const imp = min.implicants[0];
    const active = imp.pattern.map((v, idx) => ({ v, idx })).filter((x) => x.v !== -1);
    if (active.length === 1) {
      const item = active[0];
      const src = item.v === 1 ? swIds[item.idx] : needInv.get(item.idx)!;
      connect(src, "q", outId, "in");
      return { version: 1, name: `Synthesized ${outputLabel} = ${min.expression}`, components: comps, wires };
    }
  }

  // Product terms
  const termOutputs: string[] = [];
  min.implicants.forEach((imp, tIdx) => {
    const active = imp.pattern.map((v, idx) => ({ v, idx })).filter((x) => x.v !== -1);
    const y = 60 + tIdx * 100;
    if (active.length === 1) {
      const item = active[0];
      const src = item.v === 1 ? swIds[item.idx] : needInv.get(item.idx)!;
      if (nandOnly && min.implicants.length > 1) {
        // Under NAND-NAND SOP, a single literal feeding the final NAND must be inverted
        const inv = add("nand", 420, y, { n: 2 });
        connect(src, "q", inv, "i0");
        connect(src, "q", inv, "i1");
        termOutputs.push(inv);
      } else {
        termOutputs.push(src);
      }
    } else {
      const gateType = nandOnly ? "nand" : "and";
      const g = add(gateType, 420, y, { n: active.length });
      active.forEach((item, pinIdx) => {
        const src = item.v === 1 ? swIds[item.idx] : needInv.get(item.idx)!;
        connect(src, "q", g, `i${pinIdx}`);
      });
      if (nandOnly && min.implicants.length === 1) {
        // 1 product term in NAND-only needs double inversion to become AND
        const inv = add("nand", 580, y, { n: 2 });
        connect(g, "q", inv, "i0");
        connect(g, "q", inv, "i1");
        termOutputs.push(inv);
      } else {
        termOutputs.push(g);
      }
    }
  });

  if (termOutputs.length === 1) {
    connect(termOutputs[0], "q", outId, "in");
  } else {
    const sumGate = add(nandOnly ? "nand" : "or", 620, 100, { n: Math.min(8, termOutputs.length) });
    termOutputs.slice(0, 8).forEach((src, i) => connect(src, "q", sumGate, `i${i}`));
    connect(sumGate, "q", outId, "in");
  }

  return {
    version: 1,
    name: `${outputLabel} = ${min.expression}${nandOnly ? " (NAND-only)" : ""}`,
    components: comps,
    wires,
  };
}

/* ================================================================== *
 * 3. Structural Verilog-2001 Netlist Exporter
 * ================================================================== */

function sanitizeId(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_]/g, "_").replace(/^([0-9])/, "_$1");
  return cleaned || fallback;
}

export function circuitToVerilog(circuit: Circuit): string {
  const netlist = buildNetlist(circuit);
  const modName = sanitizeId(circuit.name.toLowerCase(), "logiclab_top");
  const netNames = new Map<string, { name: string; width: number }>();

  // Name nets cleanly: switches/LEDs/probes donate their signal name when possible
  const usedIds = new Set<string>(["clk"]);
  const unique = (base: string) => {
    const clean = sanitizeId(base, "n");
    if (!usedIds.has(clean)) {
      usedIds.add(clean);
      return clean;
    }
    let k = 2;
    while (usedIds.has(`${clean}_${k}`)) k++;
    usedIds.add(`${clean}_${k}`);
    return `${clean}_${k}`;
  };

  const inputs: { name: string; width: number; netId: string }[] = [];
  const outputs: { name: string; width: number; netId: string }[] = [];

  for (const comp of circuit.components) {
    const def = COMPONENTS[comp.type];
    if (!def) continue;
    if (comp.type === "switch" || comp.type === "clock" || comp.type === "port_in") {
      const label = unique(str(comp.params, "label", "") || comp.label || comp.type);
      const pin = getPins(def, comp.params)[0];
      const w = pinWidth(pin, comp.params);
      const net = netlist.netOfPin.get(pinKey(comp.id, pin.name));
      if (net) {
        netNames.set(net.id, { name: label, width: w });
        inputs.push({ name: label, width: w, netId: net.id });
      }
    } else if (comp.type === "led" || comp.type === "probe" || comp.type === "port_out") {
      const label = unique(str(comp.params, "label", "") || comp.label || "OUT");
      const pin = getPins(def, comp.params)[0];
      const w = pinWidth(pin, comp.params);
      const net = netlist.netOfPin.get(pinKey(comp.id, pin.name));
      if (net) {
        if (!netNames.has(net.id)) netNames.set(net.id, { name: label, width: w });
        outputs.push({ name: label, width: w, netId: net.id });
      }
    }
  }

  let wireSeq = 1;
  const internalWires: { name: string; width: number }[] = [];
  for (const net of netlist.nets) {
    if (netNames.has(net.id)) continue;
    const w = Math.max(1, ...net.pins.map((p) => p.width));
    const name = unique(`w${wireSeq++}`);
    netNames.set(net.id, { name, width: w });
    if (net.pins.length > 1) internalWires.push({ name, width: w });
  }

  const exprOfPin = (comp: CompInstance, pinName: string, defaultBit = "1'b0"): string => {
    const net = netlist.netOfPin.get(pinKey(comp.id, pinName));
    if (!net || net.pins.length <= 1) return defaultBit;
    return netNames.get(net.id)?.name ?? defaultBit;
  };

  const portDecls = [
    ...inputs.map((p) => `  input  wire ${p.width > 1 ? `[${p.width - 1}:0] ` : "      "}${p.name}`),
    ...outputs.map((p) => `  output wire ${p.width > 1 ? `[${p.width - 1}:0] ` : "      "}${p.name}`),
  ];

  const lines: string[] = [
    `// Generated by LogicLab — Structural Verilog-2001 Netlist`,
    `// Circuit: ${circuit.name} (${circuit.components.length} parts, ${circuit.wires.length} wires)`,
    `\`timescale 1ns / 1ps`,
    ``,
    `module ${modName} (`,
    portDecls.length ? portDecls.join(",\n") : "  // no top-level I/O switches or probes",
    `);`,
  ];

  if (internalWires.length) {
    lines.push("");
    for (const w of internalWires) {
      lines.push(`  wire ${w.width > 1 ? `[${w.width - 1}:0] ` : ""}${w.name};`);
    }
  }

  // Alias outputs if driven by an input/named net with a different identifier
  for (const out of outputs) {
    const netName = netNames.get(out.netId)?.name;
    if (netName && netName !== out.name) {
      lines.push(`  assign ${out.name} = ${netName};`);
    }
  }

  lines.push("");
  let u = 1;
  for (const comp of circuit.components) {
    const def = COMPONENTS[comp.type];
    if (!def) continue;
    if (["switch", "clock", "port_in", "led", "probe", "port_out"].includes(comp.type)) continue;
    const inst = `u${u++}`;
    const pins = getPins(def, comp.params);

    if (["and", "or", "nand", "nor", "xor", "xnor", "not", "buf"].includes(comp.type)) {
      const q = exprOfPin(comp, "q", "");
      if (!q) continue;
      const ins = pins.filter((p) => p.dir === "in").map((p) => exprOfPin(comp, p.name));
      lines.push(`  ${comp.type} ${inst} (${[q, ...ins].join(", ")});`);
    } else if (comp.type === "constant") {
      const q = exprOfPin(comp, "q", "");
      if (!q) continue;
      const w = num(comp.params, "width", 1);
      const val = num(comp.params, "value", 0);
      lines.push(`  assign ${q} = ${w}'d${val};`);
    } else if (comp.type === "tristate") {
      const q = exprOfPin(comp, "q", "");
      if (!q) continue;
      const w = num(comp.params, "width", 1);
      lines.push(`  assign ${q} = ${exprOfPin(comp, "en")} ? ${exprOfPin(comp, "a")} : ${w}'bz;`);
    } else if (comp.type === "halfadder") {
      const a = exprOfPin(comp, "a");
      const b = exprOfPin(comp, "b");
      const s = exprOfPin(comp, "s", "");
      const c = exprOfPin(comp, "c", "");
      if (s) lines.push(`  assign ${s} = ${a} ^ ${b}; // Half Adder ${inst}`);
      if (c) lines.push(`  assign ${c} = ${a} & ${b};`);
    } else if (comp.type === "fulladder") {
      const a = exprOfPin(comp, "a");
      const b = exprOfPin(comp, "b");
      const cin = exprOfPin(comp, "cin");
      const s = exprOfPin(comp, "s", "/* open */");
      const cout = exprOfPin(comp, "cout", "/* open */");
      lines.push(`  assign {${cout}, ${s}} = ${a} + ${b} + ${cin}; // Full Adder ${inst}`);
    } else if (comp.type === "adder") {
      const a = exprOfPin(comp, "a");
      const b = exprOfPin(comp, "b");
      const cin = exprOfPin(comp, "cin");
      const sum = exprOfPin(comp, "sum", "/* open */");
      const cout = exprOfPin(comp, "cout", "/* open */");
      lines.push(`  assign {${cout}, ${sum}} = ${a} + ${b} + ${cin}; // Ripple Adder ${inst}`);
    } else if (comp.type === "mux") {
      const q = exprOfPin(comp, "q", "");
      if (!q) continue;
      const sel = exprOfPin(comp, "sel");
      const n = 1 << num(comp.params, "selects", 2);
      let expr = exprOfPin(comp, `i${n - 1}`);
      for (let k = n - 2; k >= 0; k--) {
        expr = `(${sel} == ${k}) ? ${exprOfPin(comp, `i${k}`)} : (${expr})`;
      }
      lines.push(`  assign ${q} = ${expr};`);
    } else if (comp.type === "dff") {
      const qReg = `${inst}_q`;
      const d = exprOfPin(comp, "d");
      const clk = exprOfPin(comp, "clk");
      const clr = exprOfPin(comp, "clr");
      const q = exprOfPin(comp, "q", "");
      const qn = exprOfPin(comp, "qn", "");
      lines.push(`  reg ${qReg} = 1'b0;`);
      lines.push(`  always @(posedge ${clk} or posedge ${clr}) begin`);
      lines.push(`    if (${clr}) ${qReg} <= 1'b0;`);
      lines.push(`    else ${qReg} <= ${d};`);
      lines.push(`  end`);
      if (q) lines.push(`  assign ${q} = ${qReg};`);
      if (qn) lines.push(`  assign ${qn} = ~${qReg};`);
    } else if (comp.type === "alu" || comp.type === "alu1") {
      const a = exprOfPin(comp, "a");
      const b = exprOfPin(comp, "b");
      const op = exprOfPin(comp, "op");
      const res = exprOfPin(comp, "res", "");
      if (res) {
        lines.push(
          `  assign ${res} = (${op} == 3'd0) ? (${a} + ${b}) : (${op} == 3'd1) ? (${a} - ${b}) : (${op} == 3'd2) ? (${a} & ${b}) : (${op} == 3'd3) ? (${a} | ${b}) : (${op} == 3'd4) ? (${a} ^ ${b}) : ~${a};`,
        );
      }
    } else {
      const conns = pins.map((p) => `.${p.name}(${exprOfPin(comp, p.name, "")})`).join(", ");
      lines.push(`  ${comp.type} ${inst} (${conns});`);
    }
  }

  lines.push(`endmodule`, ``);
  return lines.join("\n");
}

/* ================================================================== *
 * 4. Clean Vector SVG Schematic Exporter
 * ================================================================== */

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function circuitToSvg(circuit: Circuit): string {
  const sim = simulate(circuit, { tick: -1 });
  const geo = geometryOf(circuit);
  const b = circuitBounds(circuit);
  const pad = 44;
  const vx = Math.floor(b.minX - pad);
  const vy = Math.floor(b.minY - pad);
  const vw = Math.max(320, Math.ceil(b.maxX - b.minX + pad * 2));
  const vh = Math.max(200, Math.ceil(b.maxY - b.minY + pad * 2));
  const t = themeFor("light", true);

  const out: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw}" height="${vh}" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif">`,
    `  <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="${t.bg}"/>`,
  ];

  // Wires
  for (const w of geo.wires) {
    const net = sim.netlist.netOfPin.get(w.from.key);
    const val = net ? sim.netValues.get(net.id) : undefined;
    const bit = busBit(val);
    const col = bit === ONE ? t.high : bit === ZERO ? t.low : bit === UNK ? t.x : t.z;
    const sw = (Math.max(w.from.width, w.to.width) > 1 ? 3.5 : 2.2).toFixed(1);
    const dash = bit === UNK ? ` stroke-dasharray="6 4"` : bit === 3 ? ` stroke-dasharray="2 5"` : "";
    const d = w.points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" ");
    out.push(`  <path d="${d}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${dash}/>`);
  }

  // Components
  for (const g of geo.comps) {
    const cx = g.x + g.bw / 2;
    const cy = g.y + g.bh / 2;
    for (const p of g.pins) {
      out.push(`  <line x1="${p.x}" y1="${p.y}" x2="${p.x - p.dx * 10}" y2="${p.y - p.dy * 10}" stroke="${t.stroke}" stroke-width="1.8"/>`);
    }
    out.push(`  <rect x="${g.x + 6}" y="${g.y + 6}" width="${g.bw - 12}" height="${g.bh - 12}" rx="6" fill="${t.body}" stroke="${t.stroke}" stroke-width="2"/>`);
    const title = g.label && ["switch", "led", "probe"].includes(g.def.type) ? "" : g.def.name.replace(/\s*\(.*\)$/, "");
    if (title) {
      out.push(`  <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="${t.text}">${esc(title)}</text>`);
    }
    if (["switch", "led", "probe", "constant"].includes(g.def.type) && g.pins[0]) {
      const val = sim.pinValues.get(g.pins[0].key) ?? sim.outValues.get(g.pins[0].key);
      const txt = val ? busToString(val) : "X";
      out.push(`  <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="12" font-weight="800" fill="${t.text}">${esc(txt)}</text>`);
    }
    if (g.label) {
      out.push(`  <text x="${cx}" y="${g.y + g.bh + 14}" text-anchor="middle" font-size="11" font-weight="700" fill="${t.muted}">${esc(g.label)}</text>`);
    }
    for (const p of g.pins) {
      out.push(`  <circle cx="${p.x}" cy="${p.y}" r="3.4" fill="${t.body}" stroke="${t.stroke}" stroke-width="1.6"/>`);
    }
  }

  out.push(`</svg>`);
  return out.join("\n");
}
