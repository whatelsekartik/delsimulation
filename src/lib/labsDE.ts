/**
 * labsDE.ts — FY B.Tech (Information Technology) · Digital Electronics
 * Laboratory · Regulations 2026 w.e.f. 2026-27.
 *
 * One lab per assignment in the syllabus booklet's "Suggested List of
 * Assignments" (1–16). Labs are grouped by the course outcome they
 * demonstrate (CO1 gates, CO2 combinational, CO3 sequential) plus the micro
 * project. Each checkpoint replays golden vectors and, where the assignment
 * prescribes an implementation ("using universal gates", "using IC 74138",
 * "synchronous counter"), also enforces it with a design rule.
 */
import type { Params } from "./components";
import type { ConeRule, Expected, ScriptStep } from "./grading";
import type { Lab, Module, ScaffoldPart } from "./labs";

export const DE_MODULES: Module[] = [
  { id: 101, name: "CO1 · Boolean functions with basic & universal gates", blurb: "Realise Boolean expressions and arithmetic circuits with gates.", track: "de2026" },
  { id: 102, name: "CO2 · Combinational logic circuits", blurb: "Code converters and MSI ICs: 74151, 74153, 74138, 74148.", track: "de2026" },
  { id: 103, name: "CO3 · Sequential circuits with flip-flops", blurb: "MS-JK (7476) asynchronous & synchronous counters, 7490 modulo-N and BCD counters.", track: "de2026" },
  { id: 104, name: "Micro Project", blurb: "Apply gates, flip-flops and sequential logic in one design.", track: "de2026" },
];

const M1 = "CO1 · Boolean functions with basic & universal gates";
const M2 = "CO2 · Combinational logic circuits";
const M3 = "CO3 · Sequential circuits with flip-flops";
const M4 = "Micro Project";

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

const sp = (type: string, label: string, x: number, y: number, params?: Params): ScaffoldPart => ({
  type,
  x,
  y,
  label,
  params: { label, ...(params ?? {}) },
});
const col = (type: string, labels: string[], x: number, y0: number, gap: number, params?: Params) =>
  labels.map((l, i) => sp(type, l, x, y0 + i * gap, params));

const bits4 = (n: number): number[] => [(n >> 3) & 1, (n >> 2) & 1, (n >> 1) & 1, n & 1];

/** Truth rows for n inputs (inputs[0] = MSB). */
function rowsOf(n: number, fn: (v: number, bits: number[]) => Expected[]): Expected[][] {
  return Array.from({ length: 1 << n }, (_, v) => fn(v, Array.from({ length: n }, (_, k) => (v >> (n - 1 - k)) & 1)));
}

const fullAdder = (a: number, b: number, c: number): (0 | 1)[] => [(a ^ b ^ c) as 0 | 1, ((a & b) | (a & c) | (b & c)) as 0 | 1];
const fullSub = (a: number, b: number, c: number): (0 | 1)[] => [(a ^ b ^ c) as 0 | 1, (((1 - a) & b) | ((1 - a) & c) | (b & c)) as 0 | 1];
const FA_FS_ROWS = rowsOf(3, (_v, [a, b, c]) => [...fullAdder(a, b, c), ...fullSub(a, b, c)]) as (0 | 1)[][];
const column = (rows: (0 | 1)[][], idx: number) => rows.map((r) => r[idx]);

const BASIC = ["and", "or", "not", "xor", "xnor", "buf"];
const UNIVERSAL = ["nand", "nor"];
const JK = ["ic7476", "jkff"];
const GLUE = ["and", "or", "not", "nand", "nor", "xor", "xnor"];

/** Counter script: assert the outputs (MSB first) after every full clock pulse. */
function counterScript(outs: string[], seq: (k: number) => number, pulses: number, opts: { clear?: boolean; extra?: Record<string, Expected> } = {}): ScriptStep[] {
  const exp = (v: number) => Object.fromEntries(outs.map((o, idx) => [o, (v >> (outs.length - 1 - idx)) & 1]));
  const steps: ScriptStep[] = opts.clear
    ? [
        { reset: true, set: { ...(opts.extra ?? {}), CLR: 0, CLK: 0 }, expect: exp(0), note: "clear: C̅L̅R̅ = 0 → count 0" },
        { set: { CLR: 1 }, note: "release clear (C̅L̅R̅ = 1)" },
      ]
    : [{ reset: true, set: { ...(opts.extra ?? {}), CLK: 0 }, expect: exp(0), note: "power-on state → count 0" }];
  for (let k = 1; k <= pulses; k++) {
    steps.push({ set: { CLK: 1 }, note: `clock pulse ${k}: CLK = 1` });
    steps.push({ set: { CLK: 0 }, expect: exp(seq(k)), note: `after pulse ${k} → ${seq(k)} (${seq(k).toString(2).padStart(outs.length, "0")})` });
  }
  return steps;
}

const viaGates = (outputs: string[], title: string, allowed: string[]): ConeRule => ({ outputs, title, allowed });

/* ================================================================== *
 * CO1 — Boolean functions, adders and subtractors
 * ================================================================== */

const a1: Lab = {
  id: "de-a1-boolean-functions",
  track: "de2026",
  module: 101,
  moduleName: M1,
  index: 1,
  title: "Boolean Functions using Logic Gates",
  difficulty: "Intro",
  minutes: 30,
  outcomes: ["CO1"],
  ics: ["IC 7408 (AND)", "IC 7432 (OR)", "IC 7404 (NOT)", "IC 7486 (XOR)", "IC 7400 (NAND)", "IC 7402 (NOR)"],
  tools: ["expr", "kmap", "truth"],
  objective: "Realise a Sum-of-Products and a Product-of-Sums Boolean function with logic gates and verify their truth tables.",
  prerequisites: ["Boolean algebra", "Truth tables", "De Morgan's theorems"],
  theory:
    "Any Boolean function can be written as a Sum of Products (SOP — OR of AND terms) or a Product of Sums (POS — AND of OR terms). An SOP maps directly onto an AND–OR gate network and a POS onto an OR–AND network. On the trainer kit each gate type comes from its own TTL IC: 7408 (quad 2-input AND), 7432 (OR), 7404 (hex inverter), 7486 (XOR), 7400 (NAND) and 7402 (NOR). Pin 14 is Vcc (+5 V) and pin 7 is GND on all of them.",
  task: "Realise F1 = A·B + A'·C (SOP) and F2 = (A + B)·(B' + C) (POS) with basic gates. Drive the LEDs F1 and F2.",
  inputs: ["A", "B", "C"],
  outputs: ["F1", "F2"],
  scaffold: [...col("switch", ["A", "B", "C"], 40, 60, 90), sp("led", "F1", 760, 100), sp("led", "F2", 760, 300)],
  steps: [
    {
      title: "Write the truth tables",
      body: "Before wiring, fill in the 8-row truth table for both functions in your journal. F1 = 1 when (A = 1 and B = 1) or (A = 0 and C = 1). F2 = 1 only when (A + B) and (B' + C) are both 1.",
      hint: "F1 is a 2:1 multiplexer: A selects between C (A = 0) and B (A = 1).",
    },
    {
      title: "Realise F1 = A·B + A'·C",
      body: "Use one NOT (A'), two 2-input ANDs and one 2-input OR. Wire the OR output to the LED F1.",
      checkTitle: "F1 truth table",
      check: {
        kind: "truth",
        inputs: ["A", "B", "C"],
        outputs: ["F1"],
        rows: rowsOf(3, (_v, [a, b, c]) => [(a & b) | ((1 - a) & c)]),
        cone: viaGates(["F1"], "basic gates", BASIC.concat(UNIVERSAL)),
      },
      hint: "Rows that must be 1: 001, 011, 110, 111.",
    },
    {
      title: "Realise F2 = (A + B)·(B' + C)",
      body: "Use two 2-input ORs (one fed by B'), a NOT for B' and one AND. Wire the AND output to F2.",
      checkTitle: "F2 truth table",
      check: {
        kind: "truth",
        inputs: ["A", "B", "C"],
        outputs: ["F2"],
        rows: rowsOf(3, (_v, [a, b, c]) => [(a | b) & ((1 - b) | c)]),
        cone: viaGates(["F2"], "basic gates", BASIC.concat(UNIVERSAL)),
      },
      hint: "Rows that must be 1: 011, 100, 101, 111.",
    },
    {
      title: "Explore: let the tools check you",
      body: "Open Tools → Expression, type F1's expression and compare the generated truth table with yours. Then open the K-Map and confirm that F1 cannot be simplified further.",
    },
  ],
  mistakes: [
    "Leaving an unused gate input floating — on the kit it floats HIGH, in the simulator it reads X.",
    "Forgetting the Vcc (pin 14) and GND (pin 7) connections of each IC on the trainer kit.",
    "Mixing up SOP and POS: F2 needs OR gates first, then AND.",
  ],
  quiz: [
    { q: "An SOP expression is implemented most directly with:", options: ["OR–AND", "AND–OR", "NAND–NOR", "XOR–XNOR"], answer: 1, why: "Products are ANDs, and their sum is an OR, so the structure is AND gates feeding one OR gate." },
    { q: "Pin 14 and pin 7 of a 14-pin TTL gate IC are:", options: ["Input and output", "Vcc and GND", "Enable and clock", "Unused"], answer: 1, why: "Standard 74xx 14-pin packages use pin 14 for +5 V and pin 7 for ground." },
  ],
  cpuLink:
    "A CPU's hardwired control unit is a large set of Boolean functions: every control signal (RegWrite, MemRead, ALUSrc, …) is a sum of products of the opcode bits, built exactly like F1 and F2.",
};

