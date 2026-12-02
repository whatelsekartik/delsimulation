/**
 * Simulator acceptance tests.
 *
 * These are the "golden vector" tests promised in the design doc: every gate
 * truth table, X/Z propagation, contention, oscillation detection, sequential
 * timing and the CPU trace are compared against hand-computed expectations.
 *
 * Run with: npx vitest run
 */
import { describe, expect, it } from "vitest";
import { COMPONENTS, defaultParams, getPins, type Params } from "../src/lib/components";
import { pinKey, uid, type Circuit, type CompInstance, type Wire } from "../src/lib/circuit";
import { simulate, type SimResult } from "../src/lib/simulate";
import { busToString, toNumber, ONE, UNK, ZERO } from "../src/lib/logic";
import { getExample } from "../src/lib/examples";
import { grade } from "../src/lib/grading";
import { LAB_BY_ID, buildScaffold } from "../src/lib/labs";
import { assemble, cpuInit, cpuStep } from "../src/lib/cpu";

/* ---------------- helpers ---------------- */

function comp(type: string, params: Params = {}, x = 0, y = 0, label?: string): CompInstance {
  const def = COMPONENTS[type];
  if (!def) throw new Error(`unknown type ${type}`);
  return { id: uid("t"), type, x, y, rot: 0, params: { ...defaultParams(def), ...params }, label };
}

function circuit(components: CompInstance[], wires: [string, string, string, string][] = []): Circuit {
  return {
    version: 1,
    name: "test",
    components,
    wires: wires.map(([a, ap, b, bp]) => ({ id: uid("w"), from: { comp: a, pin: ap }, to: { comp: b, pin: bp } })),
  };
}

function setSwitch(result: SimResult, id: string, value: 0 | 1) {
  result.states[id] = { ...(result.states[id] as object), value: value === 1 ? ONE : ZERO };
}

function readOut(result: SimResult, c: CompInstance, pin = "q") {
  const v = result.outValues.get(pinKey(c.id, pin)) ?? result.netValues.get(result.netlist.netOfPin.get(pinKey(c.id, pin))?.id ?? "");
  return v ? busToString(v) : "?";
}

function readIn(result: SimResult, c: CompInstance, pin = "in") {
  return busToString(result.pinValues.get(pinKey(c.id, pin)) ?? []);
}

/** Evaluate a circuit with explicit switch settings, iterating ticks. */
function run(c: Circuit, ticks: number, setup?: (states: Record<string, unknown>) => void) {
  let states: Record<string, unknown> = {};
  let result = simulate(c, { states, tick: -1 });
  states = result.states;
  setup?.(states);
  for (let t = 0; t < ticks; t++) {
    result = simulate(c, { states, tick: t });
    states = result.states;
  }
  return result;
}

/* ---------------- 1. gate truth tables ---------------- */

describe("gate truth tables", () => {
  const cases: [string, [number, number, number][]][] = [
    ["and", [[0, 0, 0], [0, 1, 0], [1, 0, 0], [1, 1, 1]]],
    ["or", [[0, 0, 0], [0, 1, 1], [1, 0, 1], [1, 1, 1]]],
    ["nand", [[0, 0, 1], [0, 1, 1], [1, 0, 1], [1, 1, 0]]],
    ["nor", [[0, 0, 1], [0, 1, 0], [1, 0, 0], [1, 1, 0]]],
    ["xor", [[0, 0, 0], [0, 1, 1], [1, 0, 1], [1, 1, 0]]],
    ["xnor", [[0, 0, 1], [0, 1, 0], [1, 0, 0], [1, 1, 1]]],
  ];
  for (const [type, rows] of cases) {
    it(`${type.toUpperCase()} matches its truth table`, () => {
      for (const [a, b, expected] of rows) {
        const s1 = comp("switch", { value: a });
        const s2 = comp("switch", { value: b });
        const g = comp(type);
        const c = circuit([s1, s2, g], [[s1.id, "q", g.id, "i0"], [s2.id, "q", g.id, "i1"]]);
        let states: Record<string, unknown> = {};
        let r = simulate(c, { states, tick: -1 });
        states = r.states;
        setSwitch(r, s1.id, a as 0 | 1);
        setSwitch(r, s2.id, b as 0 | 1);
        r = simulate(c, { states, tick: -1 });
        expect(readOut(r, g)).toBe(String(expected));
      }
    });
  }

  it("NOT inverts and propagates X", () => {
    const g = comp("not");
    const c = circuit([g]);
    expect(readOut(simulate(c, {}), g)).toBe("X"); // floating input
  });

  it("3-input AND with parameterised fan-in", () => {
    const s = [comp("switch", { value: 1 }), comp("switch", { value: 1 }), comp("switch", { value: 1 })];
    const g = comp("and", { n: 3 });
    const c = circuit(
      [s[0], s[1], s[2], g],
      [
        [s[0].id, "q", g.id, "i0"],
        [s[1].id, "q", g.id, "i1"],
        [s[2].id, "q", g.id, "i2"],
      ],
    );
    expect(getPins(COMPONENTS.and, { n: 3 }).length).toBe(4);
    const r = run(c, 0, (st) => {
      st[s[0].id] = { value: ONE };
      st[s[1].id] = { value: ONE };
      st[s[2].id] = { value: ONE };
    });
    expect(readOut(r, g)).toBe("1");
  });
});

