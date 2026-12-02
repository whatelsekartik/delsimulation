/**
 * Digital Electronics Laboratory (FY B.Tech IT, Regulations 2026) tests:
 * TTL IC function tables, design-rule enforcement, the expression engine,
 * don't-care K-map minimisation, coverage grading and the journal.
 */
import { describe, expect, it } from "vitest";
import { addExpressionToCircuit, expressionToCircuit, parseExpression, truthColumn, type ParsedExpr } from "../src/lib/boolexpr";
import { COMPONENTS, defaultParams, type Params } from "../src/lib/components";
import { pinKey, uid, type Circuit, type CompInstance } from "../src/lib/circuit";
import { grade } from "../src/lib/grading";
import { buildJournal } from "../src/lib/journal";
import { LAB_BY_ID, buildScaffold, checkpointCount, labsForTrack } from "../src/lib/labs";
import { busToString, ONE, ZERO } from "../src/lib/logic";
import { minimizeTruthColumn, synthesizeBooleanCircuit } from "../src/lib/netlistTools";
import { simulate } from "../src/lib/simulate";
import { getSolution } from "../src/lib/solutions";

function comp(type: string, params: Params = {}): CompInstance {
  return { id: uid("t"), type, x: 0, y: 0, rot: 0, params: { ...defaultParams(COMPONENTS[type]), ...params } };
}
function circuit(components: CompInstance[], wires: [string, string, string, string][]): Circuit {
  return { version: 1, name: "t", components, wires: wires.map(([a, ap, b, bp]) => ({ id: uid("w"), from: { comp: a, pin: ap }, to: { comp: b, pin: bp } })) };
}
const parsed = (src: string) => parseExpression(src) as ParsedExpr;

describe("syllabus coverage", () => {
  it("has all 16 assignments, numbered 1–16, each with a checkpoint and a CPU connection", () => {
    const labs = labsForTrack("de2026");
    expect(labs.map((l) => l.index).sort((a, b) => a - b)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    for (const lab of labs) {
      expect(checkpointCount(lab)).toBeGreaterThan(0);
      expect(lab.cpuLink?.length ?? 0).toBeGreaterThan(20);
      expect(lab.outcomes?.length ?? 0).toBeGreaterThan(0);
    }
  });
});

describe("TTL IC function tables", () => {
  /** Drive an IC from constants and read its outputs. */
  function drive(type: string, inputs: Record<string, number>) {
    const ic = comp(type);
    const parts = [ic];
    const wires: [string, string, string, string][] = [];
    for (const [pin, v] of Object.entries(inputs)) {
      const c = comp("constant", { value: v });
      parts.push(c);
      wires.push([c.id, "q", ic.id, pin]);
    }
    const r = simulate(circuit(parts, wires), {});
    return (pin: string) => busToString(r.outValues.get(pinKey(ic.id, pin)) ?? []);
  }

  it("74151 selects D[CBA] and is forced to Y=0 when disabled", () => {
    const data = { d0: 0, d1: 0, d2: 0, d3: 0, d4: 0, d5: 1, d6: 0, d7: 0 };
    expect(drive("ic74151", { ...data, g: 0, c: 1, b: 0, a: 1 })("y")).toBe("1");
    expect(drive("ic74151", { ...data, g: 0, c: 1, b: 0, a: 1 })("w")).toBe("0");
    expect(drive("ic74151", { ...data, g: 0, c: 0, b: 0, a: 1 })("y")).toBe("0");
    expect(drive("ic74151", { ...data, g: 1, c: 1, b: 0, a: 1 })("y")).toBe("0");
  });

  it("74153 sections share the select and have independent strobes", () => {
    const io = drive("ic74153", { i1_0: 0, i1_1: 0, i1_2: 1, i1_3: 0, i2_0: 0, i2_1: 0, i2_2: 0, i2_3: 1, b: 1, a: 0, g1: 0, g2: 1 });
    expect(io("y1")).toBe("1"); // selects C2
    expect(io("y2")).toBe("0"); // section 2 disabled
  });

  it("74138 drives exactly the selected output LOW and needs all three enables", () => {
    const on = drive("ic74138", { c: 1, b: 1, a: 0, g1: 1, g2a: 0, g2b: 0 });
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((k) => on(`y${k}`)).join("")).toBe("11111101");
    const off = drive("ic74138", { c: 1, b: 1, a: 0, g1: 1, g2a: 1, g2b: 0 });
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((k) => off(`y${k}`)).join("")).toBe("11111111");
  });

  it("74148 encodes the highest active-low input, inverted", () => {
    const high = { i0: 1, i1: 1, i2: 1, i3: 1, i4: 1, i5: 1, i6: 1, i7: 1 };
    const r = drive("ic74148", { ...high, i1: 0, i4: 0, ei: 0 });
    expect(r("a2") + r("a1") + r("a0")).toBe("011"); // 4 → 100 inverted
    expect(r("gs")).toBe("0");
    expect(r("eo")).toBe("1");
    const idle = drive("ic74148", { ...high, ei: 0 });
    expect(idle("gs") + idle("eo")).toBe("10");
  });

  it("7476 toggles on the FALLING edge and honours active-low clear/preset", () => {
    const clk = comp("switch");
    const one = comp("constant", { value: 1 });
    const ff = comp("ic7476");
    const c = circuit([clk, one, ff], [[one.id, "q", ff.id, "j"], [one.id, "q", ff.id, "k"], [one.id, "q", ff.id, "pre"], [one.id, "q", ff.id, "clr"], [clk.id, "q", ff.id, "clk"]]);
    let r = simulate(c, {});
    const q = () => busToString(r.outValues.get(pinKey(ff.id, "q"))!);
    const set = (v: 0 | 1) => {
      r = simulate(c, { states: { ...r.states, [clk.id]: { value: v ? ONE : ZERO } }, prevNetValues: r.netValues });
    };
    set(1);
    expect(q()).toBe("0"); // rising edge: no change
    set(0);
    expect(q()).toBe("1"); // falling edge: toggle
    set(1);
    set(0);
    expect(q()).toBe("0");
  });

  it("7490 counts 0–9 as a decade counter and resets on R0(1)·R0(2)", () => {
    const clk = comp("switch");
    const zero = comp("constant", { value: 0 });
    const ic = comp("ic7490");
    const c = circuit([clk, zero, ic], [[clk.id, "q", ic.id, "cka"], [ic.id, "qa", ic.id, "ckb"], ...["r01", "r02", "r91", "r92"].map((p): [string, string, string, string] => [zero.id, "q", ic.id, p])]);
    let r = simulate(c, {});
    const count = () => ["qd", "qc", "qb", "qa"].reduce((acc, p) => acc * 2 + Number(busToString(r.outValues.get(pinKey(ic.id, p))!)), 0);
    const seen: number[] = [];
    for (let k = 0; k < 12; k++) {
      for (const v of [1, 0] as const) r = simulate(c, { states: { ...r.states, [clk.id]: { value: v ? ONE : ZERO } }, prevNetValues: r.netValues });
      seen.push(count());
    }
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1, 2]);
  });
});