const a6: Lab = {
  id: "de-a6-full-adder-subtractor",
  track: "de2026",
  module: 101,
  moduleName: M1,
  index: 6,
  title: "Full Adder / Subtractor using Basic and Universal Gates",
  difficulty: "Core",
  minutes: 60,
  outcomes: ["CO1"],
  ics: ["IC 7486 (XOR)", "IC 7408 (AND)", "IC 7432 (OR)", "IC 7404 (NOT)", "IC 7400 (NAND)", "IC 7402 (NOR)"],
  tools: ["expr", "truth"],
  objective: "Implement a full adder and a full subtractor, first with basic gates and then using only universal gates.",
  prerequisites: ["Assignment 1", "Binary addition and subtraction"],
  theory:
    "A full adder adds A, B and a carry-in C: SUM = A ⊕ B ⊕ C and COUT = AB + AC + BC. A full subtractor computes A − B − Bin: DIFF = A ⊕ B ⊕ Bin and BOUT = A'B + A'Bin + B·Bin. The two circuits share the same difference/sum expression and differ only in the carry/borrow term. NAND and NOR are universal gates: NOT, AND, OR and XOR can all be built from either one alone. An XOR needs four 2-input NANDs, and a full adder needs nine.",
  task: "Inputs A, B and C (C = carry-in for the adder, borrow-in for the subtractor). Part 1: SUM, COUT, DIFF and BOUT with basic gates. Part 2: SUM_U, COUT_U, DIFF_U and BOUT_U using only NAND and/or NOR gates.",
  inputs: ["A", "B", "C"],
  outputs: ["SUM", "COUT", "DIFF", "BOUT", "SUM_U", "COUT_U", "DIFF_U", "BOUT_U"],
  scaffold: [
    ...col("switch", ["A", "B", "C"], 40, 120, 110),
    ...col("led", ["SUM", "COUT", "DIFF", "BOUT"], 980, 40, 70),
    ...col("led", ["SUM_U", "COUT_U", "DIFF_U", "BOUT_U"], 980, 360, 70),
  ],
  steps: [
    {
      title: "Part 1a · Full adder with basic gates",
      body: "SUM = A ⊕ B ⊕ C (a 3-input XOR, or two 2-input XORs). COUT = AB + AC + BC, or equivalently AB + C(A ⊕ B), which reuses the first XOR.",
      checkTitle: "Full adder (basic gates)",
      check: {
        kind: "truth",
        inputs: ["A", "B", "C"],
        outputs: ["SUM", "COUT"],
        rows: FA_FS_ROWS.map((r) => [r[0], r[1]]),
        cone: viaGates(["SUM", "COUT"], "basic gates (AND, OR, NOT, XOR)", BASIC),
      },
      hint: "COUT is the majority function: 1 whenever at least two inputs are 1.",
    },
    {
      title: "Part 1b · Full subtractor with basic gates",
      body: "DIFF = A ⊕ B ⊕ C. BOUT = A'B + A'C + BC: a borrow is needed when the subtrahend (B + Bin) exceeds A.",
      checkTitle: "Full subtractor (basic gates)",
      check: {
        kind: "truth",
        inputs: ["A", "B", "C"],
        outputs: ["DIFF", "BOUT"],
        rows: FA_FS_ROWS.map((r) => [r[2], r[3]]),
        cone: viaGates(["DIFF", "BOUT"], "basic gates (AND, OR, NOT, XOR)", BASIC),
      },
      hint: "BOUT differs from COUT only by using A' instead of A in two of the terms.",
    },
    {
      title: "Part 2 · Universal gates only",
      body: "Rebuild both circuits on the _U outputs with NAND and/or NOR only. XOR from NANDs: n1 = NAND(A,B), XOR = NAND(NAND(A,n1), NAND(B,n1)). COUT_U = NAND(NAND(A,B), NAND(A⊕B, C)). For BOUT_U, an inverter is a NAND with both inputs tied together.",
      checkTitle: "Full adder & subtractor (universal gates)",
      check: {
        kind: "truth",
        inputs: ["A", "B", "C"],
        outputs: ["SUM_U", "COUT_U", "DIFF_U", "BOUT_U"],
        rows: FA_FS_ROWS,
        cone: viaGates(["SUM_U", "COUT_U", "DIFF_U", "BOUT_U"], "universal gates only (NAND / NOR)", UNIVERSAL),
      },
      hint: "BOUT = A'B + C·(A ⊕ B)'. Each AND–OR pair becomes NAND–NAND.",
    },
  ],
  mistakes: [
    "Using OR instead of XOR for the sum: it fails for A = B = 1.",
    "Swapping A and B in the subtractor: subtraction is not commutative, BOUT must use A'.",
    "Leaving an AND gate in the universal-gate version; the design rule reports exactly which part type is not allowed.",
  ],
  quiz: [
    { q: "How many 2-input NAND gates make a full adder (minimum)?", options: ["5", "7", "9", "12"], answer: 2, why: "Two NAND-XORs (4 each) share their first NAND, and one extra NAND combines the carries: 9 gates." },
    { q: "Full subtractor BOUT for A=0, B=1, Bin=1 is:", options: ["0", "1", "X", "depends on DIFF"], answer: 1, why: "0 − 1 − 1 = −2 needs a borrow; DIFF = 0 and BOUT = 1." },
  ],
  cpuLink:
    "The full adder is the bit-slice of every CPU ALU, and subtraction reuses it with B inverted and carry-in = 1 (two's complement). Standard-cell libraries are built mostly from NAND/NOR cells, just like Part 2.",
};

const a13: Lab = {
  id: "de-a13-ai-full-adder-subtractor",
  track: "de2026",
  module: 101,
  moduleName: M1,
  index: 13,
  title: "Full Adder / Subtractor with an AI Tool — verified manually",
  difficulty: "Core",
  minutes: 45,
  outcomes: ["CO1"],
  ics: ["IC 7486 (XOR)", "IC 7408 (AND)", "IC 7432 (OR)", "IC 7404 (NOT)", "Digital Trainer Kit"],
  tools: ["expr", "truth"],
  objective: "Use an AI assistant to propose the full adder / subtractor equations, prove them correct (or catch the AI's mistake), implement them with basic gates and verify the truth table manually.",
  prerequisites: ["Assignment 6"],
  theory:
    "AI assistants are useful for drafting logic but can confidently produce wrong equations — a swapped variable or a missing term. Engineers never ship unverified logic: they check every expression exhaustively against the specification. Here the app evaluates the AI's expressions on all 8 input rows and points to any mismatching row. You then build the verified circuit and record the observed outputs by hand, exactly as on the trainer kit.",
  task: "Ask an AI tool for SUM, COUT, DIFF and BOUT in terms of A, B and C, paste its answers to verify them, build the circuit with basic gates, then fill in the observation table by hand.",
  inputs: ["A", "B", "C"],
  outputs: ["SUM", "COUT", "DIFF", "BOUT"],
  scaffold: [...col("switch", ["A", "B", "C"], 40, 100, 110), ...col("led", ["SUM", "COUT", "DIFF", "BOUT"], 960, 60, 90)],
  steps: [
    {
      title: "Ask the AI tool",
      body: "Copy the prompt below into any AI assistant (ChatGPT, Gemini, Copilot…). Keep its answer for your journal — you will verify it next, not trust it.",
      aiPrompt:
        "Give minimal Boolean expressions for a full adder and a full subtractor with inputs A, B and C (C = carry-in for the adder and borrow-in for the subtractor, computing A − B − C). Outputs: SUM, COUT, DIFF, BOUT. Write each as one line like SUM = …, using only the variables A, B and C, + for OR, juxtaposition for AND, ' for NOT and ^ for XOR.",
    },
    {
      title: "Verify the AI's expressions",
      body: "Paste each expression the AI gave you. The checker evaluates all 8 rows against the specification and lists any row where the AI is wrong. Use 'Build on canvas' to wire a verified expression with gates automatically.",
      exprCheck: {
        inputs: ["A", "B", "C"],
        targets: [
          { name: "SUM", rows: column(FA_FS_ROWS, 0) },
          { name: "COUT", rows: column(FA_FS_ROWS, 1) },
          { name: "DIFF", rows: column(FA_FS_ROWS, 2) },
          { name: "BOUT", rows: column(FA_FS_ROWS, 3) },
        ],
      },
      hint: "A common AI slip is BOUT = AB' + … (subtracting the wrong way). The checker shows the failing rows.",
    },
    {
      title: "Build with basic gates and verify",
      body: "Make sure all four LEDs are driven only by basic gates (AND, OR, NOT, XOR), then run the checkpoint.",
      checkTitle: "Full adder & subtractor (basic gates)",
      check: {
        kind: "truth",
        inputs: ["A", "B", "C"],
        outputs: ["SUM", "COUT", "DIFF", "BOUT"],
        rows: FA_FS_ROWS,
        cone: viaGates(["SUM", "COUT", "DIFF", "BOUT"], "basic gates", BASIC),
      },
    },
    {
      title: "Manual truth-table verification (trainer kit)",
      body: "Toggle the switches row by row (or set them on the Digital Trainer Kit) and record the LED you actually observe in each cell. Then check your observations. 'Compare with my circuit' highlights cells where your record differs from the simulated circuit.",
      worksheet: { inputs: ["A", "B", "C"], outputs: ["SUM", "COUT", "DIFF", "BOUT"], rows: FA_FS_ROWS },
    },
  ],
  mistakes: [
    "Copying the AI's answer without checking it — the checker exists because AI tools do make these mistakes.",
    "Filling the observation table from theory instead of from what the LEDs actually show.",
  ],
  quiz: [
    {
      q: "The best way to trust an AI-generated logic expression is to:",
      options: ["Ask the AI if it is sure", "Check it exhaustively against the truth table", "Use the shortest expression", "Implement it in NAND gates"],
      answer: 1,
      why: "For n inputs there are only 2^n rows, so exhaustive verification is cheap and conclusive.",
    },
    { q: "SUM and DIFF of a full adder and full subtractor are:", options: ["Complements", "Identical (A ⊕ B ⊕ C)", "Unrelated", "Equal only when C = 0"], answer: 1, why: "Both are the 3-input parity A ⊕ B ⊕ C; only the carry and borrow differ." },
  ],
  cpuLink:
    "Chip companies verify every block of a processor by exhaustive simulation and formal equivalence checking before tape-out. Here the same idea is applied to AI-drafted logic: compare against the specification row by row.",
};

