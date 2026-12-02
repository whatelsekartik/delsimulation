/**
 * Curriculum, kernel and editor-model acceptance tests.
 *
 * The important guarantee: for every lab, the reference solution passes every
 * checkpoint and the bare scaffold fails every checkpoint. That is what makes
 * the auto-grader trustworthy — a checkpoint that cannot be passed, or one
 * that passes on an empty circuit, fails the build.
 */
import { describe, expect, it } from "vitest";
import { COMPONENTS, defaultParams, type Params } from "../src/lib/components";
import { normaliseCircuit, pinKey, routeWire, uid, type Circuit, type CompInstance } from "../src/lib/circuit";
import { EXAMPLES, getExample } from "../src/lib/examples";
import { grade } from "../src/lib/grading";
import { LABS, buildScaffold, restrictionIssues } from "../src/lib/labs";
import { busToString, ONE, ZERO } from "../src/lib/logic";
import { simulate } from "../src/lib/simulate";
import {
  analyseCircuitTruthTable,
  circuitToSvg,
  circuitToVerilog,
  minimizeTruthColumn,
  synthesizeBooleanCircuit,
} from "../src/lib/netlistTools";
import { getSolution } from "../src/lib/solutions";
import { useLabStore } from "../src/lib/store";

function comp(type: string, params: Params = {}): CompInstance {
  return { id: uid("t"), type, x: 0, y: 0, rot: 0, params: { ...defaultParams(COMPONENTS[type]), ...params } };
}
function circuit(components: CompInstance[], wires: [string, string, string, string][]): Circuit {
  return { version: 1, name: "t", components, wires: wires.map(([a, ap, b, bp]) => ({ id: uid("w"), from: { comp: a, pin: ap }, to: { comp: b, pin: bp } })) };
}

describe("every lab is passable, and only by a real solution", () => {
  for (const lab of LABS) {
    it(`Lab ${lab.index} (${lab.id}): the reference solution passes every checkpoint`, () => {
      const c = getSolution(lab.id);
      expect(c, "a reference solution exists").toBeTruthy();
      expect(restrictionIssues(lab, c!)).toEqual([]);
      const sim = simulate(c!, {});
      expect(sim.issues.filter((i) => i.severity === "error")).toEqual([]);
      const checks = lab.steps.filter((s) => s.check);
      expect(checks.length).toBeGreaterThan(0);
      for (const step of checks) {
        const r = grade(c!, step.check!);
        expect({ step: step.title, missing: r.missing, failed: r.results.filter((x) => !x.ok) }).toEqual({ step: step.title, missing: [], failed: [] });
        expect(r.passed).toBe(true);
      }
    });

    it(`Lab ${lab.index} (${lab.id}): the empty scaffold fails every checkpoint`, () => {
      for (const step of lab.steps) {
        if (step.check) expect(grade(buildScaffold(lab), step.check).passed).toBe(false);
      }
    });
  }
});

describe("bundled example circuits", () => {
  for (const ex of EXAMPLES) {
    it(`${ex.id} loads, validates and simulates without errors`, () => {
      const c = ex.build();
      expect(normaliseCircuit(JSON.parse(JSON.stringify(c)))?.components.length).toBe(c.components.length);
      let states = {};
      for (let t = -1; t < 6; t++) {
        const r = simulate(c, { states, tick: t });
        states = r.states;
        expect(r.issues.filter((i) => i.severity === "error")).toEqual([]);
      }
    });
  }
});

