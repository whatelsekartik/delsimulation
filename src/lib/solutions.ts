/**
 * solutions.ts — one reference solution per lab.
 *
 * Each solution starts from the lab's own scaffold and adds the missing logic,
 * exactly as a student would. They serve two purposes: the "Reveal solution"
 * button in the guide, and the test-suite, which proves that every checkpoint
 * in the curriculum is actually passable (and that the bare scaffold fails).
 */
import { COMPONENTS, defaultParams, type Params } from "./components";
import type { Circuit } from "./circuit";
import { LAB_BY_ID, buildScaffold } from "./labs";
import { getExample } from "./examples";

type P = [string, string];

class Sol {
  readonly c: Circuit;
  private n = 0;
  private w = 0;

  constructor(labId: string) {
    const lab = LAB_BY_ID[labId];
    if (!lab) throw new Error(`Unknown lab ${labId}`);
    this.c = buildScaffold(lab);
  }

  /** Id of a scaffold part by its signal label. */
  at(label: string): string {
    const hit = this.c.components.find((p) => String(p.params.label ?? "") === label);
    if (!hit) throw new Error(`Scaffold has no part labelled ${label}`);
    return hit.id;
  }

  /** Id of the (single) scaffold part of a given type. */
  type(type: string): string {
    const hit = this.c.components.find((p) => p.type === type);
    if (!hit) throw new Error(`Scaffold has no ${type}`);
    return hit.id;
  }

  add(type: string, x: number, y: number, params: Params = {}): string {
    const def = COMPONENTS[type];
    if (!def) throw new Error(`Unknown part ${type}`);
    const id = `x${++this.n}`;
    this.c.components.push({ id, type, x, y, rot: 0, params: { ...defaultParams(def), ...params } });
    return id;
  }

  wire(a: string, ap: string, b: string, bp: string): this {
    this.c.wires.push({ id: `sw${++this.w}`, from: { comp: a, pin: ap }, to: { comp: b, pin: bp } });
    return this;
  }

  /** Labelled switch → input pin. */
  from(label: string, b: string, bp: string): this {
    return this.wire(this.at(label), "q", b, bp);
  }

  /** Output pin → labelled LED / probe. */
  to(a: string, ap: string, label: string): this {
    return this.wire(a, ap, this.at(label), "in");
  }

  /** [id, "q"] of a labelled switch. */
  pin(label: string): P {
    return [this.at(label), "q"];
  }

  /** Place a gate fed by the given sources and return its output. */
  gate(type: string, x: number, y: number, ins: P[], extra: Params = {}): P {
    const multi = ["and", "or", "nand", "nor", "xor", "xnor"].includes(type);
    const id = this.add(type, x, y, multi ? { n: ins.length, ...extra } : extra);
    ins.forEach((p, i) => this.wire(p[0], p[1], id, `i${i}`));
    return [id, "q"];
  }

  link(p: P, comp: string, pinName: string): this {
    return this.wire(p[0], p[1], comp, pinName);
  }

  out(p: P, label: string): this {
    return this.wire(p[0], p[1], this.at(label), "in");
  }

  private c0?: string;
  private c1?: string;
  zero(): P {
    if (!this.c0) this.c0 = this.add("constant", 160, 1100, { value: 0 });
    return [this.c0, "q"];
  }
  one(): P {
    if (!this.c1) this.c1 = this.add("constant", 160, 1180, { value: 1 });
    return [this.c1, "q"];
  }

  /** Bundle labelled 1-bit switches (LSB first) into a bus. */
  join(labels: string[], x: number, y: number): string {
    const j = this.add("splitter_in", x, y, { width: labels.length });
    labels.forEach((l, i) => this.from(l, j, `b${i}`));
    return j;
  }

  done(): Circuit {
    return this.c;
  }
}

function cpuBase(labId: string): { s: Sol; cpu: string } {
  const s = new Sol(labId);
  const cpu = s.type("micro_cpu");
  const zero = s.add("constant", 200, 240, { value: 0, width: 8 });
  s.from("CLK", cpu, "clk").from("RST", cpu, "rst").wire(zero, "q", cpu, "inport");
  return { s, cpu };
}