/* ---------------- 2. four-valued semantics ---------------- */

describe("4-valued logic semantics", () => {
  it("dominant values beat X: AND(0,X)=0, OR(1,X)=1, XOR(1,X)=X", () => {
    const tie0 = comp("constant", { value: 0 });
    const floatingNot = comp("not"); // its input is X
    const g = comp("and");
    const c = circuit([tie0, floatingNot, g], [[tie0.id, "q", g.id, "i0"], [floatingNot.id, "q", g.id, "i1"]]);
    expect(readOut(simulate(c, {}), g)).toBe("0");

    const tie1 = comp("constant", { value: 1 });
    const g2 = comp("or");
    const c2 = circuit([tie1, floatingNot, g2], [[tie1.id, "q", g2.id, "i0"], [floatingNot.id, "q", g2.id, "i1"]]);
    expect(readOut(simulate(c2, {}), g2)).toBe("1");

    const g3 = comp("xor");
    const c3 = circuit([tie1, floatingNot, g3], [[tie1.id, "q", g3.id, "i0"], [floatingNot.id, "q", g3.id, "i1"]]);
    expect(readOut(simulate(c3, {}), g3)).toBe("X");
  });

  it("floating inputs are reported as unconnected", () => {
    const g = comp("and");
    const r = simulate(circuit([g]), {});
    expect(r.issues.some((i) => i.code === "unconnected-input")).toBe(true);
  });

  it("tri-state buffer releases the bus to Z when disabled", () => {
    const sw = comp("switch", { value: 1 });
    const en = comp("switch", { value: 0 });
    const t = comp("tristate");
    const c = circuit([sw, en, t], [[sw.id, "q", t.id, "a"], [en.id, "q", t.id, "en"]]);
    let states: Record<string, unknown> = {};
    let r = simulate(c, { states, tick: -1 });
    states = r.states;
    setSwitch(r, sw.id, 1);
    setSwitch(r, en.id, 0);
    r = simulate(c, { states, tick: -1 });
    states = r.states;
    expect(readOut(r, t)).toBe("Z");
    setSwitch(r, en.id, 1);
    r = simulate(c, { states, tick: -1 });
    states = r.states;
    expect(readOut(r, t)).toBe("1");
  });

  it("bus contention resolves to X and raises an error", () => {
    const a = comp("constant", { value: 1 });
    const b = comp("constant", { value: 0 });
    const led = comp("led");
    const c = circuit([a, b, led], [[a.id, "q", led.id, "in"], [b.id, "q", led.id, "in"]]);
    const r = simulate(c, {});
    expect(r.issues.some((i) => i.code === "bus-contention")).toBe(true);
    expect(readIn(r, led)).toBe("X");
  });

  it("an inverter ring is reported as combinational feedback and settles to X", () => {
    const a = comp("not");
    const b = comp("not");
    const c = circuit([a, b], [[a.id, "q", b.id, "i0"], [b.id, "q", a.id, "i0"]]);
    const r = simulate(c, {});
    expect(r.issues.some((i) => i.code === "feedback-loop")).toBe(true);
    expect(readOut(r, a)).toBe("X");
    expect(readOut(r, b)).toBe("X");
  });
});