/* ================================================================== *
 * CO2 — Code converters and MSI combinational ICs
 * ================================================================== */

const converterScaffold = (ins: string[], outs: string[]): ScaffoldPart[] => [...col("switch", ins, 40, 40, 90), ...col("led", outs, 900, 40, 90)];

const a2: Lab = {
  id: "de-a2-bcd-to-excess3",
  track: "de2026",
  module: 102,
  moduleName: M2,
  index: 2,
  title: "4-bit BCD to Excess-3 Code Converter",
  difficulty: "Core",
  minutes: 45,
  outcomes: ["CO2"],
  ics: ["IC 7486 (XOR)", "IC 7408 (AND)", "IC 7432 (OR)", "IC 7404 (NOT)"],
  tools: ["kmap", "expr", "truth"],
  objective: "Design a combinational circuit that converts a BCD digit (0–9) to its Excess-3 code, using K-maps with don't-care conditions.",
  prerequisites: ["K-maps", "Assignment 1"],
  theory:
    "Excess-3 (XS-3) code = BCD + 3. It is self-complementing: the 9's complement of a digit is obtained by inverting its XS-3 bits. Inputs 1010–1111 are not valid BCD, so they are don't-cares (X) in every K-map. Minimising with don't-cares gives: E3 = B3 + B2(B1 + B0), E2 = B2 ⊕ (B1 + B0), E1 = B1 ⊙ B0 (XNOR), E0 = B0'.",
  task: "Inputs B3 B2 B1 B0 (B3 = MSB). Outputs E3 E2 E1 E0 must equal the input + 3 for every valid BCD digit.",
  inputs: ["B3", "B2", "B1", "B0"],
  outputs: ["E3", "E2", "E1", "E0"],
  scaffold: converterScaffold(["B3", "B2", "B1", "B0"], ["E3", "E2", "E1", "E0"]),
  steps: [
    {
      title: "Truth table and K-maps",
      body: "Write the 10 valid rows (0000 → 0011 … 1001 → 1100) and mark 1010–1111 as X. Open Tools → K-Map with 4 variables; click a cell three times to enter X (don't-care). The preset 'BCD→XS-3 E3' is ready-made.",
      hint: "E0 is simply the complement of B0, since adding 3 (an odd number) flips the LSB.",
    },
    {
      title: "Build and verify",
      body: "Implement the four equations with gates, or use a 4-bit adder adding 0011. Invalid inputs 10–15 are not graded.",
      checkTitle: "BCD → Excess-3 (digits 0–9)",
      check: {
        kind: "truth",
        inputs: ["B3", "B2", "B1", "B0"],
        outputs: ["E3", "E2", "E1", "E0"],
        rows: rowsOf(4, (v) => (v <= 9 ? bits4(v + 3) : ["-", "-", "-", "-"])),
      },
      hint: "Check 0101 (5): it must give 1000 (8) — the carry into E3 is the tricky case.",
    },
  ],
  mistakes: ["Forgetting don't-cares, which leads to much larger expressions.", "Mis-ordering the K-map columns (Gray order is 00, 01, 11, 10)."],
  quiz: [
    { q: "Excess-3 code of decimal 6 is:", options: ["0110", "1001", "1000", "1100"], answer: 1, why: "6 + 3 = 9 = 1001." },
    { q: "Why is Excess-3 called self-complementing?", options: ["It needs no carry", "Inverting the bits gives the 9's complement", "It has a parity bit", "Two codes per digit"], answer: 1, why: "XS-3 of d inverted equals XS-3 of (9 − d), which simplified decimal subtraction in early machines." },
  ],
  cpuLink:
    "Decimal arithmetic in processors (x86 DAA/AAA, BCD calculators) applies the same +3 / +6 correction in hardware. Excess-3's self-complementing property made 9's-complement subtraction a simple inversion.",
};

const a3: Lab = {
  id: "de-a3-excess3-to-bcd",
  track: "de2026",
  module: 102,
  moduleName: M2,
  index: 3,
  title: "4-bit Excess-3 to BCD Code Converter",
  difficulty: "Core",
  minutes: 45,
  outcomes: ["CO2"],
  ics: ["IC 7486 (XOR)", "IC 7408 (AND)", "IC 7432 (OR)", "IC 7404 (NOT)"],
  tools: ["kmap", "expr", "truth"],
  objective: "Design the reverse converter: Excess-3 input (valid codes 0011–1100) to BCD output.",
  prerequisites: ["Assignment 2"],
  theory:
    "BCD = XS-3 − 3, which in 4 bits equals XS-3 + 1101 with the carry discarded. Codes 0000–0010 and 1101–1111 never occur and are don't-cares. Minimised: D0 = X0', D1 = X1 ⊕ X0, D2 = X2'X1' + X2X1X0 + X3X1X0', D3 = X3X2 + X3X1X0.",
  task: "Inputs X3 X2 X1 X0 (Excess-3, X3 = MSB). Outputs D3 D2 D1 D0 = input − 3 for every valid code.",
  inputs: ["X3", "X2", "X1", "X0"],
  outputs: ["D3", "D2", "D1", "D0"],
  scaffold: converterScaffold(["X3", "X2", "X1", "X0"], ["D3", "D2", "D1", "D0"]),
  steps: [
    {
      title: "Truth table and K-maps",
      body: "List the 10 valid inputs 0011 … 1100 with outputs 0000 … 1001. Mark 0000, 0001, 0010 and 1101–1111 as don't-cares. The K-map preset 'XS-3→BCD D2' shows the trickiest bit.",
    },
    {
      title: "Build and verify",
      body: "Implement D3…D0 with gates, or use a 4-bit adder adding 1101 and ignore the carry-out.",
      checkTitle: "Excess-3 → BCD (codes 3–12)",
      check: {
        kind: "truth",
        inputs: ["X3", "X2", "X1", "X0"],
        outputs: ["D3", "D2", "D1", "D0"],
        rows: rowsOf(4, (v) => (v >= 3 && v <= 12 ? bits4(v - 3) : ["-", "-", "-", "-"])),
      },
      hint: "1100 (12) must give 1001 (9); 1000 (8) must give 0101 (5).",
    },
  ],
  mistakes: ["Treating 0000–0010 as valid inputs.", "Subtracting 3 with a 3-bit adder (the carry chain needs all 4 bits)."],
  quiz: [
    { q: "BCD for Excess-3 code 1010 is:", options: ["1010", "0111", "1101", "0110"], answer: 1, why: "1010 = 10; 10 − 3 = 7 = 0111." },
    { q: "Subtracting 3 in 4-bit binary is the same as adding:", options: ["0011", "1100", "1101", "1111"], answer: 2, why: "The two's complement of 0011 is 1101; the carry-out is discarded." },
  ],
  cpuLink: "This is the output stage of a decimal ALU: the result is corrected back from XS-3 with the same binary adder the CPU uses for everything else.",
};