function cacheBase(labId: string): { s: Sol; cache: string } {
  const s = new Sol(labId);
  const cache = s.type("cache");
  const j = s.join(["A0", "A1", "A2", "A3", "A4", "A5"], 320, 60);
  const data = s.add("constant", 320, 250, { value: 0, width: 8 });
  const we = s.add("constant", 320, 320, { value: 0 });
  s.wire(j, "bus", cache, "addr").wire(data, "q", cache, "din").wire(we, "q", cache, "we").from("CLK", cache, "clk");
  s.to(cache, "hit", "HIT").to(cache, "miss", "MISS");
  return { s, cache };
}

const SOLUTIONS: Record<string, () => Circuit> = {
  "gates-and-truth-tables": () => {
    const s = new Sol("gates-and-truth-tables");
    const g = s.add("and", 300, 80);
    return s.from("A", g, "i0").from("B", g, "i1").to(g, "q", "Y").done();
  },

  "universal-gates": () => {
    const s = new Sol("universal-gates");
    const n1 = s.add("nand", 280, 80);
    const n2 = s.add("nand", 500, 80);
    s.from("A", n1, "i0").from("B", n1, "i1");
    s.wire(n1, "q", n2, "i0").wire(n1, "q", n2, "i1"); // NAND with tied inputs = inverter
    return s.to(n2, "q", "Y").done();
  },

  "boolean-simplification": () => {
    const s = new Sol("boolean-simplification");
    const b = s.add("buf", 320, 110);
    return s.from("C", b, "i0").to(b, "q", "F").done(); // Σ(1,3,5,7) = C
  },

  "half-adder": () => {
    const s = new Sol("half-adder");
    const x = s.add("xor", 320, 80);
    const a = s.add("and", 320, 170);
    s.from("A", x, "i0").from("B", x, "i1").from("A", a, "i0").from("B", a, "i1");
    return s.to(x, "q", "SUM").to(a, "q", "CARRY").done();
  },

  "full-adder": () => {
    const s = new Sol("full-adder");
    const x1 = s.add("xor", 260, 40);
    const x2 = s.add("xor", 500, 110);
    const g = s.add("and", 260, 250);
    const p = s.add("and", 500, 200);
    const o = s.add("or", 700, 210);
    s.from("A", x1, "i0").from("B", x1, "i1").wire(x1, "q", x2, "i0").from("CIN", x2, "i1");
    s.from("A", g, "i0").from("B", g, "i1").wire(x1, "q", p, "i0").from("CIN", p, "i1");
    s.wire(p, "q", o, "i0").wire(g, "q", o, "i1");
    return s.to(x2, "q", "SUM").to(o, "q", "COUT").done();
  },

  "ripple-carry-adder": () => {
    const s = new Sol("ripple-carry-adder");
    const gnd = s.add("constant", 340, 380, { value: 0 });
    const fas = [0, 1, 2, 3].map((i) => s.add("fulladder", 440 + i * 130, 30 + i * 80));
    fas.forEach((fa, i) => {
      s.from(`A${i}`, fa, "a").from(`B${i}`, fa, "b");
      if (i === 0) s.wire(gnd, "q", fa, "cin");
      else s.wire(fas[i - 1], "cout", fa, "cin");
      s.to(fa, "s", `S${i}`);
    });
    return s.to(fas[3], "cout", "COUT").done();
  },

  "mux-decoder": () => {
    const s = new Sol("mux-decoder");
    const n1 = s.add("not", 340, 320);
    const n0 = s.add("not", 340, 390);
    s.from("S1", n1, "i0").from("S0", n0, "i0");
    const or = s.add("or", 800, 150, { n: 4 });
    for (let i = 0; i < 4; i++) {
      const g = s.add("and", 560, 20 + i * 90, { n: 3 });
      if (i & 2) s.from("S1", g, "i0");
      else s.wire(n1, "q", g, "i0");
      if (i & 1) s.from("S0", g, "i1");
      else s.wire(n0, "q", g, "i1");
      s.from(`D${i}`, g, "i2").wire(g, "q", or, `i${i}`);
    }
    return s.to(or, "q", "Y").done();
  },

  "latches-and-flipflops": () => {
    const s = new Sol("latches-and-flipflops");
    const g1 = s.add("nand", 320, 30);
    const g2 = s.add("nand", 320, 130);
    s.from("S_n", g1, "i0").wire(g2, "q", g1, "i1").wire(g1, "q", g2, "i0").from("R_n", g2, "i1");
    s.to(g1, "q", "Q").to(g2, "q", "Q_n");
    const ff = s.add("dff", 340, 260);
    const gnd = s.add("constant", 200, 400, { value: 0 });
    s.from("D", ff, "d").from("CLK", ff, "clk").wire(gnd, "q", ff, "clr");
    return s.to(ff, "q", "QD").done();
  },

  "registers-and-counters": () => {
    const s = new Sol("registers-and-counters");
    const j = s.join(["D0", "D1", "D2", "D3"], 360, 40);
    const reg = s.add("register", 520, 40, { width: 4, label: "" });
    const split = s.add("splitter_out", 760, 40, { width: 4 });
    s.wire(j, "bus", reg, "d").from("CLK", reg, "clk").from("EN", reg, "en").from("CLR", reg, "clr").wire(reg, "q", split, "bus");
    [0, 1, 2, 3].forEach((i) => s.to(split, `b${i}`, `Q${i}`));
    const one = s.add("constant", 380, 250, { value: 1 });
    const zero = s.add("constant", 380, 320, { value: 0 });
    const ctr = s.add("counter", 560, 250, { width: 4 });
    s.from("CLK", ctr, "clk").wire(one, "q", ctr, "en").wire(zero, "q", ctr, "load").wire(j, "bus", ctr, "d").from("CLR", ctr, "clr");
    return s.to(ctr, "q", "COUNT").done();
  },

  "shift-register": () => {
    const s = new Sol("shift-register");
    const ffs = [0, 1, 2, 3].map((i) => s.add("dff", 260 + i * 170, 60));
    ffs.forEach((ff, i) => {
      if (i === 0) s.from("SIN", ff, "d");
      else s.wire(ffs[i - 1], "q", ff, "d");
      s.from("CLK", ff, "clk").from("CLR", ff, "clr").to(ff, "q", `Q${i}`);
    });
    return s.done();
  },

  "alu-1bit": () => {
    const s = new Sol("alu-1bit");
    const op = s.join(["OP0", "OP1", "OP2"], 400, 280);
    const alu = s.add("alu1", 600, 60, { label: "" });
    s.from("A", alu, "a").from("B", alu, "b").from("CIN", alu, "cin").wire(op, "bus", alu, "op");
    return s.to(alu, "res", "RES").to(alu, "cout", "COUT").to(alu, "zero", "ZERO").done();
  },

  "alu-4bit": () => {
    const s = new Sol("alu-4bit");
    const a = s.join(["A0", "A1", "A2", "A3"], 520, 20);
    const b = s.join(["B0", "B1", "B2", "B3"], 520, 140);
    const op = s.join(["OP0", "OP1", "OP2"], 520, 270);
    const gnd = s.add("constant", 600, 390, { value: 0 });
    const alu = s.add("alu", 720, 60, { width: 4, label: "" });
    s.wire(a, "bus", alu, "a").wire(b, "bus", alu, "b").wire(op, "bus", alu, "op").wire(gnd, "q", alu, "cin");
    return s.to(alu, "res", "RESULT").to(alu, "cout", "COUT").to(alu, "zero", "ZERO").done();
  },

  ram: () => {
    const s = new Sol("ram");
    const ram = s.type("ram");
    const a = s.join(["A0", "A1", "A2"], 480, 20);
    const d = s.join(["D0", "D1", "D2", "D3"], 480, 150);
    s.wire(a, "bus", ram, "addr").wire(d, "bus", ram, "din").from("WE", ram, "we").from("CLK", ram, "clk");
    return s.to(ram, "dout", "DOUT").done();
  },

  "cache-direct-mapped": () => {
    const { s, cache } = cacheBase("cache-direct-mapped");
    return s.to(cache, "dout", "DATA").done();
  },

  "cache-associative": () => cacheBase("cache-associative").s.done(),

  "instruction-cycle": () => {
    const { s, cpu } = cpuBase("instruction-cycle");
    return s.to(cpu, "pc", "PC").to(cpu, "ir", "IR").to(cpu, "acc", "ACC").to(cpu, "outport", "OUT").to(cpu, "halted", "HALT").done();
  },

  pipeline: () => {
    const { s, cpu } = cpuBase("pipeline");
    return s.to(cpu, "acc", "ACC").to(cpu, "halted", "HALT").done();
  },

  "interrupts-io": () => {
    const { s, cpu } = cpuBase("interrupts-io");
    return s.to(cpu, "outport", "OUT").to(cpu, "halted", "HALT").done();
  },
};