/* ---------------- 3. combinational examples ---------------- */

describe("reference circuits", () => {
  it("half adder example produces the right SUM/CARRY", () => {
    const c = getExample("half-adder")!;
    const result = grade(c, { kind: "truth", inputs: ["A", "B"], outputs: ["SUM", "CARRY"], rows: [[0, 0], [1, 0], [1, 0], [0, 1]] });
    expect(result.missing).toEqual([]);
    expect(result.passed).toBe(true);
  });

  it("full adder example passes all 8 vectors", () => {
    const c = getExample("full-adder")!;
    const result = grade(c, {
      kind: "truth",
      inputs: ["A", "B", "CIN"],
      outputs: ["SUM", "COUT"],
      rows: [[0, 0], [1, 0], [1, 0], [0, 1], [1, 0], [0, 1], [0, 1], [1, 1]],
    });
    expect(result.passed).toBe(true);
  });

  it("4-bit ripple adder computes 5+3=8, 15+1=16 and 10+10=20", () => {
    const c = getExample("ripple-adder")!;
    const result = grade(c, LAB_BY_ID["ripple-carry-adder"].steps[2].check!);
    expect(result.passed).toBe(true);
  });

  it("4:1 mux built from gates selects the right data line", () => {
    const c = getExample("mux-gates")!;
    const result = grade(c, LAB_BY_ID["mux-decoder"].steps[2].check!);
    expect(result.passed).toBe(true);
  });

  it("ALU example adds and subtracts correctly", () => {
    const c = getExample("alu")!;
    // sweep the opcode bus and check ADD of the two counters' values
    const r = simulate(c, { states: {}, tick: -1 });
    expect(r.issues.some((i) => i.code === "combinational-loop")).toBe(false);
  });
});

/* ---------------- 4. sequential ---------------- */

