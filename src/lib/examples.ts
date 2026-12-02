/**
 * examples.ts — reference circuits shipped with the lab.
 *
 * Circuits are authored through a tiny builder so the geometry stays readable
 * and the generated documents are fully deterministic (important for tests).
 */
import { COMPONENTS, defaultParams, type Params } from "./components";
import { uid, type Circuit, type CompInstance, type Wire } from "./circuit";

class Builder {
  private comps: CompInstance[] = [];
  private wires: Wire[] = [];
  private n = 0;

  add(type: string, x: number, y: number, params: Params = {}, label?: string): string {
    const def = COMPONENTS[type];
    if (!def) throw new Error(`Unknown component type: ${type}`);
    const id = `n${++this.n}`;
    this.comps.push({
      id,
      type,
      x,
      y,
      rot: 0,
      params: { ...defaultParams(def), ...params },
      label,
    });
    return id;
  }

  connect(aId: string, aPin: string, bId: string, bPin: string): this {
    this.wires.push({ id: uid("w"), from: { comp: aId, pin: aPin }, to: { comp: bId, pin: bPin } });
    return this;
  }

  /** Wire every listed pin of `from` to the matching index pin of `to`. */
  done(name: string, description?: string): Circuit {
    return { version: 1, name, components: this.comps, wires: this.wires, description };
  }
}

const sw = (b: Builder, label: string, x: number, y: number, value = 0) =>
  b.add("switch", x, y, { label, value });
const led = (b: Builder, label: string, x: number, y: number) => b.add("led", x, y, { label });
const probe = (b: Builder, label: string, x: number, y: number, width: number) =>
  b.add("probe", x, y, { label, width });
const tie = (b: Builder, value: number, x: number, y: number) => b.add("constant", x, y, { value });

/* ------------------------------------------------------------------ */

function gatesPlayground(): Circuit {
  const b = new Builder();
  const a = sw(b, "A", 40, 80);
  const c = sw(b, "B", 40, 160);
  const gates = [
    { type: "and", label: "AND", y: 40 },
    { type: "or", label: "OR", y: 140 },
    { type: "xor", label: "XOR", y: 240 },
    { type: "nand", label: "NAND", y: 340 },
  ];
  gates.forEach((g, i) => {
    const id = b.add(g.type, 260, g.y, { n: 2 });
    b.connect(a, "q", id, "i0");
    b.connect(c, "q", id, "i1");
    const out = led(b, g.label, 480, g.y + 20);
    b.connect(id, "q", out, "in");
  });
  const inv = b.add("not", 260, 440);
  b.connect(a, "q", inv, "i0");
  const invOut = led(b, "NOT A", 480, 450);
  b.connect(inv, "q", invOut, "in");
  return b.done("Gate playground", "Two switches driving AND / OR / XOR / NAND / NOT with LED read-outs.");
}

function halfAdder(): Circuit {
  const b = new Builder();
  const a = sw(b, "A", 40, 70);
  const c = sw(b, "B", 40, 170);
  const x = b.add("xor", 260, 60);
  const and1 = b.add("and", 260, 190);
  b.connect(a, "q", x, "i0");
  b.connect(c, "q", x, "i1");
  b.connect(a, "q", and1, "i0");
  b.connect(c, "q", and1, "i1");
  const s = led(b, "SUM", 480, 70);
  const k = led(b, "CARRY", 480, 200);
  b.connect(x, "q", s, "in");
  b.connect(and1, "q", k, "in");
  return b.done("Half adder (from gates)", "SUM = A XOR B, CARRY = A AND B.");
}

function fullAdder(): Circuit {
  const b = new Builder();
  const a = sw(b, "A", 40, 60);
  const bb = sw(b, "B", 40, 140);
  const cin = sw(b, "CIN", 40, 220);
  const x1 = b.add("xor", 250, 60);
  const x2 = b.add("xor", 430, 100);
  const a1 = b.add("and", 430, 220);
  const a2 = b.add("and", 250, 180);
  const o1 = b.add("or", 640, 180);
  b.connect(a, "q", x1, "i0");
  b.connect(bb, "q", x1, "i1");
  b.connect(x1, "q", x2, "i0");
  b.connect(cin, "q", x2, "i1");
  b.connect(a, "q", a2, "i0");
  b.connect(bb, "q", a2, "i1");
  b.connect(x1, "q", a1, "i0");
  b.connect(cin, "q", a1, "i1");
  b.connect(a2, "q", o1, "i0");
  b.connect(a1, "q", o1, "i1");
  const s = led(b, "SUM", 840, 110);
  const co = led(b, "COUT", 840, 200);
  b.connect(x2, "q", s, "in");
  b.connect(o1, "q", co, "in");
  return b.done("Full adder (two half adders + OR)", "S = A⊕B⊕Cin, Cout = AB + Cin(A⊕B).");
}