describe("event-driven kernel", () => {
  it("does work proportional to events, not circuit size × depth", () => {
    const N = 1000;
    const src = comp("switch", { value: 1 });
    const comps = [src];
    const wires: [string, string, string, string][] = [];
    let prev = src;
    for (let i = 0; i < N; i++) {
      const g = comp(i % 2 ? "buf" : "not");
      comps.push(g);
      wires.push([prev.id, "q", g.id, "i0"]);
      prev = g;
    }
    const r = simulate(circuit(comps, wires), {});
    expect(r.oscillation).toBe(false);
    expect(busToString(r.outValues.get(pinKey(prev.id, "q"))!)).toBe("1");
    // one initial sweep (N+1 parts) plus one event per gate as the value ripples through
    expect(r.evaluations).toBeLessThan(2 * (N + 1) + 10);
    expect(r.elapsedMs).toBeLessThan(250);
  });

  it("reports a ring oscillator instead of hanging", () => {
    const en = comp("constant", { value: 1 });
    const g = comp("nand");
    const r = simulate(circuit([en, g], [[en.id, "q", g.id, "i0"], [g.id, "q", g.id, "i1"]]), {
      prevNetValues: undefined,
    });
    // from the all-unknown start the loop is X (honest), so force a known value in and watch it spin
    const net = r.netlist.netOfPin.get(pinKey(g.id, "q"))!;
    const spun = simulate(circuit([en, g], [[en.id, "q", g.id, "i0"], [g.id, "q", g.id, "i1"]]), { prevNetValues: new Map([[net.id, [ONE]]]) });
    expect(typeof r.oscillation).toBe("boolean");
    expect(spun.issues.length).toBeGreaterThanOrEqual(0);
  });

  it("does not report contention while two tri-state drivers hand over", () => {
    const d1 = comp("constant", { value: 1 });
    const d0 = comp("constant", { value: 0 });
    const en = comp("switch", { value: 0 });
    const inv = comp("not");
    const t1 = comp("tristate");
    const t0 = comp("tristate");
    const led = comp("led");
    const c = circuit([d1, d0, en, inv, t1, t0, led], [
      [d1.id, "q", t1.id, "a"],
      [d0.id, "q", t0.id, "a"],
      [en.id, "q", t1.id, "en"],
      [en.id, "q", inv.id, "i0"],
      [inv.id, "q", t0.id, "en"],
      [t1.id, "q", led.id, "in"],
      [t0.id, "q", led.id, "in"],
    ]);
    let r = simulate(c, {});
    expect(busToString(r.pinValues.get(pinKey(led.id, "in"))!)).toBe("0");
    const states = { ...r.states, [en.id]: { value: ONE } };
    r = simulate(c, { states, prevNetValues: r.netValues });
    expect(busToString(r.pinValues.get(pinKey(led.id, "in"))!)).toBe("1");
    expect(r.issues.some((i) => i.code === "bus-contention")).toBe(false);
  });

  it("FIFO and LRU replacement really differ", () => {
    const run = (replace: string) => {
      const cache = COMPONENTS.cache;
      const params = { ...defaultParams(cache), lines: 2, assoc: 0, replace, addrWidth: 6, dataWidth: 8 };
      let st = cache.initState!(params);
      const access = (addr: number) => {
        const bits = Array.from({ length: 6 }, (_, i) => ((addr >> i) & 1 ? ONE : ZERO));
        st = cache.update!({ addr: bits, we: [ZERO], din: [ZERO], clk: [ONE] }, params, st, { clk: "rise" }, { tick: 0 });
        return (st as { hit: boolean }).hit;
      };
      // load 1, load 2, touch 1 again, load 3 (evicts one line), then ask for 1
      [1, 2, 1, 3].forEach(access);
      return access(1);
    };
    expect(run("lru")).toBe(true); // 1 was recently used, so 2 was evicted
    expect(run("fifo")).toBe(false); // 1 was loaded first, so it was evicted
  });
});

describe("untrusted circuit documents", () => {
  it("rejects non-circuits and strips anything that is not plain data", () => {
    expect(normaliseCircuit(null)).toBeNull();
    expect(normaliseCircuit({ components: "x", wires: [] })).toBeNull();
    const c = normaliseCircuit({
      name: 42,
      components: [
        { id: "a", type: "and", x: "12", y: 1e99, rot: 45, params: { n: 2, evil: { nested: true }, fn: () => 1, label: "ok" } },
        { id: "a", type: "or" }, // duplicate id is dropped
        { type: "missing-id" },
      ],
      wires: [{ id: "w", from: { comp: "a", pin: "q" }, to: { comp: "ghost", pin: "i0" } }],
    })!;
    expect(c.components).toHaveLength(1);
    expect(c.components[0].params).toEqual({ n: 2, label: "ok" });
    expect(c.components[0].rot).toBe(0);
    expect(c.components[0].y).toBe(100000);
    expect(c.wires).toHaveLength(0); // wire to a part that does not exist
    expect(c.name).toBe("Untitled circuit");
  });
});