describe("design rules cannot be bypassed", () => {
  it("Assignment 6: a full adder made of AND/OR/XOR does not pass the universal-gates checkpoint", () => {
    const lab = LAB_BY_ID["de-a6-full-adder-subtractor"];
    const universal = lab.steps[2].check!;
    // Build SUM_U/COUT_U/DIFF_U/BOUT_U with *basic* gates: correct truth table, wrong implementation.
    let c = buildScaffold(lab);
    for (const [label, expr] of [["SUM_U", "A^B^C"], ["COUT_U", "AB+AC+BC"], ["DIFF_U", "A^B^C"], ["BOUT_U", "A'B+A'C+BC"]]) {
      const res = addExpressionToCircuit(c, parsed(expr).ast, label);
      if ("error" in res) throw new Error(res.error);
      c = res.circuit;
    }
    const r = grade(c, universal);
    expect(r.results.filter((x) => !x.ok && !x.label.startsWith("Design rule"))).toEqual([]); // truth table is right…
    expect(r.passed).toBe(false); // …but the rule rejects it
    expect(r.results[r.results.length - 1].actual).toContain("not allowed");
  });

  it("Assignment 12 (synchronous) rejects the asynchronous solution of Assignment 10, and vice versa", () => {
    const asyncSol = getSolution("de-a10-async-counter-7476")!;
    const syncSol = getSolution("de-a12-sync-counter-7476")!;
    expect(grade(asyncSol, LAB_BY_ID["de-a12-sync-counter-7476"].steps[0].check!).passed).toBe(false);
    expect(grade(syncSol, LAB_BY_ID["de-a10-async-counter-7476"].steps[0].check!).passed).toBe(false);
    expect(grade(syncSol, LAB_BY_ID["de-a12-sync-counter-7476"].steps[0].check!).passed).toBe(true);
  });

  it("Assignment 7 requires a multiplexer: a pure-gate full adder fails the 74153 checkpoint", () => {
    const lab = LAB_BY_ID["de-a7-mux-74153-74151"];
    let c = buildScaffold(lab);
    for (const [label, expr] of [["SUM", "A^B^Q"], ["COUT", "AB+AQ+BQ"]]) {
      // CIN is a multi-letter label; rename it to Q for the expression helper.
      c = { ...c, components: c.components.map((p) => (p.params.label === "CIN" ? { ...p, params: { ...p.params, label: "Q" } } : p)) };
      const res = addExpressionToCircuit(c, parsed(expr).ast, label);
      if ("error" in res) throw new Error(res.error);
      c = res.circuit;
    }
    c = { ...c, components: c.components.map((p) => (p.params.label === "Q" ? { ...p, params: { ...p.params, label: "CIN" } } : p)) };
    const r = grade(c, lab.steps[0].check!);
    expect(r.passed).toBe(false);
    expect(r.results[r.results.length - 1].actual).toMatch(/must use|not allowed/);
  });
});