function rippleAdder(): Circuit {
  const b = new Builder();
  // One row per bit: inputs on the left, sum on the right, and the carry
  // visibly snaking down from each stage into the next.
  const PITCH = 160;
  const gnd = tie(b, 0, 180, 170);
  const fas: string[] = [];
  for (let i = 0; i < 4; i++) {
    const y = 40 + i * PITCH;
    const a = sw(b, `A${i}`, 40, y);
    const bb = sw(b, `B${i}`, 40, y + 60);
    const fa = b.add("fulladder", 300, y);
    b.connect(a, "q", fa, "a");
    b.connect(bb, "q", fa, "b");
    if (i === 0) b.connect(gnd, "q", fa, "cin");
    else b.connect(fas[i - 1], "cout", fa, "cin");
    const out = led(b, `S${i}`, 520, y);
    b.connect(fa, "s", out, "in");
    fas.push(fa);
  }
  const cout = led(b, "COUT", 620, 40 + 3 * PITCH + 40); // offset right so it clears the S3 label
  b.connect(fas[3], "cout", cout, "in");
  return b.done("4-bit ripple-carry adder", "Four full adders chained by their carry lines.");
}

function muxFromGates(): Circuit {
  const b = new Builder();
  const s1 = sw(b, "S1", 40, 60);
  const s0 = sw(b, "S0", 40, 140);
  const d = [0, 1, 2, 3].map((i) => sw(b, `D${i}`, 40, 260 + i * 70));
  const n1 = b.add("not", 200, 60);
  const n0 = b.add("not", 200, 140);
  b.connect(s1, "q", n1, "i0");
  b.connect(s0, "q", n0, "i0");
  // decode: term_i = (s1 or ~s1) AND (s0 or ~s0)
  // Minterm order: 00, 01, 10, 11 — "q" means the inverted select line.
  const decode = [
    ["q1", "q0"] as const,
    ["q1", "i0"] as const,
    ["i1", "q0"] as const,
    ["i1", "i0"] as const,
  ];
  const terms = decode.map((pair, i) => {
    const g = b.add("and", 330, 40 + i * 70);
    b.connect(pair[0] === "i1" ? s1 : n1, "q", g, "i0");
    b.connect(pair[1] === "i0" ? s0 : n0, "q", g, "i1");
    return g;
  });
  const ands = terms.map((t, i) => {
    const g = b.add("and", 520, 40 + i * 70);
    b.connect(t, "q", g, "i0");
    b.connect(d[i], "q", g, "i1");
    return g;
  });
  const orGate = b.add("or", 720, 120, { n: 4 });
  ands.forEach((g, i) => b.connect(g, "q", orGate, `i${i}`));
  const out = led(b, "Y", 900, 140);
  b.connect(orGate, "q", out, "in");
  return b.done("4:1 multiplexer from gates", "Decode S1:S0 into four minterms, AND each with its data line, then OR the results.");
}

function srLatchNand(): Circuit {
  const b = new Builder();
  const s = sw(b, "S_n", 40, 80, 1);
  const r = sw(b, "R_n", 40, 200, 1);
  const n1 = b.add("nand", 300, 60);
  const n2 = b.add("nand", 300, 180);
  b.connect(s, "q", n1, "i0");
  b.connect(n2, "q", n1, "i1");
  b.connect(n1, "q", n2, "i0");
  b.connect(r, "q", n2, "i1");
  const q = led(b, "Q", 560, 80);
  const qn = led(b, "Q_n", 560, 200);
  b.connect(n1, "q", q, "in");
  b.connect(n2, "q", qn, "in");
  return b.done("SR latch from cross-coupled NANDs", "Active-low S̄ / R̄. S̄=R̄=0 is the forbidden combination → both outputs go X.");
}