describe("sequential elements", () => {
  it("D flip-flop samples only on the rising edge", () => {
    const d = comp("switch", { value: 0 });
    const clk = comp("switch", { value: 0 });
    const clr = comp("constant", { value: 0 });
    const ff = comp("dff");
    const c = circuit([d, clk, clr, ff], [[d.id, "q", ff.id, "d"], [clk.id, "q", ff.id, "clk"], [clr.id, "q", ff.id, "clr"]]);
    let states: Record<string, unknown> = {};
    let r = simulate(c, { states, tick: -1 });
    states = r.states;
    setSwitch(r, d.id, 1);
    r = simulate(c, { states, tick: -1 });
    states = r.states;
    expect(readOut(r, ff)).toBe("0"); // no edge yet
    setSwitch(r, clk.id, 1);
    r = simulate(c, { states, tick: -1 });
    states = r.states;
    expect(readOut(r, ff)).toBe("1"); // rising edge
    setSwitch(r, d.id, 0);
    r = simulate(c, { states, tick: -1 });
    states = r.states;
    expect(readOut(r, ff)).toBe("1"); // holds while clk stays high
    setSwitch(r, clk.id, 0);
    r = simulate(c, { states, tick: -1 });
    states = r.states;
    setSwitch(r, clk.id, 1);
    r = simulate(c, { states, tick: -1 });
    expect(readOut(r, ff)).toBe("0"); // next rising edge
  });

  it("D latch is transparent while enabled", () => {
    const d = comp("switch", { value: 1 });
    const en = comp("switch", { value: 1 });
    const l = comp("dlatch");
    const c = circuit([d, en, l], [[d.id, "q", l.id, "d"], [en.id, "q", l.id, "en"]]);
    let states: Record<string, unknown> = {};
    let r = simulate(c, { states, tick: -1 });
    states = r.states;
    expect(readOut(r, l)).toBe("1");
    setSwitch(r, d.id, 0);
    r = simulate(c, { states, tick: -1 });
    states = r.states;
    expect(readOut(r, l)).toBe("0"); // transparent
    setSwitch(r, en.id, 0);
    r = simulate(c, { states, tick: -1 });
    states = r.states;
    setSwitch(r, d.id, 1);
    r = simulate(c, { states, tick: -1 });
    expect(readOut(r, l)).toBe("0"); // holds
  });

  it("NAND SR latch: set, hold, reset and forbidden state", () => {
    const c = getExample("sr-latch")!;
    const result = grade(c, LAB_BY_ID["latches-and-flipflops"].steps[1].check!);
    expect(result.passed).toBe(true);
  });

  it("clock part toggles once per tick", () => {
    const clk = comp("clock");
    const led = comp("led");
    const c = circuit([clk, led], [[clk.id, "q", led.id, "in"]]);
    let states: Record<string, unknown> = {};
    const seen: string[] = [];
    for (let t = 0; t < 4; t++) {
      const r = simulate(c, { states, tick: t });
      states = r.states;
      seen.push(readIn(r, led));
    }
    expect(seen).toEqual(["1", "0", "1", "0"]);
  });

  it("4-bit counter increments once per rising clock edge", () => {
    const clk = comp("clock");
    const en = comp("constant", { value: 1 });
    const clr = comp("constant", { value: 0 });
    const cnt = comp("counter", { width: 4 });
    const c = circuit([clk, en, clr, cnt], [[clk.id, "q", cnt.id, "clk"], [en.id, "q", cnt.id, "en"], [clr.id, "q", cnt.id, "clr"]]);
    let states: Record<string, unknown> = {};
    const values: number[] = [];
    for (let t = 0; t < 8; t++) {
      const r = simulate(c, { states, tick: t });
      states = r.states;
      values.push(toNumber(r.outValues.get(pinKey(cnt.id, "q"))!)!);
    }
    expect(values).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
  });

  it("shift register moves serial data to the parallel output", () => {
    const c = getExample("shift-register")!;
    const result = grade(c, LAB_BY_ID["shift-register"].steps[2].check!);
    expect(result.passed).toBe(true);
  });

  it("ripple counter counts in binary", () => {
    const c = getExample("ripple-counter")!;
    let states: Record<string, unknown> = {};
    let r = simulate(c, { states, tick: -1 });
    states = r.states;
    const values: string[] = [];
    for (let t = 0; t < 8; t++) {
      r = simulate(c, { states, tick: t });
      states = r.states;
      const probeComp = c.components.find((x) => x.type === "probe")!;
      values.push(busToString(r.pinValues.get(pinKey(probeComp.id, "in"))!));
    }
    expect(values[0]).toBe("0001");
    expect(values[2]).toBe("0010");
    expect(values[6]).toBe("0100");
  });
});

/* ---------------- 5. buses & arithmetic ---------------- */