/* ------------------------------------------------------------------ *
 * FY B.Tech IT · Digital Electronics Laboratory (Regulations 2026)
 * ------------------------------------------------------------------ */

const P_ = (id: string, pinName: string): P => [id, pinName];

/** 3-bit counter from three IC 7476s; `clockOf(k)` gives stage k's clock and `jkOf(k)` its J=K source. */
function jkCounter(s: Sol, x0: number, y0: number, outs: string[], clockOf: (k: number, ffs: string[]) => P, jkOf: (k: number, ffs: string[]) => P) {
  const ffs: string[] = [];
  for (let k = 0; k < 3; k++) {
    const ff = s.add("ic7476", x0 + k * 170, y0, {});
    ffs.push(ff);
  }
  ffs.forEach((ff, k) => {
    const jk = jkOf(k, ffs);
    s.link(jk, ff, "j").link(jk, ff, "k").link(s.one(), ff, "pre").link(s.pin("CLR"), ff, "clr").link(clockOf(k, ffs), ff, "clk");
    s.out(P_(ff, "q"), outs[2 - k]);
  });
  return ffs;
}

/** XOR from four 2-input NANDs. */
function nandXor(s: Sol, x: number, y: number, a: P, b: P): P {
  const n1 = s.gate("nand", x, y, [a, b]);
  const n2 = s.gate("nand", x + 100, y - 30, [a, n1]);
  const n3 = s.gate("nand", x + 100, y + 30, [b, n1]);
  return s.gate("nand", x + 200, y, [n2, n3]);
}