function shiftRegister(): Circuit {
  const b = new Builder();
  // A manual clock switch so the graded script can produce exact edges.
  const clk = sw(b, "CLK", 40, 60);
  const sin = sw(b, "SIN", 40, 160);
  const clr = sw(b, "CLR", 40, 240);
  const ffs = [0, 1, 2, 3].map((i) => b.add("dff", 260 + i * 180, 120));
  ffs.forEach((ff, i) => {
    b.connect(clk, "q", ff, "clk");
    b.connect(clr, "q", ff, "clr");
    if (i === 0) b.connect(sin, "q", ff, "d");
    else b.connect(ffs[i - 1], "q", ff, "d");
    // Stage 0 receives SIN, so it is Q0; the first bit shifted in travels to Q3.
    const out = led(b, `Q${i}`, 1040, 100 + (3 - i) * 60);
    b.connect(ff, "q", out, "in");
  });
  return b.done("4-bit serial-in / parallel-out shift register", "Click the CLK switch 0 → 1 to shift one bit in from SIN on each rising edge.");
}

function rippleCounter(): Circuit {
  const b = new Builder();
  const clk = b.add("clock", 40, 60, { label: "CLK" });
  const clr = sw(b, "CLR", 40, 160);
  const one = tie(b, 1, 40, 240);
  const ffs = [0, 1, 2, 3].map((i) => b.add("tff", 260 + i * 190, 120));
  ffs.forEach((ff, i) => {
    b.connect(one, "q", ff, "t");
    b.connect(clr, "q", ff, "clr");
    if (i === 0) b.connect(clk, "q", ff, "clk");
    else b.connect(ffs[i - 1], "qn", ff, "clk");
  });
  const join = b.add("splitter_in", 1100, 120, { width: 4 });
  ffs.forEach((ff, i) => b.connect(ff, "q", join, `b${i}`));
  const p = probe(b, "COUNT", 1240, 130, 4);
  b.connect(join, "bus", p, "in");
  return b.done("4-bit ripple counter (toggle flip-flops)", "Each stage divides the previous one by two — Q̄ of stage n clocks stage n+1.");
}

function aluDemo(): Circuit {
  const b = new Builder();
  const clk = b.add("clock", 40, 40, { label: "CLK" });
  const clr = sw(b, "CLR", 40, 120);
  const ca = b.add("counter", 220, 60, { width: 4, dir: "up", modulus: 0 });
  const cb = b.add("counter", 220, 260, { width: 4, dir: "up", modulus: 0 });
  [ca, cb].forEach((c, i) => {
    b.connect(clk, "q", c, "clk");
    b.connect(clr, "q", c, "clr");
    const en = tie(b, 1, 60, 210 + i * 200);
    b.connect(en, "q", c, "en");
  });
  // Slow the B counter down so the two operands walk through combinations.
  const div = b.add("tff", 60, 380);
  b.connect(clk, "q", div, "clk");
  const one = tie(b, 1, 20, 460);
  b.connect(one, "q", div, "t");
  const alu = b.add("alu", 560, 120, { width: 4 });
  b.connect(ca, "q", alu, "a");
  b.connect(cb, "q", alu, "b");
  const gnd = tie(b, 0, 420, 300);
  b.connect(gnd, "q", alu, "cin");
  const opSw = [0, 1, 2].map((i) => sw(b, `OP${i}`, 400, 380 + i * 60));
  const opJoin = b.add("splitter_in", 520, 400, { width: 3 });
  opSw.forEach((s, i) => b.connect(s, "q", opJoin, `b${i}`));
  b.connect(opJoin, "bus", alu, "op");
  const res = probe(b, "RESULT", 820, 140, 4);
  b.connect(alu, "res", res, "in");
  const z = led(b, "ZERO", 820, 240);
  const co = led(b, "COUT", 820, 300);
  const neg = led(b, "NEG", 820, 360);
  b.connect(alu, "zero", z, "in");
  b.connect(alu, "cout", co, "in");
  b.connect(alu, "neg", neg, "in");
  return b.done("4-bit ALU explorer", "Two counters sweep the operands; set OP2:OP0 to pick ADD, SUB, AND, OR, XOR, NOT, SHL, SHR.");
}