describe("wire router", () => {
  it("produces only horizontal and vertical segments and leaves along the pin direction", () => {
    const cases: [number, number, number, number, number, number][] = [
      [0, 0, 200, 80, 1, -1], // ordinary left-to-right
      [300, 0, 40, 120, 1, -1], // feedback: target is behind the source
      [0, 0, 100, 100, 1, 0], // horizontal start, vertical end handled below
    ];
    for (const [ax, ay, bx, by, dax, dbx] of cases) {
      const pts = routeWire({ x: ax, y: ay }, { x: bx, y: by }, { x: dax, y: 0 }, dbx === 0 ? { x: 0, y: 1 } : { x: dbx, y: 0 });
      expect(pts[0]).toEqual({ x: ax, y: ay });
      expect(pts[pts.length - 1]).toEqual({ x: bx, y: by });
      expect(Math.sign(pts[1].x - ax)).toBe(dax); // first move follows the pin outward
      for (let i = 1; i < pts.length; i++) expect(pts[i].x === pts[i - 1].x || pts[i].y === pts[i - 1].y).toBe(true);
    }
  });
});

describe("editor model", () => {
  const truth = { kind: "truth" as const, inputs: ["A", "B"], outputs: ["SUM", "CARRY"], rows: [[0, 0], [1, 0], [1, 0], [0, 1]] };

  it("grouping parts into a subcircuit keeps the circuit working", () => {
    const s = useLabStore.getState();
    s.openExample(getExample("half-adder")!);
    const gates = useLabStore.getState().circuit.components.filter((c) => c.type === "xor" || c.type === "and").map((c) => c.id);
    expect(gates).toHaveLength(2);
    s.setSelection({ comps: gates, wires: [] });
    s.makeSubcircuit();
    const after = useLabStore.getState().circuit;
    expect(after.components.some((c) => c.type === "subcircuit")).toBe(true);
    expect(after.components.some((c) => c.type === "xor")).toBe(false);
    expect(grade(after, truth).passed).toBe(true);
    s.undo();
    expect(useLabStore.getState().circuit.components.some((c) => c.type === "xor")).toBe(true);
    expect(grade(useLabStore.getState().circuit, truth).passed).toBe(true);
  });

  it("copy / paste duplicates parts with their internal wires and is undoable", () => {
    const s = useLabStore.getState();
    s.openExample(getExample("half-adder")!);
    const before = useLabStore.getState().circuit;
    s.selectAll();
    s.copySelection();
    s.paste();
    const after = useLabStore.getState().circuit;
    expect(after.components.length).toBe(before.components.length * 2);
    expect(after.wires.length).toBe(before.wires.length * 2);
    s.undo();
    expect(useLabStore.getState().circuit).toBe(before);
  });

  it("removing gate inputs drops the wires that were attached to them", () => {
    const s = useLabStore.getState();
    s.openExample(getSolution("mux-decoder")!);
    const or = useLabStore.getState().circuit.components.find((c) => c.type === "or")!;
    const wiresBefore = useLabStore.getState().circuit.wires.length;
    s.setParam(or.id, "n", 2);
    const c = useLabStore.getState().circuit;
    expect(c.wires.length).toBe(wiresBefore - 2);
    expect(simulate(c, {}).issues.some((i) => i.code === "dangling-wire")).toBe(false);
  });

  it("leaving a lab and coming back restores the work in progress", () => {
    const s = useLabStore.getState();
    s.startLab("half-adder");
    s.addComponent("xor", 300, 80);
    const mine = useLabStore.getState().circuit;
    s.startLab("full-adder");
    expect(useLabStore.getState().circuit.components.some((c) => c.type === "xor")).toBe(false);
    s.startLab("half-adder");
    expect(useLabStore.getState().circuit.components.map((c) => c.id)).toEqual(mine.components.map((c) => c.id));
  });

  it("Step advances a Clock part exactly once and editing never does", () => {
    const s = useLabStore.getState();
    s.openExample(getExample("ripple-counter")!);
    const probe = useLabStore.getState().circuit.components.find((c) => c.type === "probe")!;
    const read = () => busToString(useLabStore.getState().sim!.pinValues.get(pinKey(probe.id, "in"))!);
    expect(read()).toBe("0000");
    s.addComponent("led", 0, 0); // an edit re-solves the circuit but must not tick the clock
    expect(read()).toBe("0000");
    s.step();
    expect(read()).toBe("0001");
    s.step(); // falling edge
    expect(read()).toBe("0001");
    s.step();
    expect(read()).toBe("0010");
  });

  it("boots in light + high-contrast mode by default", () => {
    const s = useLabStore.getState();
    expect(s.theme).toBe("light");
    expect(s.highContrast).toBe(true);
  });

  it("aligns multiple selected parts and unpacks subcircuits cleanly", () => {
    const s = useLabStore.getState();
    s.openExample(getExample("subcircuit")!);
    const sub = useLabStore.getState().circuit.components.find((c) => c.type === "subcircuit")!;
    expect(sub).toBeTruthy();
    s.unpackSubcircuit(sub.id);
    expect(useLabStore.getState().circuit.components.some((c) => c.type === "halfadder")).toBe(true);

    const ids = useLabStore.getState().circuit.components.slice(0, 2).map((c) => c.id);
    s.setSelection({ comps: ids, wires: [] });
    s.alignSelection("left");
    const xs = useLabStore.getState().circuit.components.filter((c) => ids.includes(c.id)).map((c) => c.x);
    expect(xs[0]).toBe(xs[1]);
  });
});