function faFsBasic(s: Sol, labels: [string, string, string, string]) {
  const [A, B, C] = ["A", "B", "C"].map((l) => s.pin(l));
  s.out(s.gate("xor", 300, 40, [A, B, C]), labels[0]);
  s.out(s.gate("or", 520, 140, [s.gate("and", 300, 120, [A, B]), s.gate("and", 300, 190, [A, C]), s.gate("and", 300, 260, [B, C])]), labels[1]);
  s.out(s.gate("xor", 300, 340, [A, B, C]), labels[2]);
  const nA = s.gate("not", 200, 440, [A]);
  s.out(s.gate("or", 520, 470, [s.gate("and", 300, 420, [nA, B]), s.gate("and", 300, 490, [nA, C]), s.gate("and", 300, 560, [B, C])]), labels[3]);
}

const DE_SOLUTIONS: Record<string, () => Circuit> = {
  "de-a1-boolean-functions": () => {
    const s = new Sol("de-a1-boolean-functions");
    const [A, B, C] = ["A", "B", "C"].map((l) => s.pin(l));
    const nA = s.gate("not", 220, 40, [A]);
    s.out(s.gate("or", 520, 100, [s.gate("and", 360, 60, [A, B]), s.gate("and", 360, 140, [nA, C])]), "F1");
    const nB = s.gate("not", 220, 300, [B]);
    s.out(s.gate("and", 520, 300, [s.gate("or", 360, 260, [A, B]), s.gate("or", 360, 340, [nB, C])]), "F2");
    return s.done();
  },

  "de-a2-bcd-to-excess3": () => {
    const s = new Sol("de-a2-bcd-to-excess3");
    const [B3, B2, B1, B0] = ["B3", "B2", "B1", "B0"].map((l) => s.pin(l));
    const b10 = s.gate("or", 300, 200, [B1, B0]);
    s.out(s.gate("or", 640, 40, [B3, s.gate("and", 460, 80, [B2, b10])]), "E3");
    s.out(s.gate("xor", 460, 200, [B2, b10]), "E2");
    s.out(s.gate("xnor", 460, 300, [B1, B0]), "E1");
    s.out(s.gate("not", 460, 400, [B0]), "E0");
    return s.done();
  },

  "de-a3-excess3-to-bcd": () => {
    const s = new Sol("de-a3-excess3-to-bcd");
    const [X3, X2, X1, X0] = ["X3", "X2", "X1", "X0"].map((l) => s.pin(l));
    const nX2 = s.gate("not", 220, 120, [X2]);
    const nX1 = s.gate("not", 220, 200, [X1]);
    const nX0 = s.gate("not", 220, 280, [X0]);
    s.out(s.gate("or", 640, 40, [s.gate("and", 440, 20, [X3, X2]), s.gate("and", 440, 90, [X3, X1, X0])]), "D3");
    s.out(s.gate("or", 640, 200, [s.gate("and", 440, 170, [nX2, nX1]), s.gate("and", 440, 240, [X2, X1, X0]), s.gate("and", 440, 310, [X3, X1, nX0])]), "D2");
    s.out(s.gate("xor", 440, 400, [X1, X0]), "D1");
    s.out(nX0, "D0");
    return s.done();
  },

  "de-a4-binary-to-gray": () => {
    const s = new Sol("de-a4-binary-to-gray");
    const [B3, B2, B1, B0] = ["B3", "B2", "B1", "B0"].map((l) => s.pin(l));
    s.out(B3, "G3");
    s.out(s.gate("xor", 400, 110, [B3, B2]), "G2");
    s.out(s.gate("xor", 400, 200, [B2, B1]), "G1");
    s.out(s.gate("xor", 400, 290, [B1, B0]), "G0");
    return s.done();
  },

  "de-a5-gray-to-binary": () => {
    const s = new Sol("de-a5-gray-to-binary");
    const [G3, G2, G1, G0] = ["G3", "G2", "G1", "G0"].map((l) => s.pin(l));
    const b2 = s.gate("xor", 320, 110, [G3, G2]);
    const b1 = s.gate("xor", 460, 200, [b2, G1]);
    const b0 = s.gate("xor", 600, 290, [b1, G0]);
    s.out(G3, "B3").out(b2, "B2").out(b1, "B1").out(b0, "B0");
    return s.done();
  },

  "de-a6-full-adder-subtractor": () => {
    const s = new Sol("de-a6-full-adder-subtractor");
    faFsBasic(s, ["SUM", "COUT", "DIFF", "BOUT"]);
    const [A, B, C] = ["A", "B", "C"].map((l) => s.pin(l));
    const x1 = nandXor(s, 260, 700, A, B);
    s.out(nandXor(s, 560, 720, x1, C), "SUM_U");
    s.out(s.gate("nand", 760, 820, [s.gate("nand", 560, 800, [A, B]), s.gate("nand", 560, 860, [x1, C])]), "COUT_U");
    s.out(nandXor(s, 560, 960, x1, C), "DIFF_U");
    const nA = s.gate("nand", 260, 1040, [A, A]);
    const xn = s.gate("nand", 460, 1080, [x1, x1]);
    s.out(s.gate("nand", 760, 1080, [s.gate("nand", 560, 1040, [nA, B]), s.gate("nand", 560, 1120, [xn, C])]), "BOUT_U");
    return s.done();
  },

  "de-a7-mux-74153-74151": () => {
    const s = new Sol("de-a7-mux-74153-74151");
    const [A, B, CIN, C, D] = ["A", "B", "CIN", "C", "D"].map((l) => s.pin(l));
    const nCin = s.gate("not", 240, 120, [CIN]);
    const m = s.add("ic74153", 480, 20, {});
    s.link(A, m, "b").link(B, m, "a").link(s.zero(), m, "g1").link(s.zero(), m, "g2");
    [CIN, nCin, nCin, CIN].forEach((p, k) => s.link(p, m, `i1_${k}`));
    [s.zero(), CIN, CIN, s.one()].forEach((p, k) => s.link(p, m, `i2_${k}`));
    s.out(P_(m, "y1"), "SUM").out(P_(m, "y2"), "COUT");

    const f = new Set([1, 3, 4, 11, 12, 13, 14, 15]);
    const nA = s.gate("not", 240, 300, [A]);
    const lo = s.add("ic74151", 480, 320, {});
    const hi = s.add("ic74151", 700, 320, {});
    for (const [chip, base, strobe] of [[lo, 0, A], [hi, 8, nA]] as [string, number, P][]) {
      s.link(B, chip, "c").link(C, chip, "b").link(D, chip, "a").link(strobe, chip, "g");
      for (let k = 0; k < 8; k++) s.link(f.has(base + k) ? s.one() : s.zero(), chip, `d${k}`);
    }
    s.out(s.gate("or", 880, 420, [P_(lo, "y"), P_(hi, "y")]), "F");
    return s.done();
  },

  "de-a8-demux-74138": () => {
    const s = new Sol("de-a8-demux-74138");
    const [A, B, CIN, C, D] = ["A", "B", "CIN", "C", "D"].map((l) => s.pin(l));
    const dec = s.add("ic74138", 480, 20, {});
    s.link(A, dec, "c").link(B, dec, "b").link(CIN, dec, "a").link(s.one(), dec, "g1").link(s.zero(), dec, "g2a").link(s.zero(), dec, "g2b");
    s.out(s.gate("nand", 720, 60, [1, 2, 4, 7].map((k) => P_(dec, `y${k}`))), "SUM");
    s.out(s.gate("nand", 720, 160, [3, 5, 6, 7].map((k) => P_(dec, `y${k}`))), "COUT");

    const lo = s.add("ic74138", 480, 320, {});
    const hi = s.add("ic74138", 480, 540, {});
    for (const chip of [lo, hi]) s.link(B, chip, "c").link(C, chip, "b").link(D, chip, "a").link(s.zero(), chip, "g2b");
    s.link(s.one(), lo, "g1").link(A, lo, "g2a");
    s.link(A, hi, "g1").link(s.zero(), hi, "g2a");
    const terms: P[] = [2, 5, 7].map((k) => P_(lo, `y${k}`)).concat([1, 4, 6].map((k) => P_(hi, `y${k}`)));
    s.out(s.gate("nand", 760, 440, terms), "F");
    return s.done();
  },

  "de-a9-encoder-decoder": () => {
    const s = new Sol("de-a9-encoder-decoder");
    const enc = s.add("ic74148", 400, 60, {});
    for (let k = 0; k < 8; k++) s.link(s.pin(`I${k}`), enc, `i${k}`);
    s.link(s.pin("EI"), enc, "ei");
    s.out(P_(enc, "a2"), "A2").out(P_(enc, "a1"), "A1").out(P_(enc, "a0"), "A0").out(P_(enc, "gs"), "GS").out(P_(enc, "eo"), "EO");
    const dec = s.add("ic74138", 400, 700, {});
    s.link(s.pin("S2"), dec, "c").link(s.pin("S1"), dec, "b").link(s.pin("S0"), dec, "a").link(s.pin("EN"), dec, "g1").link(s.zero(), dec, "g2a").link(s.zero(), dec, "g2b");
    for (let k = 0; k < 8; k++) s.out(P_(dec, `y${k}`), `Y${k}`);
    return s.done();
  },

  "de-a10-async-counter-7476": () => {
    const s = new Sol("de-a10-async-counter-7476");
    jkCounter(s, 300, 40, ["QU2", "QU1", "QU0"], (k, ffs) => (k === 0 ? s.pin("CLK") : P_(ffs[k - 1], "q")), () => s.one());
    jkCounter(s, 300, 320, ["QD2", "QD1", "QD0"], (k, ffs) => (k === 0 ? s.pin("CLK") : P_(ffs[k - 1], "qn")), () => s.one());
    return s.done();
  },

  "de-a11-async-up-down-counter": () => {
    const s = new Sol("de-a11-async-up-down-counter");
    const M = s.pin("M");
    const nM = s.gate("not", 200, 440, [M]);
    jkCounter(
      s,
      360,
      100,
      ["Q2", "Q1", "Q0"],
      (k, ffs) => {
        if (k === 0) return s.pin("CLK");
        const prev = ffs[k - 1];
        return s.gate("or", 260 + k * 170, 300, [s.gate("and", 200 + k * 170, 260, [M, P_(prev, "q")]), s.gate("and", 200 + k * 170, 340, [nM, P_(prev, "qn")])]);
      },
      () => s.one(),
    );
    return s.done();
  },

  "de-a12-sync-counter-7476": () => {
    const s = new Sol("de-a12-sync-counter-7476");
    jkCounter(s, 360, 40, ["QU2", "QU1", "QU0"], () => s.pin("CLK"), (k, ffs) =>
      k === 0 ? s.one() : k === 1 ? P_(ffs[0], "q") : s.gate("and", 560, 200, [P_(ffs[0], "q"), P_(ffs[1], "q")]),
    );
    jkCounter(s, 360, 360, ["QD2", "QD1", "QD0"], () => s.pin("CLK"), (k, ffs) =>
      k === 0 ? s.one() : k === 1 ? P_(ffs[0], "qn") : s.gate("and", 560, 520, [P_(ffs[0], "qn"), P_(ffs[1], "qn")]),
    );
    return s.done();
  },

  "de-a13-ai-full-adder-subtractor": () => {
    const s = new Sol("de-a13-ai-full-adder-subtractor");
    faFsBasic(s, ["SUM", "COUT", "DIFF", "BOUT"]);
    return s.done();
  },

  "de-a14-mod-n-7490": () => {
    const s = new Sol("de-a14-mod-n-7490");
    const ic = s.add("ic7490", 380, 60, {});
    s.link(s.pin("CLK"), ic, "cka").link(P_(ic, "qa"), ic, "ckb").link(P_(ic, "qb"), ic, "r01").link(P_(ic, "qc"), ic, "r02");
    s.link(s.zero(), ic, "r91").link(s.zero(), ic, "r92");
    s.out(P_(ic, "qd"), "QD").out(P_(ic, "qc"), "QC").out(P_(ic, "qb"), "QB").out(P_(ic, "qa"), "QA");
    return s.done();
  },

  "de-a15-bcd-counter": () => {
    const s = new Sol("de-a15-bcd-counter");
    const ic = s.add("ic7490", 380, 60, {});
    s.link(s.pin("CLK"), ic, "cka").link(P_(ic, "qa"), ic, "ckb");
    for (const r of ["r01", "r02", "r91", "r92"]) s.link(s.zero(), ic, r);
    s.out(P_(ic, "qd"), "Q3").out(P_(ic, "qc"), "Q2").out(P_(ic, "qb"), "Q1").out(P_(ic, "qa"), "Q0");
    const disp = s.at("DISP");
    s.link(P_(ic, "qd"), disp, "d").link(P_(ic, "qc"), disp, "c").link(P_(ic, "qb"), disp, "b").link(P_(ic, "qa"), disp, "a");
    return s.done();
  },

  "de-a16-micro-project": () => {
    const s = new Sol("de-a16-micro-project");
    const c = s.done();
    const tpl = getExample("traffic-light");
    return tpl ? { ...tpl, name: c.name, description: c.description } : c;
  },
};

export function getSolution(labId: string): Circuit | null {
  const de = DE_SOLUTIONS[labId];
  if (de) return de();
  const build = SOLUTIONS[labId];
  return build ? build() : null;
}