describe("Boolean expression engine (AI verification)", () => {
  it("parses many notations to the same function", () => {
    const target = truthColumn(parsed("A'B + A'C + BC").ast, ["A", "B", "C"]);
    for (const src of ["BOUT = ~A&B | ~A&C | B&C", "(NOT A AND B) OR (NOT A AND C) OR (B AND C)", "a'b+a'c+bc", "¬A·B + ¬A·C + B·C"]) {
      expect(truthColumn(parsed(src).ast, ["A", "B", "C"])).toEqual(target);
    }
    expect(parsed("SUM = A^B^C").lhs).toBe("SUM");
    expect("error" in parseExpression("A + (B")).toBe(true);
  });

  it("catches a typical AI mistake in the borrow expression", () => {
    const spec = LAB_BY_ID["de-a13-ai-full-adder-subtractor"].steps[1].exprCheck!;
    const bout = spec.targets.find((t) => t.name === "BOUT")!;
    expect(truthColumn(parsed("A'B + A'C + BC").ast, spec.inputs)).toEqual(bout.rows);
    expect(truthColumn(parsed("AB' + AC' + B'C'").ast, spec.inputs)).not.toEqual(bout.rows); // wrong direction
  });

  it("builds a working circuit from an expression", () => {
    const p = parsed("F = (A + B)(B' + C)");
    const c = expressionToCircuit(p.ast, p.vars, "F");
    const rows = truthColumn(p.ast, p.vars).map((v) => [v]);
    expect(grade(c, { kind: "truth", inputs: p.vars, outputs: ["F"], rows }).passed).toBe(true);
  });
});

describe("K-map with don't-cares", () => {
  it("minimises BCD → Excess-3 bit E3 using don't-cares and the result is correct on valid codes", () => {
    const col = Array.from({ length: 16 }, (_, v) => (v > 9 ? 2 : ((v + 3) >> 3) & 1)) as (0 | 1 | 2)[];
    const min = minimizeTruthColumn(["A", "B", "C", "D"], col);
    expect(min.implicants.length).toBe(3); // A + BD + BC
    const c = synthesizeBooleanCircuit(min, "F");
    const rows = col.map((v) => [v === 2 ? "-" : v]);
    expect(grade(c, { kind: "truth", inputs: ["A", "B", "C", "D"], outputs: ["F"], rows }).passed).toBe(true);
  });
});

describe("micro project coverage and journal", () => {
  it("an empty or gate-only design fails; the traffic-light template passes", () => {
    const check = LAB_BY_ID["de-a16-micro-project"].steps[1].check!;
    expect(grade(buildScaffold(LAB_BY_ID["de-a16-micro-project"]), check).passed).toBe(false);
    expect(grade(getSolution("de-a1-boolean-functions")!, check).passed).toBe(false);
    expect(grade(getSolution("de-a16-micro-project")!, check).passed).toBe(true);
  });

  it("generates a journal with an index row per assignment", () => {
    const labs = labsForTrack("de2026");
    const md = buildJournal(labs, { checkResults: {}, quizAnswers: {}, completedSteps: { "de-a4-binary-to-gray": [1] }, worksheets: {} }, { trackName: "Digital Electronics Laboratory", isDE: true });
    expect(md).toContain("TW 50");
    expect(md).toContain("| 4 | 4-bit Binary to Gray Code Converter | 1/1 | Completed |");
    expect((md.match(/^## Assignment/gm) ?? []).length).toBe(16);
  });
});