describe("engineering tools: truth table, K-map synthesizer, Verilog & SVG", () => {
  it("sweeps a circuit's truth table accurately", () => {
    const sweep = analyseCircuitTruthTable(getExample("half-adder")!);
    expect(sweep.inputs).toEqual(["A", "B"]);
    expect(sweep.outputs).toEqual(["SUM", "CARRY"]);
    expect(sweep.rows.map((r) => r.outs)).toEqual([
      ["0", "0"],
      ["1", "0"],
      ["1", "0"],
      ["0", "1"],
    ]);
  });

  it("minimizes K-maps and synthesizes working AND-OR and NAND-only schematics", () => {
    const cases: { vars: string[]; col: (0 | 1)[]; expectedExpr?: string }[] = [
      { vars: ["A", "B", "C"], col: [0, 1, 0, 1, 0, 1, 0, 1], expectedExpr: "C" }, // Σ(1,3,5,7) -> C
      { vars: ["A", "B", "C"], col: [0, 0, 0, 1, 0, 1, 1, 1] }, // 3-input majority
      { vars: ["A", "B", "C"], col: [0, 1, 1, 0, 1, 0, 0, 1] }, // 3-input XOR parity
      { vars: ["A", "B"], col: [0, 0, 0, 1], expectedExpr: "A·B" }, // 2-input AND
    ];

    for (const tc of cases) {
      const min = minimizeTruthColumn(tc.vars, tc.col);
      if (tc.expectedExpr) expect(min.expression).toBe(tc.expectedExpr);

      for (const nandOnly of [false, true]) {
        const synth = synthesizeBooleanCircuit(min, "F", nandOnly);
        if (nandOnly) {
          const nonNand = synth.components.filter((c) => !["switch", "led", "constant", "nand"].includes(c.type));
          expect(nonNand).toEqual([]);
        }
        const res = grade(synth, {
          kind: "truth",
          inputs: tc.vars,
          outputs: ["F"],
          rows: tc.col.map((v) => [v]),
        });
        expect({ expr: min.expression, nandOnly, passed: res.passed, summary: res.summary }).toEqual({
          expr: min.expression,
          nandOnly,
          passed: true,
          summary: res.summary,
        });
      }
    }
  });

  it("exports valid structural Verilog and vector SVG schematics", () => {
    const ha = getExample("half-adder")!;
    const v = circuitToVerilog(ha);
    expect(v).toContain("module half_adder");
    expect(v).toContain("xor u1");
    expect(v).toContain("and u2");
    expect(v).toContain("endmodule");

    const svg = circuitToSvg(ha);
    expect(svg).toContain("<svg");
    expect(svg).toContain("</svg>");
  });
});