function ramDemo(): Circuit {
  const b = new Builder();
  const clk = b.add("clock", 40, 40, { label: "CLK" });
  const addr = b.add("counter", 200, 60, { width: 3, dir: "up", modulus: 8 });
  const en = tie(b, 1, 60, 240);
  b.connect(clk, "q", addr, "clk");
  b.connect(en, "q", addr, "en");
  const ram = b.add("ram", 520, 80, { addrWidth: 3, dataWidth: 4, init: "1 2 3 4 5 6 7 8" });
  b.connect(addr, "q", ram, "addr");
  b.connect(clk, "q", ram, "clk");
  const we = sw(b, "WE", 340, 260);
  b.connect(we, "q", ram, "we");
  const din = b.add("counter", 200, 300, { width: 4, dir: "up", modulus: 16 });
  b.connect(clk, "q", din, "clk");
  b.connect(en, "q", din, "en");
  b.connect(din, "q", ram, "din");
  const dout = probe(b, "DOUT", 760, 110, 4);
  b.connect(ram, "dout", dout, "in");
  const addrProbe = probe(b, "ADDR", 760, 200, 3);
  b.connect(addr, "q", addrProbe, "in");
  return b.done("RAM read / write", "A counter walks the address lines; set WE=1 to write the data counter's value on the next rising edge.");
}

function cacheDemo(): Circuit {
  const b = new Builder();
  const clk = b.add("clock", 40, 40, { label: "CLK" });
  const seq = b.add("counter", 200, 60, { width: 6, dir: "up", modulus: 0 });
  const en = tie(b, 1, 60, 260);
  b.connect(clk, "q", seq, "clk");
  b.connect(en, "q", seq, "en");
  const cache = b.add("cache", 520, 80, { addrWidth: 6, dataWidth: 8, lines: 4, assoc: 1, replace: "lru" });
  b.connect(seq, "q", cache, "addr");
  b.connect(clk, "q", cache, "clk");
  const gnd = tie(b, 0, 380, 280);
  b.connect(gnd, "q", cache, "we");
  const dout = probe(b, "DATA", 800, 100, 8);
  b.connect(cache, "dout", dout, "in");
  const hit = led(b, "HIT", 800, 200);
  const miss = led(b, "MISS", 800, 260);
  b.connect(cache, "hit", hit, "in");
  b.connect(cache, "miss", miss, "in");
  return b.done("Direct-mapped cache", "Watch HIT / MISS as the address counter sweeps; change Associativity to 4 and compare the hit rate in the inspector.");
}

function cpuDemo(): Circuit {
  const b = new Builder();
  const clk = b.add("clock", 40, 60, { label: "CLK" });
  const rst = sw(b, "RST", 40, 160);
  const cpu = b.add("micro_cpu", 320, 60, { width: 8, memSize: 16 });
  b.connect(clk, "q", cpu, "clk");
  b.connect(rst, "q", cpu, "rst");
  const gnd = b.add("constant", 120, 260, { value: 0, width: 8 });
  b.connect(gnd, "q", cpu, "inport");
  const pc = probe(b, "PC", 640, 60, 8);
  const ir = probe(b, "IR", 640, 130, 8);
  const acc = probe(b, "ACC", 640, 200, 8);
  const outp = probe(b, "OUT", 640, 270, 8);
  const halt = led(b, "HALT", 640, 340);
  b.connect(cpu, "pc", pc, "in");
  b.connect(cpu, "ir", ir, "in");
  b.connect(cpu, "acc", acc, "in");
  b.connect(cpu, "outport", outp, "in");
  b.connect(cpu, "halted", halt, "in");
  return b.done("Single-cycle CPU (SBN machine)", "Run the clock and watch FETCH → DECODE → EXECUTE → WRITEBACK on the probes. Edit the program in the inspector.");
}

function tristateBus(): Circuit {
  const b = new Builder();
  const en = sw(b, "EN", 40, 60);
  const d1 = probe(b, "BUS", 620, 140, 4);
  const c1 = b.add("counter", 200, 60, { width: 4, dir: "up" });
  const clk = b.add("clock", 40, 200, { label: "CLK" });
  const en2 = tie(b, 1, 60, 280);
  b.connect(clk, "q", c1, "clk");
  b.connect(en2, "q", c1, "en");
  const t1 = b.add("tristate", 420, 80, { width: 4 });
  b.connect(c1, "q", t1, "a");
  b.connect(en, "q", t1, "en");
  b.connect(t1, "q", d1, "in");
  return b.done("Tri-state bus", "With EN=0 the buffer releases the bus (Z). Connect a second driver to see contention resolve to X.");
}

function dLatchDemo(): Circuit {
  const b = new Builder();
  const d = sw(b, "D", 40, 80);
  const en = sw(b, "EN", 40, 180);
  const latch = b.add("dlatch", 300, 100);
  b.connect(d, "q", latch, "d");
  b.connect(en, "q", latch, "en");
  const q = led(b, "Q", 520, 110);
  const qn = led(b, "Q_n", 520, 190);
  b.connect(latch, "q", q, "in");
  b.connect(latch, "qn", qn, "in");
  return b.done("D latch vs D flip-flop", "While EN=1 the latch is transparent; drop EN and the value is held.");
}