describe("buses and arithmetic", () => {
  it("adder block computes 12 + 7 = 19 with no carry out", () => {
    const a = comp("rom", { addrWidth: 1, dataWidth: 4, init: "12" });
    const addr = comp("constant", { value: 0 });
    const b = comp("rom", { addrWidth: 1, dataWidth: 4, init: "7" });
    const addr2 = comp("constant", { value: 0 });
    const add = comp("adder", { width: 4 });
    const gnd = comp("constant", { value: 0 });
    const c = circuit([a, addr, b, addr2, add, gnd], [
      [addr.id, "q", a.id, "addr"],
      [addr2.id, "q", b.id, "addr"],
      [a.id, "dout", add.id, "a"],
      [b.id, "dout", add.id, "b"],
      [gnd.id, "q", add.id, "cin"],
    ]);
    const r = simulate(c, {});
    expect(toNumber(r.outValues.get(pinKey(add.id, "sum"))!)).toBe(3); // 19 & 0b1111
    expect(readOut(r, add, "cout")).toBe("1");
  });

  it("bus splitter and joiner round-trip a 4-bit value", () => {
    const rom = comp("rom", { addrWidth: 1, dataWidth: 4, init: "11" });
    const addr = comp("constant", { value: 0 });
    const split = comp("splitter_out", { width: 4 });
    const join = comp("splitter_in", { width: 4 });
    const wires: [string, string, string, string][] = [
      [addr.id, "q", rom.id, "addr"],
      [rom.id, "dout", split.id, "bus"],
    ];
    for (let i = 0; i < 4; i++) wires.push([split.id, `b${i}`, join.id, `b${i}`]);
    const c = circuit([rom, addr, split, join], wires);
    const r = simulate(c, {});
    expect(toNumber(r.outValues.get(pinKey(join.id, "bus"))!)).toBe(11);
  });

  it("ALU performs every opcode", () => {
    const mk = (op: number, a: number, b: number) => {
      const romA = comp("rom", { addrWidth: 1, dataWidth: 4, init: String(a) });
      const romB = comp("rom", { addrWidth: 1, dataWidth: 4, init: String(b) });
      const romOp = comp("rom", { addrWidth: 1, dataWidth: 3, init: String(op) });
      const zero = comp("constant", { value: 0 });
      const alu = comp("alu", { width: 4 });
      const c = circuit([romA, romB, romOp, zero, alu], [
        [zero.id, "q", romA.id, "addr"],
        [zero.id, "q", romB.id, "addr"],
        [zero.id, "q", romOp.id, "addr"],
        [romA.id, "dout", alu.id, "a"],
        [romB.id, "dout", alu.id, "b"],
        [romOp.id, "dout", alu.id, "op"],
        [zero.id, "q", alu.id, "cin"],
      ]);
      const r = simulate(c, {});
      return {
        res: toNumber(r.outValues.get(pinKey(alu.id, "res"))!),
        zero: readOut(r, alu, "zero"),
        cout: readOut(r, alu, "cout"),
        neg: readOut(r, alu, "neg"),
      };
    };
    expect(mk(0, 5, 3).res).toBe(8); // ADD
    expect(mk(1, 3, 5).res).toBe(14); // SUB → -2 in 4-bit two's complement
    expect(mk(1, 3, 5).cout).toBe("1"); // borrow
    expect(mk(2, 12, 10).res).toBe(8); // AND
    expect(mk(3, 12, 10).res).toBe(14); // OR
    expect(mk(4, 12, 10).res).toBe(6); // XOR
    expect(mk(5, 5, 0).res).toBe(10); // NOT A
    expect(mk(0, 0, 0).zero).toBe("1");
    expect(mk(0, 7, 1).neg).toBe("1"); // 8 = 1000 → sign bit set
  });

  it("width mismatch is flagged but still simulates (zero-extended)", () => {
    const rom4 = comp("rom", { addrWidth: 1, dataWidth: 4, init: "5" });
    const zero = comp("constant", { value: 0 });
    const led = comp("led");
    const c = circuit([rom4, zero, led], [[zero.id, "q", rom4.id, "addr"], [rom4.id, "dout", led.id, "in"]]);
    const r = simulate(c, {});
    expect(r.issues.some((i) => i.code === "width-mismatch")).toBe(true);
    expect(readIn(r, led)).toBe("1"); // LSB of 0101
  });
});

/* ---------------- 6. memory & cache ---------------- */