const a4: Lab = {
  id: "de-a4-binary-to-gray",
  track: "de2026",
  module: 102,
  moduleName: M2,
  index: 4,
  title: "4-bit Binary to Gray Code Converter",
  difficulty: "Intro",
  minutes: 30,
  outcomes: ["CO2"],
  ics: ["IC 7486 (XOR)"],
  tools: ["truth", "expr"],
  objective: "Convert a 4-bit binary number to Gray code using XOR gates.",
  prerequisites: ["XOR gate"],
  theory: "In Gray code consecutive values differ in exactly one bit. Conversion: the MSB is copied (G3 = B3) and every other bit is the XOR of adjacent binary bits: G2 = B3 ⊕ B2, G1 = B2 ⊕ B1, G0 = B1 ⊕ B0. One IC 7486 (quad XOR) is enough.",
  task: "Inputs B3 B2 B1 B0, outputs G3 G2 G1 G0 for all 16 codes.",
  inputs: ["B3", "B2", "B1", "B0"],
  outputs: ["G3", "G2", "G1", "G0"],
  scaffold: converterScaffold(["B3", "B2", "B1", "B0"], ["G3", "G2", "G1", "G0"]),
  steps: [
    { title: "Wire the converter", body: "Connect B3 straight to G3, and use three XOR gates for G2, G1 and G0." },
    {
      title: "Verify all 16 codes",
      body: "The checkpoint applies all 16 inputs.",
      checkTitle: "Binary → Gray",
      check: { kind: "truth", inputs: ["B3", "B2", "B1", "B0"], outputs: ["G3", "G2", "G1", "G0"], rows: rowsOf(4, (v) => bits4(v ^ (v >> 1))) },
      hint: "7 (0111) → 0100 and 8 (1000) → 1100: only G3 changes between them.",
    },
  ],
  mistakes: ["XOR-ing non-adjacent bits.", "Forgetting that G3 is simply B3."],
  quiz: [
    { q: "Gray code of binary 1011 is:", options: ["1110", "1101", "1001", "0110"], answer: 0, why: "G3=1, G2=1⊕0=1, G1=0⊕1=1, G0=1⊕1=0 → 1110." },
    { q: "Gray code is preferred for shaft encoders because:", options: ["It is shorter", "Only one bit changes between adjacent positions", "It needs no XOR", "It includes parity"], answer: 1, why: "A single changing bit avoids spurious intermediate readings during a transition." },
  ],
  cpuLink: "Gray-coded pointers let asynchronous FIFOs pass read/write addresses safely between clock domains, and microcontrollers read Gray-coded rotary encoders without glitches.",
};

const a5: Lab = {
  id: "de-a5-gray-to-binary",
  track: "de2026",
  module: 102,
  moduleName: M2,
  index: 5,
  title: "4-bit Gray to Binary Code Converter",
  difficulty: "Intro",
  minutes: 30,
  outcomes: ["CO2"],
  ics: ["IC 7486 (XOR)"],
  tools: ["truth", "expr"],
  objective: "Convert a 4-bit Gray code back to binary with a cascade of XOR gates.",
  prerequisites: ["Assignment 4"],
  theory: "Each binary bit is the XOR of the previous binary bit with the current Gray bit: B3 = G3, B2 = B3 ⊕ G2, B1 = B2 ⊕ G1, B0 = B1 ⊕ G0. Unlike the forward converter, the XORs form a cascade: every output depends on all higher Gray bits.",
  task: "Inputs G3 G2 G1 G0 (Gray), outputs B3 B2 B1 B0 (binary) for all 16 codes.",
  inputs: ["G3", "G2", "G1", "G0"],
  outputs: ["B3", "B2", "B1", "B0"],
  scaffold: converterScaffold(["G3", "G2", "G1", "G0"], ["B3", "B2", "B1", "B0"]),
  steps: [
    { title: "Wire the cascade", body: "B3 = G3. Feed B3 and G2 into an XOR to get B2, then B2 and G1 for B1, then B1 and G0 for B0." },
    {
      title: "Verify all 16 codes",
      body: "The checkpoint applies every Gray code.",
      checkTitle: "Gray → Binary",
      check: {
        kind: "truth",
        inputs: ["G3", "G2", "G1", "G0"],
        outputs: ["B3", "B2", "B1", "B0"],
        rows: rowsOf(4, (g) => bits4(g ^ (g >> 1) ^ (g >> 2) ^ (g >> 3))),
      },
      hint: "1100 (Gray) → 1000; 0101 (Gray) → 0110.",
    },
  ],
  mistakes: ["XOR-ing Gray bits with each other (that is the binary → Gray direction).", "Not cascading: B1 must use B2, not G2."],
  quiz: [
    { q: "Binary value of Gray code 1101 is:", options: ["1001", "1011", "1110", "0110"], answer: 0, why: "B3=1, B2=1⊕1=0, B1=0⊕0=0, B0=0⊕1=1 → 1001." },
    { q: "In the Gray → binary converter the XORs are:", options: ["Independent", "Cascaded", "Replaced by ANDs", "Clocked"], answer: 1, why: "Each binary bit depends on the previous binary output." },
  ],
  cpuLink: "Before doing arithmetic on a Gray-coded encoder position or FIFO pointer, the processor converts it to binary with exactly this XOR cascade.",
};

const muxRule = (outputs: string[], allowed: string[]): ConeRule => ({ outputs, title: "built with multiplexer IC(s)", allowed, require: ["ic74153", "ic74151", "mux"] });

const a7: Lab = {
  id: "de-a7-mux-74153-74151",
  track: "de2026",
  module: 102,
  moduleName: M2,
  index: 7,
  title: "Full Adder & Logic Function using Multiplexers (IC 74153, 74151)",
  difficulty: "Core",
  minutes: 60,
  outcomes: ["CO2"],
  ics: ["IC 74153 (dual 4:1 MUX)", "IC 74151 (8:1 MUX) × 2", "IC 7404 (NOT)", "IC 7432 (OR)"],
  tools: ["truth", "kmap"],
  objective: "Implement a full adder with one IC 74153, and a 4-variable logic function by cascading two IC 74151s.",
  prerequisites: ["Multiplexer as a function generator"],
  theory:
    "A 2^n:1 multiplexer implements any function of n select variables: tie each data input to 0, 1, or a function of the remaining variable. With A and B on the select lines of the 74153 (B pin = MSB), the full adder's SUM data inputs are C, C', C', C and COUT's are 0, C, C, 1. Cascade method: two 8:1 multiplexers form a 16:1. Drive the strobe G̅ of the first chip with A and of the second with A'. A disabled 74151 outputs Y = 0, so OR-ing the two Y outputs gives F(A,B,C,D).",
  task: "Part 1: SUM and COUT of A + B + CIN using IC 74153. Part 2: F(A,B,C,D) = Σm(1, 3, 4, 11, 12, 13, 14, 15) using two IC 74151s (cascade).",
  inputs: ["A", "B", "CIN", "C", "D"],
  outputs: ["SUM", "COUT", "F"],
  scaffold: [...col("switch", ["A", "B", "CIN"], 40, 40, 80), ...col("switch", ["C", "D"], 40, 320, 80), sp("led", "SUM", 980, 80), sp("led", "COUT", 980, 180), sp("led", "F", 980, 420)],
  steps: [
    {
      title: "Part 1 · Full adder with IC 74153",
      body: "Place an IC 74153 from Parts → TTL IC Library. Connect A → B (select MSB) and B → A (select LSB). Section 1 = SUM: 1C0 = CIN, 1C1 = CIN', 1C2 = CIN', 1C3 = CIN. Section 2 = COUT: 2C0 = 0, 2C1 = CIN, 2C2 = CIN, 2C3 = 1. Tie both strobes 1G̅ and 2G̅ to Constant 0 (active low).",
      checkTitle: "Full adder using 74153",
      check: {
        kind: "truth",
        inputs: ["A", "B", "CIN"],
        outputs: ["SUM", "COUT"],
        rows: rowsOf(3, (_v, [a, b, c]) => fullAdder(a, b, c)),
        cone: muxRule(["SUM", "COUT"], ["ic74153", "ic74151", "mux", "not"]),
      },
      hint: "If both outputs stay 0, the strobes are still floating or HIGH.",
    },
    {
      title: "Part 2 · Logic function by cascading two 74151s",
      body: "Variables: A = MSB … D = LSB. Chip 1 handles minterms 0–7: B, C, D drive its C, B, A select pins and G̅ = A. Chip 2 handles 8–15: same selects, G̅ = A'. Data inputs: chip 1 D1 = D3 = D4 = 1; chip 2 D3 = D4 = D5 = D6 = D7 = 1; all others 0. F = Y(chip 1) OR Y(chip 2).",
      checkTitle: "F = Σm(1,3,4,11,12,13,14,15) with cascaded 74151s",
      check: {
        kind: "truth",
        inputs: ["A", "B", "C", "D"],
        outputs: ["F"],
        rows: rowsOf(4, (v) => [[1, 3, 4, 11, 12, 13, 14, 15].includes(v) ? 1 : 0]),
        cone: muxRule(["F"], ["ic74151", "ic74153", "mux", "not", "or"]),
      },
      hint: "Chip 2's data input k is F(8 + k): minterm 11 → D3, 12 → D4, and so on.",
    },
  ],
  mistakes: [
    "Leaving the active-low strobe unconnected or HIGH (the chip stays disabled).",
    "Reversing select pin order: on both ICs the pin labelled A is the LSB.",
    "Driving both cascaded chips' strobes with A — both are then enabled together.",
  ],
  quiz: [
    { q: "An 8:1 MUX can implement any Boolean function of how many variables (with one inverter)?", options: ["3", "4", "5", "8"], answer: 1, why: "Three variables go on the select lines; the fourth (or its complement, 0 or 1) feeds each data input." },
    { q: "When the 74151 strobe G̅ = 1, the output Y is:", options: ["D0", "1", "0", "high impedance"], answer: 2, why: "A disabled 74151 forces Y = 0 (W = 1), which is what makes OR-cascading work." },
  ],
  cpuLink:
    "Multiplexers are the switching fabric of a datapath: ALU result select, register-file read ports and the PC-source select (PC+4 or branch target) are all MUX trees.",
};