function subcircuitDemo(): Circuit {
  const b = new Builder();
  const inner = new Builder();
  const pa = inner.add("port_in", 40, 60, { label: "A", width: 1 });
  const pb = inner.add("port_in", 40, 160, { label: "B", width: 1 });
  const ha = inner.add("halfadder", 220, 90);
  inner.connect(pa, "q", ha, "a");
  inner.connect(pb, "q", ha, "b");
  const ps = inner.add("port_out", 420, 80, { label: "SUM", width: 1 });
  const pc = inner.add("port_out", 420, 170, { label: "CARRY", width: 1 });
  inner.connect(ha, "s", ps, "in");
  inner.connect(ha, "c", pc, "in");
  const body = inner.done("HA", "Half adder packaged as a subcircuit.");

  const x = sw(b, "X", 40, 80);
  const y = sw(b, "Y", 40, 180);
  const sub = b.add("subcircuit", 300, 80, { label: "HA1", body: JSON.stringify(body) });
  b.connect(x, "q", sub, "in_0");
  b.connect(y, "q", sub, "in_1");
  const s = led(b, "SUM", 560, 90);
  const c = led(b, "CARRY", 560, 170);
  b.connect(sub, "out_0", s, "in");
  b.connect(sub, "out_1", c, "in");
  return b.done("Subcircuit (hierarchical half adder)", "The block embeds a whole circuit; its ports are created from the boundary wires.");
}

/** Micro-project template: 2-bit synchronous MS-JK counter + 74138 decoder → traffic lights. */
function trafficLight(): Circuit {
  const b = new Builder();
  const clk = b.add("clock", 40, 80, { label: "CLK" });
  const rst = sw(b, "RESET", 40, 200, 1);
  const one = tie(b, 1, 40, 320);
  const zero = tie(b, 0, 40, 400);
  const f0 = b.add("ic7476", 260, 60, { label: "S0" });
  const f1 = b.add("ic7476", 460, 60, { label: "S1" });
  for (const ff of [f0, f1]) {
    b.connect(clk, "q", ff, "clk");
    b.connect(one, "q", ff, "pre");
    b.connect(rst, "q", ff, "clr");
  }
  b.connect(one, "q", f0, "j");
  b.connect(one, "q", f0, "k");
  b.connect(f0, "q", f1, "j");
  b.connect(f0, "q", f1, "k");
  const dec = b.add("ic74138", 660, 40);
  b.connect(f0, "q", dec, "a");
  b.connect(f1, "q", dec, "b");
  b.connect(zero, "q", dec, "c");
  b.connect(one, "q", dec, "g1");
  b.connect(zero, "q", dec, "g2a");
  b.connect(zero, "q", dec, "g2b");
  const green = b.add("nand", 860, 40);
  b.connect(dec, "y0", green, "i0");
  b.connect(dec, "y1", green, "i1");
  const yellow = b.add("not", 860, 140);
  b.connect(dec, "y2", yellow, "i0");
  const red = b.add("not", 860, 220);
  b.connect(dec, "y3", red, "i0");
  b.connect(green, "q", led(b, "GREEN", 1040, 50), "in");
  b.connect(yellow, "q", led(b, "YELLOW", 1040, 140), "in");
  b.connect(red, "q", led(b, "RED", 1040, 220), "in");
  return b.done("Traffic-light controller (micro project)", "States 0–1 GREEN, 2 YELLOW, 3 RED. A synchronous 2-bit MS-JK counter steps the states and a 74138 decodes them. Press Run.");
}

/** BCD counter: IC 7490 decade counter driving a 7-segment display. */
function bcdCounter7490(): Circuit {
  const b = new Builder();
  const clk = b.add("clock", 40, 120, { label: "CLK" });
  const zero = tie(b, 0, 40, 300);
  const ic = b.add("ic7490", 260, 60);
  b.connect(clk, "q", ic, "cka");
  b.connect(ic, "qa", ic, "ckb");
  for (const r of ["r01", "r02", "r91", "r92"]) b.connect(zero, "q", ic, r);
  const disp = b.add("seg7", 620, 60, { label: "DISP" });
  const bits: [string, string, string][] = [
    ["qd", "d", "QD"],
    ["qc", "c", "QC"],
    ["qb", "b", "QB"],
    ["qa", "a", "QA"],
  ];
  bits.forEach(([q, pin, label], i) => {
    b.connect(ic, q, disp, pin);
    b.connect(ic, q, led(b, label, 500, 300 + i * 60), "in");
  });
  return b.done("BCD counter with 7-segment display (IC 7490)", "QA → CKB makes the 7490 a decade counter. Press Run to watch 0–9 on the display.");
}