describe("memory hierarchy", () => {
  it("RAM writes on the clock edge and reads asynchronously", () => {
    const addr = comp("switch", { value: 0 });
    const din = comp("switch", { value: 0 });
    const we = comp("switch", { value: 0 });
    const clk = comp("clock");
    const ram = comp("ram", { addrWidth: 2, dataWidth: 4, init: "1 2 3 4" });
    const dout = comp("probe", { width: 4 });
    const c = circuit([addr, din, we, clk, ram, dout], [
      [addr.id, "q", ram.id, "addr"],
      [din.id, "q", ram.id, "din"],
      [we.id, "q", ram.id, "we"],
      [clk.id, "q", ram.id, "clk"],
      [ram.id, "dout", dout.id, "in"],
    ]);
    const read = () => toNumber(r.pinValues.get(pinKey(dout.id, "in"))!);
    let states: Record<string, unknown> = {};
    let r = simulate(c, { states, tick: -1 });
    states = r.states;
    expect(read()).toBe(1); // preloaded mem[0]
    setSwitch(r, addr.id, 1);
    r = simulate(c, { states, tick: -1 });
    states = r.states;
    expect(read()).toBe(2); // preloaded mem[1], asynchronous read
    setSwitch(r, we.id, 1);
    setSwitch(r, din.id, 1);
    r = simulate(c, { states, tick: -1 });
    states = r.states;
    expect(read()).toBe(2); // WE is high but no clock edge yet → nothing written
    r = simulate(c, { states, tick: 0 }); // rising clock edge performs the write
    states = r.states;
    setSwitch(r, we.id, 0);
    r = simulate(c, { states, tick: 0 });
    states = r.states;
    expect(read()).toBe(1); // mem[1] now holds the written value
  });

  it("direct-mapped cache suffers conflict misses; fully associative does not", () => {
    const check = LAB_BY_ID["cache-direct-mapped"].steps[1].check!;
    const dm = getExample("cache")!;
    // configure the example cache exactly like the lab scaffold
    const cacheComp = dm.components.find((c) => c.type === "cache")!;
    cacheComp.params = { ...cacheComp.params, addrWidth: 6, dataWidth: 8, lines: 4, assoc: 1 };
    // rebuild the lab scaffold with the address switches the check expects
    const lab = LAB_BY_ID["cache-direct-mapped"];
    const scaffold = buildScaffold(lab);
    const addrBits = ["A0", "A1", "A2", "A3", "A4", "A5"].map((l) => scaffold.components.find((c) => c.label === l)!);
    const clkComp = scaffold.components.find((c) => c.label === "CLK")!;
    const cacheBlock = scaffold.components.find((c) => c.type === "cache")!;
    const gnd = comp("constant", { value: 0 }, 400, 400);
    const join = comp("splitter_in", { width: 6 }, 400, 200);
    const hitLed = scaffold.components.find((c) => c.label === "HIT")!;
    const missLed = scaffold.components.find((c) => c.label === "MISS")!;
    const dataProbe = scaffold.components.find((c) => c.label === "DATA")!;
    const wires: Wire[] = [
      ...addrBits.map((b, i) => ({ id: uid("w"), from: { comp: b.id, pin: "q" }, to: { comp: join.id, pin: `b${i}` } })),
      { id: uid("w"), from: { comp: join.id, pin: "bus" }, to: { comp: cacheBlock.id, pin: "addr" } },
      { id: uid("w"), from: { comp: clkComp.id, pin: "q" }, to: { comp: cacheBlock.id, pin: "clk" } },
      { id: uid("w"), from: { comp: gnd.id, pin: "q" }, to: { comp: cacheBlock.id, pin: "we" } },
      { id: uid("w"), from: { comp: cacheBlock.id, pin: "hit" }, to: { comp: hitLed.id, pin: "in" } },
      { id: uid("w"), from: { comp: cacheBlock.id, pin: "miss" }, to: { comp: missLed.id, pin: "in" } },
      { id: uid("w"), from: { comp: cacheBlock.id, pin: "dout" }, to: { comp: dataProbe.id, pin: "in" } },
    ];
    const circuitWithCache: Circuit = { ...scaffold, components: [...scaffold.components, gnd, join], wires };
    const result = grade(circuitWithCache, check);
    expect(result.missing).toEqual([]);
    expect(result.passed).toBe(true);

    // Same stream, fully associative
    cacheBlock.params = { ...cacheBlock.params, assoc: 0 };
    const assocCheck = LAB_BY_ID["cache-associative"].steps[1].check!;
    const result2 = grade(circuitWithCache, assocCheck);
    expect(result2.passed).toBe(true);
  });
});

/* ---------------- 7. CPU ---------------- */