const decRule = (outputs: string[]): ConeRule => ({ outputs, title: "built with decoder IC(s) 74138", allowed: ["ic74138", "demux", "nand", "and", "or", "nor", "not"], require: ["ic74138", "demux"] });

const a8: Lab = {
  id: "de-a8-demux-74138",
  track: "de2026",
  module: 102,
  moduleName: M2,
  index: 8,
  title: "Full Adder & Logic Function using De-Multiplexer (IC 74138)",
  difficulty: "Core",
  minutes: 60,
  outcomes: ["CO2"],
  ics: ["IC 74138 (3:8 decoder/demux) × 2", "IC 7420 (dual 4-input NAND)", "IC 7430 (8-input NAND)", "IC 7404 (NOT)"],
  tools: ["truth"],
  objective: "Implement a full adder with one IC 74138, and a 4-variable function with two 74138s cascaded into a 4:16 decoder.",
  prerequisites: ["Decoders / demultiplexers", "Minterms"],
  theory:
    "A 3:8 decoder generates all 8 minterms of its select inputs. The 74138's outputs are active LOW, so a NAND gate over the chosen outputs gives the OR of those minterms: SUM = NAND(Y̅1, Y̅2, Y̅4, Y̅7) and COUT = NAND(Y̅3, Y̅5, Y̅6, Y̅7). Cascade method: put the 4th variable A on G̅2A of one chip (active for A = 0) and on G1 of the other (active for A = 1). The pair then decodes all 16 minterms.",
  task: "Part 1: SUM and COUT of A + B + CIN using an IC 74138. Part 2: F(A,B,C,D) = Σm(2, 5, 7, 9, 12, 14) using two 74138s.",
  inputs: ["A", "B", "CIN", "C", "D"],
  outputs: ["SUM", "COUT", "F"],
  scaffold: [...col("switch", ["A", "B", "CIN"], 40, 40, 80), ...col("switch", ["C", "D"], 40, 320, 80), sp("led", "SUM", 980, 80), sp("led", "COUT", 980, 180), sp("led", "F", 980, 420)],
  steps: [
    {
      title: "Part 1 · Full adder with IC 74138",
      body: "Connect A → C (MSB), B → B and CIN → A (LSB). Enable the chip: G1 = Constant 1, G̅2A = G̅2B = Constant 0. SUM = NAND of Y̅1, Y̅2, Y̅4, Y̅7. COUT = NAND of Y̅3, Y̅5, Y̅6, Y̅7.",
      checkTitle: "Full adder using 74138",
      check: { kind: "truth", inputs: ["A", "B", "CIN"], outputs: ["SUM", "COUT"], rows: rowsOf(3, (_v, [a, b, c]) => fullAdder(a, b, c)), cone: decRule(["SUM", "COUT"]) },
      hint: "With the outputs active low, use NAND, not OR, to combine the minterms.",
    },
    {
      title: "Part 2 · 4:16 cascade for F = Σm(2, 5, 7, 9, 12, 14)",
      body: "Both chips get B → C, C → B, D → A. Chip 1 (minterms 0–7): G1 = 1, G̅2A = A, G̅2B = 0. Chip 2 (8–15): G1 = A, G̅2A = G̅2B = 0. F = NAND(chip 1 Y̅2, Y̅5, Y̅7 and chip 2 Y̅1 (9), Y̅4 (12), Y̅6 (14)).",
      checkTitle: "F with cascaded 74138s",
      check: { kind: "truth", inputs: ["A", "B", "C", "D"], outputs: ["F"], rows: rowsOf(4, (v) => [[2, 5, 7, 9, 12, 14].includes(v) ? 1 : 0]), cone: decRule(["F"]) },
      hint: "Chip 2's output Y̅k represents minterm 8 + k.",
    },
  ],
  mistakes: ["Using an OR gate on the active-low outputs.", "Enabling both cascaded chips at the same time.", "Treating pin A as the MSB — on the 74138, C is the MSB."],
  quiz: [
    { q: "The selected output of an enabled 74138 is:", options: ["HIGH", "LOW", "High-Z", "Toggling"], answer: 1, why: "74138 outputs are active low: the selected line goes LOW and all others stay HIGH." },
    { q: "How many 74138s make a 4-to-16 decoder?", options: ["1", "2", "4", "8"], answer: 1, why: "Two chips; the 4th variable selects which one is enabled through G1 and G̅2A." },
  ],
  cpuLink: "Address decoding in a microprocessor system uses 74138s to turn the high address bits into chip-select lines for ROM, RAM and I/O ports; instruction decoders do the same for opcodes.",
};

const ALL_HIGH = Object.fromEntries(Array.from({ length: 8 }, (_, k) => [`I${k}`, 1])) as Record<string, Expected>;
const encSet = (low: number[], ei = 0): Record<string, Expected> => ({ ...ALL_HIGH, ...Object.fromEntries(low.map((k) => [`I${k}`, 0])), EI: ei });
const encExp = (a2: number, a1: number, a0: number, gs: number, eo: number) => ({ A2: a2, A1: a1, A0: a0, GS: gs, EO: eo });
const decExp = (sel: number | null) => Object.fromEntries(Array.from({ length: 8 }, (_, k) => [`Y${k}`, sel === k ? 0 : 1]));