/** Mod-6 counter with the 7490 reset feedback (Assignment 14). */
function mod6Counter7490(): Circuit {
  const b = new Builder();
  const clk = b.add("clock", 40, 120, { label: "CLK" });
  const zero = tie(b, 0, 40, 300);
  const ic = b.add("ic7490", 260, 60);
  b.connect(clk, "q", ic, "cka");
  b.connect(ic, "qa", ic, "ckb");
  b.connect(ic, "qb", ic, "r01");
  b.connect(ic, "qc", ic, "r02");
  b.connect(zero, "q", ic, "r91");
  b.connect(zero, "q", ic, "r92");
  const disp = b.add("seg7", 620, 60, { label: "DISP" });
  for (const [q, pin] of [["qd", "d"], ["qc", "c"], ["qb", "b"], ["qa", "a"]]) b.connect(ic, q, disp, pin);
  return b.done("Mod-6 counter (IC 7490)", "QB and QC feed R0(1) and R0(2): the count resets the moment it reaches 6.");
}

export interface ExampleCircuit {
  id: string;
  name: string;
  group: string;
  description: string;
  build: () => Circuit;
}

export const EXAMPLES: ExampleCircuit[] = [
  { id: "gates", name: "Gate playground", group: "Logic foundations", description: "Switches → AND/OR/XOR/NAND/NOT → LEDs.", build: gatesPlayground },
  { id: "half-adder", name: "Half adder", group: "Combinational", description: "SUM and CARRY from one XOR and one AND.", build: halfAdder },
  { id: "full-adder", name: "Full adder", group: "Combinational", description: "Two half adders plus an OR gate.", build: fullAdder },
  { id: "ripple-adder", name: "4-bit ripple adder", group: "Combinational", description: "Chained full adders with a carry rippling through.", build: rippleAdder },
  { id: "mux-gates", name: "4:1 mux from gates", group: "Combinational", description: "Minterm decode + AND-OR network.", build: muxFromGates },
  { id: "tristate", name: "Tri-state bus", group: "Combinational", description: "Controlled buffer, Z release and contention.", build: tristateBus },
  { id: "sr-latch", name: "SR latch (NAND)", group: "Sequential", description: "Cross-coupled NAND memory cell.", build: srLatchNand },
  { id: "d-latch", name: "D latch", group: "Sequential", description: "Level-sensitive transparency.", build: dLatchDemo },
  { id: "shift-register", name: "4-bit shift register", group: "Sequential", description: "Serial-in / parallel-out with D flip-flops.", build: shiftRegister },
  { id: "ripple-counter", name: "4-bit ripple counter", group: "Sequential", description: "Toggle flip-flops, each dividing by two.", build: rippleCounter },
  { id: "alu", name: "4-bit ALU explorer", group: "Datapath", description: "Counters feeding an ALU with flags.", build: aluDemo },
  { id: "ram", name: "RAM read/write", group: "Memory", description: "Address counter + synchronous-write RAM.", build: ramDemo },
  { id: "cache", name: "Direct-mapped cache", group: "Memory", description: "Hit/miss tracking and replacement policy.", build: cacheDemo },
  { id: "cpu", name: "Single-cycle CPU", group: "Systems", description: "SBN accumulator machine with assembler.", build: cpuDemo },
  { id: "subcircuit", name: "Subcircuit block", group: "Systems", description: "Hierarchical design with declared ports.", build: subcircuitDemo },
  { id: "bcd-counter-7490", name: "BCD counter + 7-segment (7490)", group: "TTL ICs", description: "Decade counter driving a 7-segment display.", build: bcdCounter7490 },
  { id: "mod6-7490", name: "Mod-6 counter (7490)", group: "TTL ICs", description: "Reset feedback on R0(1)·R0(2).", build: mod6Counter7490 },
  { id: "traffic-light", name: "Traffic-light controller", group: "Micro project", description: "MS-JK counter + 74138 decoder.", build: trafficLight },
];

export function getExample(id: string): Circuit | null {
  const ex = EXAMPLES.find((e) => e.id === id);
  return ex ? ex.build() : null;
}