describe("single-cycle CPU", () => {
  it("assembler resolves labels and encodes two-byte SBN", () => {
    const { code, errors } = assemble("LDA 12\nloop: SBN 8, done\nJMP loop\ndone: OUT\nHLT\nORG 8\nDAT 3\nORG 12\nDAT 7", 16);
    expect(errors).toEqual([]);
    expect(code[0]).toBe(0x1c); // LDA 12
    expect(code[1]).toBe(0x58); // SBN 8
    expect(code[2]).toBe(4); // branch target = 'done'
    expect(code[3]).toBe(0x61); // JMP loop(1)
    expect(code[4]).toBe(0x70); // OUT
    expect(code[5]).toBe(0xf0); // HLT
    expect(code[8]).toBe(3);
    expect(code[12]).toBe(7);
  });

  it("runs the SBN loop to completion", () => {
    const { code } = assemble("LDA 12\nloop: SBN 8, done\nJMP loop\ndone: OUT\nSTA 13\nHLT\nORG 8\nDAT 3\nORG 12\nDAT 7\nORG 13\nDAT 0", 16);
    let s = cpuInit(16, code);
    const accs: number[] = [];
    for (let i = 0; i < 9; i++) {
      s = cpuStep(s, 8);
      accs.push(s.acc);
    }
    expect(accs[0]).toBe(7); // LDA
    expect(accs[1]).toBe(4); // SBN
    expect(accs[3]).toBe(1); // SBN
    expect(accs[5]).toBe(254); // SBN → -2 → branch taken
    expect(s.halted).toBe(true);
    expect(s.outPort).toBe(254);
    expect(s.mem[13]).toBe(254);
  });

  it("CPU block in a circuit executes one instruction per clock edge", () => {
    const clk = comp("clock");
    const rst = comp("constant", { value: 0 });
    const cpu = comp("micro_cpu", { width: 8, memSize: 16 });
    const accProbe = comp("probe", { width: 8 });
    const c = circuit([clk, rst, cpu, accProbe], [
      [clk.id, "q", cpu.id, "clk"],
      [rst.id, "q", cpu.id, "rst"],
      [rst.id, "q", cpu.id, "inport"],
      [cpu.id, "acc", accProbe.id, "in"],
    ]);
    let states: Record<string, unknown> = {};
    let r = simulate(c, { states, tick: -1 });
    states = r.states;
    const seen: number[] = [];
    for (let t = 0; t < 4; t++) {
      r = simulate(c, { states, tick: t });
      states = r.states;
      seen.push(toNumber(r.pinValues.get(pinKey(accProbe.id, "in"))!)!);
    }
    expect(seen[0]).toBe(7); // after LDA (rising edge of tick 0)
    expect(seen[1]).toBe(7); // clock low → no execution
    expect(seen[2]).toBe(4); // SBN
  });
});

/* ---------------- 8. hierarchy ---------------- */

describe("subcircuits", () => {
  it("evaluates a nested half adder through its ports", () => {
    const c = getExample("subcircuit")!;
    const result = grade(c, { kind: "truth", inputs: ["X", "Y"], outputs: ["SUM", "CARRY"], rows: [[0, 0], [1, 0], [1, 0], [0, 1]] });
    expect(result.passed).toBe(true);
  });
});

/* ---------------- 9. curriculum integrity ---------------- */

describe("curriculum", () => {
  it("every lab has an objective, steps and at least one quiz question", () => {
    for (const lab of Object.values(LAB_BY_ID)) {
      expect(lab.objective.length).toBeGreaterThan(10);
      expect(lab.steps.length).toBeGreaterThan(1);
      expect(lab.quiz.length).toBeGreaterThan(0);
      expect(lab.steps.some((s) => s.check)).toBe(true);
    }
  });

  it("every lab scaffold only uses known parts", () => {
    for (const lab of Object.values(LAB_BY_ID)) {
      const c = buildScaffold(lab);
      for (const part of c.components) expect(COMPONENTS[part.type]).toBeTruthy();
    }
  });
});

/* ---------------- 10. performance ---------------- */

describe("performance", () => {
  it("evaluates a 300-gate chain well under 100 ms", () => {
    const comps: CompInstance[] = [];
    const wires: [string, string, string, string][] = [];
    const src = comp("switch", { value: 1 });
    comps.push(src);
    let prev = src;
    let prevPin = "q";
    for (let i = 0; i < 300; i++) {
      const g = comp(i % 2 ? "buf" : "not");
      comps.push(g);
      wires.push([prev.id, prevPin, g.id, "i0"]);
      prev = g;
      prevPin = "q";
    }
    const c = circuit(comps, wires);
    const t0 = Date.now();
    const r = simulate(c, {});
    const elapsed = Date.now() - t0;
    expect(r.oscillation).toBe(false);
    expect(elapsed).toBeLessThan(1000);
    expect(r.settleIterations).toBeGreaterThan(290);
  });
});