const a9: Lab = {
  id: "de-a9-encoder-decoder",
  track: "de2026",
  module: 102,
  moduleName: M2,
  index: 9,
  title: "Encoder (IC 74148) and Decoder (IC 74138)",
  difficulty: "Core",
  minutes: 50,
  outcomes: ["CO2"],
  ics: ["IC 74148 (8:3 priority encoder)", "IC 74138 (3:8 decoder)"],
  tools: ["truth"],
  objective: "Verify the function tables of the 74148 priority encoder and the 74138 decoder, including priority and enable behaviour.",
  prerequisites: ["Assignment 8"],
  theory:
    "An encoder converts one active input line into a binary code; a decoder does the reverse. The 74148 is a priority encoder with active-low inputs and outputs: the highest-numbered LOW input wins and its number appears inverted on A̅2A̅1A̅0. G̅S = 0 means 'some input is active', and E̅O = 0 means 'enabled but nothing active' (used to cascade encoders). The 74138 decodes C B A to one LOW output when G1 = 1 and G̅2A = G̅2B = 0.",
  task: "Part 1: wire switches I0–I7 and EI to a 74148 and LEDs A2, A1, A0, GS, EO to its outputs. Part 2: wire S2 S1 S0 and EN to a 74138 (EN → G1, G̅2A = G̅2B = 0) and LEDs Y0–Y7 to its outputs.",
  inputs: ["I0", "I1", "I2", "I3", "I4", "I5", "I6", "I7", "EI", "S2", "S1", "S0", "EN"],
  outputs: ["A2", "A1", "A0", "GS", "EO", "Y0", "Y1", "Y2", "Y3", "Y4", "Y5", "Y6", "Y7"],
  scaffold: [
    ...col("switch", ["I0", "I1", "I2", "I3", "I4", "I5", "I6", "I7"], 40, 40, 70, { value: 1 }),
    sp("switch", "EI", 40, 610, { value: 0 }),
    ...col("led", ["A2", "A1", "A0", "GS", "EO"], 760, 80, 80),
    ...col("switch", ["S2", "S1", "S0"], 40, 740, 70),
    sp("switch", "EN", 40, 970, { value: 1 }),
    ...col("led", ["Y0", "Y1", "Y2", "Y3", "Y4", "Y5", "Y6", "Y7"], 760, 680, 60),
  ],
  steps: [
    {
      title: "Part 1 · Priority encoder 74148",
      body: "Inputs are active LOW, so all switches start at 1 (idle). Pull one or more of I0–I7 to 0 and watch A̅2A̅1A̅0, which shows the highest active input in inverted binary.",
      checkTitle: "74148 function table",
      check: {
        kind: "script",
        steps: [
          { reset: true, set: encSet([]), expect: encExp(1, 1, 1, 1, 0), note: "no input active → A=111, GS=1, EO=0" },
          { reset: true, set: encSet([7]), expect: encExp(0, 0, 0, 0, 1), note: "I7 active → A=000 (inverted 7)" },
          { reset: true, set: encSet([3]), expect: encExp(1, 0, 0, 0, 1), note: "I3 active → A=100 (inverted 3)" },
          { reset: true, set: encSet([2, 5]), expect: encExp(0, 1, 0, 0, 1), note: "I2 and I5 active → priority to 5 → A=010" },
          { reset: true, set: encSet([0]), expect: encExp(1, 1, 1, 0, 1), note: "I0 active → A=111 but GS=0" },
          { reset: true, set: encSet([6], 1), expect: encExp(1, 1, 1, 1, 1), note: "EI=1 disables the chip → all outputs HIGH" },
        ],
        cone: { outputs: ["A2", "A1", "A0", "GS", "EO"], title: "uses IC 74148", require: ["ic74148"], allowed: ["ic74148", "not"] },
      },
      hint: "Remember E̅I is active low: it must be 0 for the encoder to work.",
    },
    {
      title: "Part 2 · 3:8 decoder 74138",
      body: "S2 → C, S1 → B, S0 → A, EN → G1, G̅2A and G̅2B to Constant 0. Exactly one LED Y goes LOW for each code.",
      checkTitle: "74138 function table",
      check: {
        kind: "script",
        steps: [
          { reset: true, set: { EN: 1, S2: 0, S1: 0, S0: 0 }, expect: decExp(0), note: "S=000 → Y0 LOW" },
          { reset: true, set: { EN: 1, S2: 1, S1: 0, S0: 1 }, expect: decExp(5), note: "S=101 → Y5 LOW" },
          { reset: true, set: { EN: 1, S2: 1, S1: 1, S0: 1 }, expect: decExp(7), note: "S=111 → Y7 LOW" },
          { reset: true, set: { EN: 0, S2: 0, S1: 1, S0: 1 }, expect: decExp(null), note: "EN=0 (G1=0) → all outputs HIGH" },
        ],
        cone: decRule(["Y0", "Y1", "Y2", "Y3", "Y4", "Y5", "Y6", "Y7"]),
      },
    },
  ],
  mistakes: ["Expecting active-high outputs on either IC.", "Leaving E̅I or G̅2A/G̅2B floating.", "Forgetting that the 74148 gives priority to the highest-numbered input."],
  quiz: [
    { q: "74148 inputs I2 and I6 are both LOW (E̅I = 0). The output A̅2A̅1A̅0 is:", options: ["101", "001", "110", "010"], answer: 1, why: "Input 6 has priority; 6 = 110, inverted → 001." },
    { q: "E̅O of the 74148 is used to:", options: ["Clock the chip", "Cascade to a lower-priority encoder", "Reset outputs", "Select active-high mode"], answer: 1, why: "E̅O goes LOW only when the chip is enabled with no active input, which enables the next encoder." },
  ],
  cpuLink: "Priority encoders are the core of interrupt controllers (e.g. the 8259 PIC): the highest-priority pending IRQ is encoded into the vector the CPU jumps to. Decoders select memory and I/O devices from the address bus.",
};

/* ================================================================== *
 * CO3 — Counters with MS-JK flip-flops and the 7490
 * ================================================================== */

const SEQ_SCAFFOLD_SHARED: ScaffoldPart[] = [sp("switch", "CLK", 40, 100, { value: 0 }), sp("switch", "CLR", 40, 220, { value: 1 })];
const jkRule = (outputs: string[], mode: "sync" | "async", extra: string[] = []): ConeRule => ({
  outputs,
  title: `${mode === "sync" ? "synchronous" : "asynchronous (ripple)"} counter with MS-JK flip-flops`,
  require: JK,
  allowed: [...JK, "not", ...extra],
  clock: { input: "CLK", mode },
});

const a10: Lab = {
  id: "de-a10-async-counter-7476",
  track: "de2026",
  module: 103,
  moduleName: M3,
  index: 10,
  title: "Asynchronous Up & Down Counters using MS-JK (IC 7476)",
  difficulty: "Core",
  minutes: 60,
  outcomes: ["CO3"],
  ics: ["IC 7476 (dual MS-JK flip-flop) × 2"],
  tools: ["truth"],
  objective: "Build n-bit (n = 3) asynchronous (ripple) up and down counters with master-slave JK flip-flops.",
  prerequisites: ["JK flip-flop", "Toggle mode (J = K = 1)"],
  theory:
    "With J = K = 1 a JK flip-flop toggles on every active clock edge. The 7476 is master-slave: Q changes on the falling edge. In a ripple counter only the first flip-flop gets the external clock; each later stage is clocked by the previous one. For falling-edge flip-flops, clocking from Q gives an UP counter and clocking from Q̅ gives a DOWN counter. An n-bit counter has 2^n states. The delays add up stage by stage, which limits the maximum clock frequency.",
  task: "Shared inputs: CLK (manual clock) and CLR (wired to every C̅L̅R̅ — active low). Part 1: up counter on QU2 QU1 QU0. Part 2: down counter on QD2 QD1 QD0. Tie J, K and P̅R̅E̅ to Constant 1.",
  inputs: ["CLK", "CLR"],
  outputs: ["QU2", "QU1", "QU0", "QD2", "QD1", "QD0"],
  scaffold: [...SEQ_SCAFFOLD_SHARED, ...col("led", ["QU2", "QU1", "QU0"], 960, 40, 70), ...col("led", ["QD2", "QD1", "QD0"], 960, 320, 70)],
  steps: [
    {
      title: "Part 1 · 3-bit ripple UP counter",
      body: "Place three IC 7476 flip-flops. Each: J = K = 1, P̅R̅E̅ = 1, C̅L̅R̅ = CLR. FF0 CLK ← CLK, FF1 CLK ← Q0, FF2 CLK ← Q1. Outputs Q0 → QU0, Q1 → QU1, Q2 → QU2. Toggle CLK 1 → 0 to apply one pulse.",
      checkTitle: "3-bit asynchronous up counter (0 → 7 → 0)",
      check: { kind: "script", steps: counterScript(["QU2", "QU1", "QU0"], (k) => k % 8, 8, { clear: true }), cone: jkRule(["QU2", "QU1", "QU0"], "async") },
      hint: "The 7476 counts on the falling edge, so the count changes when CLK goes 1 → 0.",
    },
    {
      title: "Part 2 · 3-bit ripple DOWN counter",
      body: "Same wiring, but clock FF1 from Q̅0 and FF2 from Q̅1. From 000, the first pulse gives 111.",
      checkTitle: "3-bit asynchronous down counter (0 → 7 → 6 …)",
      check: { kind: "script", steps: counterScript(["QD2", "QD1", "QD0"], (k) => (8 - (k % 8)) % 8, 8, { clear: true }), cone: jkRule(["QD2", "QD1", "QD0"], "async") },
    },
    {
      title: "Explore: n bits",
      body: "Add a fourth flip-flop to make a mod-16 counter. With Run (automatic clock), probe Q0–Q3 in the logic analyser: each stage divides the frequency by 2.",
    },
  ],
  mistakes: [
    "Leaving J/K floating: real TTL floats HIGH, but the simulator treats floating inputs as X.",
    "Clocking every flip-flop from CLK — that is a synchronous counter (Assignment 12).",
    "Forgetting that C̅L̅R̅ is active LOW: CLR = 0 clears, CLR = 1 counts.",
  ],
  quiz: [
    { q: "Falling-edge flip-flops clocked from the previous stage's Q form:", options: ["An up counter", "A down counter", "A ring counter", "A shift register"], answer: 0, why: "A stage toggles when the previous Q goes 1 → 0, which is exactly when a binary up-count carries." },
    { q: "Main disadvantage of a ripple counter:", options: ["Needs more flip-flops", "Propagation delay accumulates through the stages", "Cannot count down", "Needs a decoder"], answer: 1, why: "Each stage waits for the one before it, so the total settling time grows with n." },
  ],
  cpuLink: "Ripple counters are used as clock dividers that derive slow peripheral clocks from the CPU clock. Their accumulated delay is why the program counter is a synchronous counter instead.",
};

const a11: Lab = {
  id: "de-a11-async-up-down-counter",
  track: "de2026",
  module: 103,
  moduleName: M3,
  index: 11,
  title: "3-bit Asynchronous Controlled Up/Down Counter (MS-JK)",
  difficulty: "Advanced",
  minutes: 60,
  outcomes: ["CO3"],
  ics: ["IC 7476 × 2", "IC 7408 (AND)", "IC 7432 (OR)", "IC 7404 (NOT)"],
  tools: ["truth"],
  objective: "Build one 3-bit ripple counter whose direction is selected by a mode input M.",
  prerequisites: ["Assignment 10"],
  theory:
    "Combine both clocking options with a 2:1 selector in front of every stage after the first: CLKn+1 = M·Qn + M'·Q̅n. With M = 1 each stage is clocked by Q (up); with M = 0 it is clocked by Q̅ (down). Changing M in the middle of a count can create a spurious clock edge and corrupt the count. In practice, change the mode only after clearing the counter.",
  task: "Inputs CLK, CLR (active-low clear) and M (1 = up, 0 = down). Outputs Q2 Q1 Q0.",
  inputs: ["CLK", "CLR", "M"],
  outputs: ["Q2", "Q1", "Q0"],
  scaffold: [...SEQ_SCAFFOLD_SHARED, sp("switch", "M", 40, 340, { value: 1 }), ...col("led", ["Q2", "Q1", "Q0"], 960, 120, 80)],
  steps: [
    {
      title: "Wire the steering logic",
      body: "FF0 is clocked by CLK. For FF1: CLK1 = (M AND Q0) OR (M' AND Q̅0). For FF2: the same using Q1 and Q̅1. All J = K = P̅R̅E̅ = 1 and C̅L̅R̅ = CLR.",
      hint: "An XNOR(Q, M) is an equivalent one-gate selector.",
    },
    {
      title: "Verify both directions",
      body: "The checkpoint counts up three pulses with M = 1, clears, then counts down three pulses with M = 0.",
      checkTitle: "Controlled up/down counter",
      check: {
        kind: "script",
        steps: [
          ...counterScript(["Q2", "Q1", "Q0"], (k) => k, 3, { clear: true, extra: { M: 1 } }),
          { set: { CLR: 0, M: 0 }, expect: { Q2: 0, Q1: 0, Q0: 0 }, note: "clear and switch to DOWN (M = 0)" },
          { set: { CLR: 1 }, expect: { Q2: 0, Q1: 0, Q0: 0 }, note: "release clear" },
          ...[7, 6, 5].flatMap((v, i): ScriptStep[] => [
            { set: { CLK: 1 }, note: `down pulse ${i + 1}: CLK = 1` },
            { set: { CLK: 0 }, expect: { Q2: (v >> 2) & 1, Q1: (v >> 1) & 1, Q0: v & 1 }, note: `after down pulse ${i + 1} → ${v}` },
          ]),
        ],
        cone: jkRule(["Q2", "Q1", "Q0"], "async", GLUE),
      },
      hint: "If the down count starts at 6 instead of 7, the steering for FF1 is reversed.",
    },
  ],
  mistakes: ["Swapping Q and Q̅ in the selector.", "Changing M while counting — a glitch can add or skip a count."],
  quiz: [
    { q: "With M = 0, stage n+1 of this falling-edge ripple counter is clocked by:", options: ["Qn", "Q̅n", "CLK", "M"], answer: 1, why: "M' = 1 selects the Q̅n term, which makes the counter count down." },
    { q: "Why can switching M mid-count corrupt the value?", options: ["It resets the flip-flops", "The selector output can change level and create an extra clock edge", "It changes J and K", "It disables CLR"], answer: 1, why: "Moving from Q to Q̅ can make the stage's clock fall, which the flip-flop sees as a real edge." },
  ],
  cpuLink: "Up/down counting is how a CPU's stack pointer works (push decrements, pop increments), and microcontroller timers can count either way.",
};

const a12: Lab = {
  id: "de-a12-sync-counter-7476",
  track: "de2026",
  module: 103,
  moduleName: M3,
  index: 12,
  title: "Synchronous Up & Down Counters using MS-JK (IC 7476)",
  difficulty: "Advanced",
  minutes: 60,
  outcomes: ["CO3"],
  ics: ["IC 7476 × 2", "IC 7408 (AND)"],
  tools: ["truth"],
  objective: "Design n-bit (n = 3) synchronous up and down counters in which every flip-flop shares the same clock.",
  prerequisites: ["Assignment 10", "Excitation table of the JK flip-flop"],
  theory:
    "In a synchronous counter all flip-flops are clocked together, and each stage toggles only when every lower stage is 1 (up) or every lower stage is 0 (down). Up: J0 = K0 = 1, J1 = K1 = Q0, J2 = K2 = Q0·Q1. Down: use Q̅ instead: J1 = K1 = Q̅0, J2 = K2 = Q̅0·Q̅1. Every output changes one flip-flop delay after the clock edge, regardless of n.",
  task: "Shared CLK and CLR (active-low clear). Part 1: up counter QU2 QU1 QU0. Part 2: down counter QD2 QD1 QD0. Every flip-flop's CLK pin must be wired to CLK.",
  inputs: ["CLK", "CLR"],
  outputs: ["QU2", "QU1", "QU0", "QD2", "QD1", "QD0"],
  scaffold: [...SEQ_SCAFFOLD_SHARED, ...col("led", ["QU2", "QU1", "QU0"], 960, 40, 70), ...col("led", ["QD2", "QD1", "QD0"], 960, 320, 70)],
  steps: [
    {
      title: "Part 1 · Synchronous UP counter",
      body: "Three IC 7476s, all CLK pins ← CLK. FF0: J = K = 1. FF1: J = K = Q0. FF2: J = K = Q0 AND Q1. P̅R̅E̅ = 1, C̅L̅R̅ = CLR.",
      checkTitle: "3-bit synchronous up counter",
      check: { kind: "script", steps: counterScript(["QU2", "QU1", "QU0"], (k) => k % 8, 8, { clear: true }), cone: jkRule(["QU2", "QU1", "QU0"], "sync", ["and"]) },
      hint: "If the design rule says some stages are not clocked by CLK, you have built a ripple counter.",
    },
    {
      title: "Part 2 · Synchronous DOWN counter",
      body: "Same structure with Q̅: FF1 J = K = Q̅0, FF2 J = K = Q̅0 AND Q̅1.",
      checkTitle: "3-bit synchronous down counter",
      check: { kind: "script", steps: counterScript(["QD2", "QD1", "QD0"], (k) => (8 - (k % 8)) % 8, 8, { clear: true }), cone: jkRule(["QD2", "QD1", "QD0"], "sync", ["and"]) },
    },
  ],
  mistakes: ["Clocking a stage from the previous Q (asynchronous).", "Using Q0 alone for FF2 instead of Q0·Q1.", "Forgetting that the 7476 changes on the falling edge."],
  quiz: [
    { q: "In a synchronous up counter, J2 = K2 =", options: ["Q1", "Q0 + Q1", "Q0·Q1", "Q̅0·Q̅1"], answer: 2, why: "Stage 2 toggles only when both lower bits are 1 (…011 → …100)." },
    { q: "The main advantage of a synchronous counter is:", options: ["Fewer gates", "All outputs change together, so delay does not grow with n", "No clock needed", "Lower power"], answer: 1, why: "All flip-flops see the same edge, so the settling time is one flip-flop delay (plus the AND gate)." },
  ],
  cpuLink: "The program counter and the timer/counter peripherals of microcontrollers are synchronous counters: every bit updates on the same edge, so the next address is valid after one flip-flop delay.",
};

const r7490 = (outputs: string[]): ConeRule => ({ outputs, title: "built with IC 7490", require: ["ic7490"], allowed: ["ic7490", "and", "nand", "or", "not"] });

const a14: Lab = {
  id: "de-a14-mod-n-7490",
  track: "de2026",
  module: 103,
  moduleName: M3,
  index: 14,
  title: "Modulo-N Counter using IC 7490",
  difficulty: "Core",
  minutes: 45,
  outcomes: ["CO3"],
  ics: ["IC 7490 (decade counter)", "IC 7408 (AND) — for N needing 3 feedback bits"],
  tools: ["truth"],
  objective: "Convert the 7490 decade counter into a modulo-N counter with reset feedback (N = 6).",
  prerequisites: ["IC 7490 pin functions"],
  theory:
    "The 7490 contains a ÷2 stage (QA, clock CKA) and a ÷5 stage (QB QC QD, clock CKB). With QA → CKB it counts 0–9 in BCD. To divide by N, detect state N and reset to 0 asynchronously: R0(1)·R0(2) = 1 forces 0000. For N = 6 (0110), connect QB → R0(1) and QC → R0(2). State 6 exists only for a few nanoseconds, so the counter shows 0, 1, 2, 3, 4, 5, 0 … Keep R9(1) and R9(2) at 0.",
  task: "Clock input CLK → CKA. Outputs QD QC QB QA must show a mod-6 count.",
  inputs: ["CLK"],
  outputs: ["QD", "QC", "QB", "QA"],
  scaffold: [sp("switch", "CLK", 40, 140, { value: 0 }), ...col("led", ["QD", "QC", "QB", "QA"], 800, 40, 80)],
  steps: [
    {
      title: "Wire the 7490 as mod-6",
      body: "Place an IC 7490. CLK → CKA, QA → CKB, QB → R0(1), QC → R0(2), R9(1) and R9(2) → Constant 0. Wire QD QC QB QA to the LEDs.",
      hint: "For N = 7 (0111) you would need three 1-bits; AND QB and QC first and feed QA·… into the reset pins.",
    },
    {
      title: "Verify the mod-6 sequence",
      body: "The checkpoint applies 7 clock pulses and expects 1, 2, 3, 4, 5, 0, 1.",
      checkTitle: "Modulo-6 counter",
      check: { kind: "script", steps: counterScript(["QD", "QC", "QB", "QA"], (k) => k % 6, 7), cone: r7490(["QD", "QC", "QB", "QA"]) },
      hint: "If the count reaches 6 and stays there, the reset pins are not both driven.",
    },
    { title: "Explore: other values of N", body: "Try N = 8 (QD → R0(1) and R0(2)) or N = 5 (QA and QC). Record the reset connections for each N in your journal." },
  ],
  mistakes: ["Leaving R9 inputs floating (on hardware they float HIGH and force 9).", "Using only one R0 input — both must be HIGH to reset.", "Forgetting the internal QA → CKB connection."],
  quiz: [
    { q: "For a mod-10 (BCD) counter with the 7490, the R0 pins are:", options: ["QB and QD", "Grounded", "QA and QC", "QB and QC"], answer: 1, why: "The 7490 is a decade counter already; the reset inputs are simply held LOW." },
    { q: "Which outputs feed R0(1), R0(2) for a mod-5 counter?", options: ["QB, QC", "QA, QC", "QA, QB", "QC, QD"], answer: 1, why: "5 = 0101: QA = 1 and QC = 1." },
  ],
  cpuLink: "Mod-N counters divide the system clock into baud-rate and timer ticks in microcontrollers, and sequence the T-states of a CPU's machine cycle.",
};

const a15: Lab = {
  id: "de-a15-bcd-counter",
  track: "de2026",
  module: 103,
  moduleName: M3,
  index: 15,
  title: "BCD Counter — design and simulate in the virtual lab",
  difficulty: "Core",
  minutes: 40,
  outcomes: ["CO3"],
  ics: ["IC 7490 (or 4 × JK flip-flops)", "7-segment display + BCD decoder (7447)"],
  tools: ["truth"],
  objective: "Design a BCD (decade) counter, simulate it and display the count on a 7-segment display.",
  prerequisites: ["Assignment 14"],
  theory:
    "A BCD counter counts 0000 → 1001 and then returns to 0000, producing one carry per ten pulses. It can be built with a 7490 (QA → CKB, reset pins grounded), with the Counter block set to modulus 10, or with JK flip-flops plus reset logic at 1010. Driving a 7-segment display through a BCD-to-7-segment decoder shows the decimal digit directly.",
  task: "Clock input CLK. Outputs Q3 Q2 Q1 Q0 (Q3 = MSB). Optionally also drive the 7-segment display DISP (pins D C B A).",
  inputs: ["CLK"],
  outputs: ["Q3", "Q2", "Q1", "Q0"],
  scaffold: [sp("switch", "CLK", 40, 140, { value: 0 }), ...col("led", ["Q3", "Q2", "Q1", "Q0"], 800, 40, 80), sp("seg7", "DISP", 980, 100)],
  steps: [
    { title: "Build the decade counter", body: "Use an IC 7490: CLK → CKA, QA → CKB, all four reset pins → Constant 0. QD QC QB QA → Q3 Q2 Q1 Q0, and also to D C B A of DISP." },
    {
      title: "Verify 0 → 9 → 0",
      body: "The checkpoint applies 11 pulses and expects 1 … 9, then 0, then 1.",
      checkTitle: "BCD counter",
      check: { kind: "script", steps: counterScript(["Q3", "Q2", "Q1", "Q0"], (k) => k % 10, 11) },
      hint: "Any correct implementation passes — 7490, Counter block or flip-flops.",
    },
    { title: "Simulate it running", body: "Replace the CLK switch with a Clock part and press Run: the display counts 0–9 continuously. Probe Q0–Q3 in the logic analyser to see the BCD waveforms." },
  ],
  mistakes: ["Letting the counter reach 1010–1111 (not BCD).", "Wiring the display bits in reverse order."],
  quiz: [
    { q: "After 23 clock pulses a BCD counter starting at 0 shows:", options: ["3", "7", "23", "0"], answer: 0, why: "It wraps every 10 pulses: 23 mod 10 = 3." },
    { q: "Which state is the last before a BCD counter wraps to 0000?", options: ["1111", "1010", "1001", "0111"], answer: 2, why: "1001 (9) is the largest BCD digit." },
  ],
  cpuLink: "BCD counters drive the digits of clocks, frequency counters and instrument displays; a CPU's DAA instruction applies the same 9 → 0 carry correction in BCD arithmetic.",
};

/* ================================================================== *
 * Micro project
 * ================================================================== */

const a16: Lab = {
  id: "de-a16-micro-project",
  track: "de2026",
  module: 104,
  moduleName: M4,
  index: 16,
  title: "Micro Project — apply all concepts of Logic Design",
  difficulty: "Advanced",
  minutes: 240,
  outcomes: ["CO1", "CO2", "CO3"],
  ics: ["Any of the ICs used in assignments 1–15"],
  tools: ["truth"],
  objective: "Design, build, simulate and demonstrate a small digital system that combines logic gates, MSI combinational ICs and flip-flops / counters.",
  prerequisites: ["Assignments 1–15"],
  theory:
    "A micro project brings the whole course together: a sequential part (flip-flops or counters) that holds state, combinational logic (decoders, multiplexers, gates) that computes the next state and the outputs, and visible inputs and outputs. Assessment covers understanding of the topic, design, implementation, demonstration, team work and technical depth. Suggested topics: traffic-light controller, digital dice, parking-lot counter with 7-segment display, 4-bit ALU with flag LEDs, quiz buzzer with priority encoder, digital lock, stopwatch with 7490s.",
  task: "Pick a topic, design it on paper (block diagram, truth tables or state diagram), build it here and make sure the design-rule check is clean. The reference template is a traffic-light controller.",
  inputs: [],
  outputs: [],
  scaffold: [],
  steps: [
    {
      title: "Choose the topic and write the specification",
      body: "Write inputs, outputs and the required behaviour (truth table, state table or timing diagram). Assign team roles: design, wiring, testing, report.",
      hint: "Traffic light: a 2-bit counter steps through states and a 74138 decodes them into GREEN, YELLOW and RED.",
    },
    {
      title: "Build it and run the project check",
      body: "Your circuit must use logic gates, at least one flip-flop or counter, at least one MSI block (MUX/DEMUX/decoder/encoder/adder), switch or clock inputs and LED/display outputs: at least 10 parts in total, with no DRC errors.",
      checkTitle: "Micro-project requirements",
      check: {
        kind: "coverage",
        minParts: 10,
        noErrors: true,
        groups: [
          { label: "logic gates", types: ["and", "or", "not", "nand", "nor", "xor", "xnor"] },
          { label: "flip-flops or counters", types: ["ic7476", "ic7490", "jkff", "dff", "tff", "srlatch", "dlatch", "counter", "register", "shiftreg"] },
          { label: "an MSI combinational block", types: ["ic74151", "ic74153", "ic74138", "ic74148", "mux", "demux", "adder", "fulladder", "halfadder", "comparator", "alu"] },
          { label: "inputs (switch or clock)", types: ["switch", "clock"] },
          { label: "outputs (LED, probe or 7-segment display)", types: ["led", "probe", "seg7"] },
        ],
      },
    },
    {
      title: "Demonstrate and document",
      body: "Run the circuit, capture waveforms with the logic analyser, export the schematic (File → Export SVG) and the lab journal, and prepare to explain every block during the demonstration.",
    },
  ],
  explorer: "traffic-light",
  mistakes: ["Starting to wire before writing the state table.", "No reset input — the demo then starts from a random state on hardware.", "Ignoring DRC warnings about floating inputs."],
  quiz: [
    { q: "In a traffic-light controller built from a counter and a decoder, the counter provides:", options: ["The output colours", "The current state (sequence step)", "The power supply", "Debouncing"], answer: 1, why: "The counter is the state register; the decoder and gates turn each state into lamp outputs." },
    { q: "Which assessment criterion checks whether you can explain your circuit?", options: ["Punctuality", "Understanding of the project topic", "Number of ICs", "Wire colour"], answer: 1, why: "The syllabus assesses understanding, design, implementation, demonstration and team work." },
  ],
  cpuLink: "A counter (state) plus a decoder and gates (decode / output logic) is a small hardwired control unit — the same structure as a CPU's control sequencer stepping through the fetch–decode–execute states.",
};

export const DE_LABS: Lab[] = [a1, a2, a3, a4, a5, a6, a7, a8, a9, a10, a11, a12, a13, a14, a15, a16];
