/**
 * labs.ts — the curricula.
 *
 * Two tracks share one lab engine:
 *   • "de2026" — FY B.Tech (IT) Digital Electronics Laboratory, Regulations 2026
 *                (16 syllabus assignments, see labsDE.ts)
 *   • "coa"    — Logic Design & Computer Organisation virtual lab (18 labs)
 *
 * Every lab ships with
 *   • objective / theory / prerequisites      (what & why)
 *   • a scaffold                              (inputs + outputs already placed and labelled)
 *   • step-by-step instructions with hints    (how)
 *   • automatic checkpoints                   (golden vectors + design rules, see grading.ts)
 *   • common mistakes + a short quiz          (reflection)
 */
import { COMPONENTS, defaultParams, type Params } from "./components";
import type { Circuit, CompInstance } from "./circuit";
import type { LabCheck } from "./grading";
import { DE_LABS, DE_MODULES } from "./labsDE";

export type TrackId = "de2026" | "coa";

export interface ScaffoldPart {
  type: string;
  x: number;
  y: number;
  params?: Params;
  label?: string;
}

/** A pasted / AI-generated expression is verified against these golden columns. */
export interface ExprCheckSpec {
  inputs: string[];
  targets: { name: string; rows: (0 | 1)[] }[];
}

/** A hand-filled observation table, as recorded on a hardware trainer kit. */
export interface WorksheetSpec {
  inputs: string[];
  outputs: string[];
  /** Expected outputs for each input combination, inputs[0] = MSB. */
  rows: (0 | 1)[][];
}

export interface LabStep {
  title: string;
  body: string;
  hint?: string;
  check?: LabCheck;
  checkTitle?: string;
  /** Prompt the student can copy into an AI assistant. */
  aiPrompt?: string;
  exprCheck?: ExprCheckSpec;
  worksheet?: WorksheetSpec;
}

/** Steps that must be completed (checkpoint, expression check or worksheet). */
export const isGatedStep = (s: LabStep) => Boolean(s.check || s.exprCheck || s.worksheet);

export interface QuizQ {
  q: string;
  options: string[];
  answer: number;
  why: string;
}

export interface Lab {
  id: string;
  module: number;
  moduleName: string;
  index: number;
  title: string;
  difficulty: "Intro" | "Core" | "Advanced";
  minutes: number;
  objective: string;
  prerequisites: string[];
  theory: string;
  task: string;
  inputs: string[];
  outputs: string[];
  scaffold: ScaffoldPart[];
  steps: LabStep[];
  solution?: string;
  explorer?: string;
  quiz: QuizQ[];
  mistakes: string[];
  /** When present, only these part types (plus I/O) may be used. */
  allowedTypes?: string[];
  track: TrackId;
  /** How the experiment connects to microprocessors / CPUs (faculty note). */
  cpuLink?: string;
  /** Apparatus: ICs / components used on the hardware trainer kit. */
  ics?: string[];
  /** Course outcomes this lab demonstrates, e.g. ["CO1"]. */
  outcomes?: string[];
  /** Shortcut buttons shown in the guide. */
  tools?: ("kmap" | "expr" | "truth" | "datapath" | "pipeline")[];
}

/** Lab definitions in the COA track omit `track`; it is added when exported. */
export type LabDef = Omit<Lab, "track">;

export interface Module {
  id: number;
  name: string;
  blurb: string;
  track: TrackId;
}

export interface TrackInfo {
  id: TrackId;
  name: string;
  short: string;
  blurb: string;
}

export const TRACKS: TrackInfo[] = [
  {
    id: "de2026",
    name: "Digital Electronics Laboratory",
    short: "DE Lab · FY B.Tech IT 2026",
    blurb: "16 syllabus assignments (Regulations 2026): gates, code converters, MUX/DEMUX/encoder ICs, MS-JK and 7490 counters and the micro project.",
  },
  {
    id: "coa",
    name: "Logic Design & COA Virtual Lab",
    short: "COA Lab",
    blurb: "18 guided experiments from truth tables to ALUs, caches and a pipelined CPU.",
  },
];

/** Course card for the FY B.Tech IT Digital Electronics Laboratory (syllabus booklet). */
export const DE_COURSE = {
  program: "B. Tech. (Information Technology)",
  course: "Digital Electronics Laboratory",
  booklet: "FY B. Tech. Information Technology Syllabus Booklet · Regulations 2026 w.e.f. 2026-27",
  credits: 2,
  scheme: { lecture: "–", practical: "4", tutorial: "–", other: "–" },
  evaluation: { tw: 50, or: "–", pr: 50, total: 100 },
  prior: "Boolean algebra is essential.",
  objectives: ["Realize Boolean functions using gates.", "Design combinational and sequential logic circuits."],
  outcomes: [
    { id: "CO1", text: "Demonstrate the Boolean expressions using basic and universal logic gates." },
    { id: "CO2", text: "Construct combinational logic circuits." },
    { id: "CO3", text: "Design sequential logic circuits using flip-flops." },
  ],
  guidelines: [
    "Continuous assessment of laboratory work is based on parameters such as experimental work, laboratory assignment performance, punctuality and overall behaviour of students.",
    "The assignments below are the suggested list; course teachers can take any 12 from the list.",
    "Micro-project assessment is based on understanding of the project topic, design, implementation, demonstration, team work and technical depth.",
    "Note for faculty: connect the digital electronics laboratory assignments with concepts related to microprocessors / CPU.",
  ],
};

const COA_MODULES: Module[] = [
  { id: 1, name: "Logic Foundations", blurb: "Gates, truth tables and Boolean algebra.", track: "coa" },
  { id: 2, name: "Combinational Circuits", blurb: "Adders, multiplexers and decoders.", track: "coa" },
  { id: 3, name: "Sequential Logic", blurb: "Latches, flip-flops, registers and counters.", track: "coa" },
  { id: 4, name: "Arithmetic Logic Unit", blurb: "From a 1-bit slice to a flagged 4-bit ALU.", track: "coa" },
  { id: 5, name: "Memory & Cache", blurb: "RAM, direct-mapped and associative caches.", track: "coa" },
  { id: 6, name: "CPU Datapath & Control", blurb: "Instruction cycle, pipelining and interrupts.", track: "coa" },
];

export const MODULES: Module[] = [...DE_MODULES, ...COA_MODULES];

const sp = (type: string, label: string, x: number, y: number, params?: Params): ScaffoldPart => ({
  type,
  x,
  y,
  label,
  params: { label, ...(params ?? {}) },
});

const switchColumn = (labels: string[], x = 40, startY = 40, gap = 70) =>
  labels.map((l, i) => sp("switch", l, x, startY + i * gap));

const ledColumn = (labels: string[], x = 900, startY = 40, gap = 70) =>
  labels.map((l, i) => sp("led", l, x, startY + i * gap));

/* ================================================================== *
 * Module 1 — Logic Foundations
 * ================================================================== */

const lab1: LabDef = {
  id: "gates-and-truth-tables",
  module: 1,
  moduleName: "Logic Foundations",
  index: 1,
  title: "Basic Gates & Truth Tables",
  difficulty: "Intro",
  minutes: 15,
  objective: "Wire switches to a gate and an LED, then verify the gate's truth table exhaustively.",
  prerequisites: ["Binary 0/1", "What a truth table is"],
  theory:
    "A logic gate is a pure function of its inputs: the output depends only on the present input combination. Because there are finitely many combinations (2^n for n inputs) we can describe a gate completely with a truth table — and that table is exactly what the auto-grader replays against your circuit.",
  task: "Build A AND B: connect the switches A and B to an AND gate and drive the LED Y from its output.",
  inputs: ["A", "B"],
  outputs: ["Y"],
  scaffold: [...switchColumn(["A", "B"]), ...ledColumn(["Y"], 620, 90)],
  steps: [
    {
      title: "Drop an AND gate",
      body: "In the Parts palette on the left, type AND in the search box. Drag the AND gate onto the canvas between the switches and the LED (or click it to drop it in the middle of the view).",
      hint: "The palette is searchable — typing 'and' filters the library instantly.",
    },
    {
      title: "Wire the inputs",
      body: "Press and hold on the small circle of switch A's output pin, drag to the gate's upper input pin (i0) and release. Repeat for B → i1.",
      hint: "Wires snap to pins. If a wire turns red, you connected two outputs together.",
    },
    {
      title: "Wire the output",
      body: "Connect the gate output q to the LED labelled Y.",
      hint: "The LED also prints its value as text, so it stays readable without colour.",
    },
    {
      title: "Checkpoint — verify the truth table",
      body: "Run the automatic check. It sets A and B to all four combinations and reads Y each time.",
      checkTitle: "AND truth table",
      check: { kind: "truth", inputs: ["A", "B"], outputs: ["Y"], rows: [[0], [0], [0], [1]] },
      hint: "Y must be 1 only for A=1, B=1.",
    },
    {
      title: "Explore",
      body: "Toggle the switches by clicking them (or focus one and press Enter). Replace the AND with OR, XOR and NOT and watch the diagnostics panel: a floating input is drawn with an X marker.",
    },
  ],
  solution: "gates",
  explorer: "gates",
  mistakes: [
    "Connecting two outputs together — the net resolves to X and the panel reports bus contention.",
    "Leaving an input pin unwired: it reads X, not 0.",
  ],
  quiz: [
    {
      q: "Which gate outputs 1 when an odd number of its inputs are 1?",
      options: ["AND", "OR", "XOR", "NAND"],
      answer: 2,
      why: "XOR is the parity function: it is 1 exactly when the count of 1s is odd.",
    },
    {
      q: "An AND gate has one input tied to 0 and the other is unknown (X). What is the output?",
      options: ["X", "0", "1", "Z"],
      answer: 1,
      why: "0 dominates: AND(0, X) = 0, because no value of X can make the output 1.",
    },
  ],
};

const lab2: LabDef = {
  id: "universal-gates",
  module: 1,
  moduleName: "Logic Foundations",
  index: 2,
  title: "Universal Gates: build everything from NAND",
  difficulty: "Intro",
  minutes: 20,
  objective: "Realise NOT, AND and OR using only 2-input NAND gates, and prove the AND works.",
  prerequisites: ["Lab 1"],
  theory:
    "A gate is universal if any Boolean function can be built from copies of it alone. NAND qualifies: NOT x = x NAND x, AND(a,b) = NOT(a NAND b), and OR(a,b) = (NOT a) NAND (NOT b) by De Morgan. Real chip libraries are dominated by NAND/NOR cells for exactly this reason.",
  task: "Using only NAND gates, make the LED Y show A AND B.",
  inputs: ["A", "B"],
  outputs: ["Y"],
  scaffold: [...switchColumn(["A", "B"]), ...ledColumn(["Y"], 760, 90)],
  allowedTypes: ["nand"],
  steps: [
    {
      title: "Build a NOT from a NAND",
      body: "Tie both inputs of a NAND gate to the same signal — that gives you an inverter.",
      hint: "You can connect one switch to two different pins of the same gate.",
    },
    {
      title: "Build the AND",
      body: "NAND the two inputs, then invert the result with your NAND-inverter. The final output drives Y.",
      checkTitle: "A AND B using NANDs only",
      check: { kind: "truth", inputs: ["A", "B"], outputs: ["Y"], rows: [[0], [0], [0], [1]] },
      hint: "Forgetting the second inversion is the classic mistake — you would end up with a NAND.",
    },
    {
      title: "Bonus: OR from NANDs",
      body: "Invert A and B separately, then NAND the two inverted signals. Verify by toggling: Y should be 1 whenever A or B is 1.",
      hint: "De Morgan: A OR B = NOT((NOT A) AND (NOT B)) = (NOT A) NAND (NOT B).",
    },
  ],
  mistakes: ["Using an AND gate by accident — the check reports 'only NAND gates allowed'.", "Forgetting the double inversion."],
  quiz: [
    {
      q: "Why is NAND called a universal gate?",
      options: [
        "Because it is the fastest gate",
        "Because any Boolean function can be expressed using only NAND gates",
        "Because it has the most inputs",
        "Because it never produces X",
      ],
      answer: 1,
      why: "NOT, AND and OR are all constructible from NANDs, and {NOT, AND, OR} is functionally complete.",
    },
    {
      q: "How many 2-input NAND gates do you need at minimum to build A OR B?",
      options: ["2", "3", "4", "5"],
      answer: 1,
      why: "Two inverters (one per input) plus one NAND = 3 gates.",
    },
  ],
};

const lab3: LabDef = {
  id: "boolean-simplification",
  module: 1,
  moduleName: "Logic Foundations",
  index: 3,
  title: "Boolean Simplification & K-maps",
  difficulty: "Intro",
  minutes: 20,
  objective: "Reduce F(A,B,C) = Σ(1,3,5,7) by hand and implement the minimal circuit.",
  prerequisites: ["Minterms", "Lab 1"],
  theory:
    "A sum of minterms lists every input combination that produces 1. Grouping adjacent 1s in a Karnaugh map removes the variable that changes inside the group. Σ(1,3,5,7) covers every combination where C=1, so all of A and B cancel out and F = C.",
  task: "Make the LED F follow the simplified expression — you should need at most one part.",
  inputs: ["A", "B", "C"],
  outputs: ["F"],
  scaffold: [...switchColumn(["A", "B", "C"]), ...ledColumn(["F"], 620, 110)],
  steps: [
    {
      title: "Draw the K-map",
      body: "Fill an 8-cell K-map for F with 1s in cells 1, 3, 5 and 7. Notice they form one group of four.",
      hint: "Cells 1,3,5,7 are exactly the rows where C = 1.",
    },
    {
      title: "Implement the minimal form",
      body: "Wire the minimal expression to F. A buffer (or even a direct wire through a gate you configure) is enough — do not build the unsimplified sum of minterms.",
      checkTitle: "F(A,B,C) = Σ(1,3,5,7)",
      check: { kind: "truth", inputs: ["A", "B", "C"], outputs: ["F"], rows: [[0], [1], [0], [1], [0], [1], [0], [1]] },
      hint: "F must equal C for all eight rows.",
    },
    {
      title: "Reflect",
      body: "Count the gates your first instinct would have used (4 ANDs + 1 OR) versus the simplified one. That difference is silicon area, power and delay.",
    },
  ],
  mistakes: ["Implementing the canonical sum instead of the reduced form.", "Mis-numbering minterms (A is the most significant variable here)."],
  quiz: [
    {
      q: "F(A,B,C) = Σ(1,3,5,7) simplifies to:",
      options: ["A", "B", "C", "A·B + C"],
      answer: 2,
      why: "All four minterms have C=1 and cover both values of A and B, so F = C.",
    },
    {
      q: "A K-map group of 4 adjacent cells eliminates how many variables?",
      options: ["1", "2", "3", "4"],
      answer: 1,
      why: "Each doubling of the group size removes one changing variable: 2→1, 4→2, 8→3.",
    },
  ],
};

/* ================================================================== *
 * Module 2 — Combinational Circuits
 * ================================================================== */

const lab4: LabDef = {
  id: "half-adder",
  module: 2,
  moduleName: "Combinational Circuits",
  index: 4,
  title: "Half Adder",
  difficulty: "Intro",
  minutes: 20,
  objective: "Produce SUM and CARRY from two single bits using gates.",
  prerequisites: ["XOR", "AND"],
  theory:
    "Adding two bits gives a 2-bit result: SUM is the parity of the inputs (1 when they differ) and CARRY is 1 only when both are 1. That is SUM = A ⊕ B and CARRY = A·B — one XOR and one AND.",
  task: "Build the half adder with discrete gates (not the Half Adder block) and drive SUM and CARRY.",
  inputs: ["A", "B"],
  outputs: ["SUM", "CARRY"],
  scaffold: [...switchColumn(["A", "B"]), ...ledColumn(["SUM", "CARRY"], 700, 90, 90)],
  steps: [
    { title: "Place an XOR and an AND gate", body: "Both gates take the same two inputs A and B." },
    {
      title: "Wire and verify",
      body: "XOR output → SUM, AND output → CARRY. Then run the check for all four input combinations.",
      checkTitle: "Half adder truth table",
      check: { kind: "truth", inputs: ["A", "B"], outputs: ["SUM", "CARRY"], rows: [[0, 0], [1, 0], [1, 0], [0, 1]] },
      hint: "SUM is 1 only for A,B = 01 or 10. Using OR instead of XOR gives SUM=1 for 11, which is wrong (1+1 = 10).",
    },
    {
      title: "Try the block version",
      body: "Load the reference circuit to see the same function packaged as a single Half Adder part — that is how hierarchy starts.",
    },
  ],
  solution: "half-adder",
  mistakes: ["Using OR for SUM (fails on A=B=1).", "Forgetting the carry path entirely."],
  quiz: [
    { q: "For A=1, B=1 a half adder produces:", options: ["SUM=1, CARRY=0", "SUM=0, CARRY=1", "SUM=1, CARRY=1", "SUM=0, CARRY=0"], answer: 1, why: "1+1 = 2 = binary 10, so the sum bit is 0 and the carry is 1." },
    { q: "Why can a half adder not be chained directly into a multi-bit adder?", options: ["It has no carry output", "It cannot accept a carry input", "It is sequential", "It only works on 4 bits"], answer: 1, why: "Multi-bit addition needs a carry-in; that is what the full adder adds." },
  ],
};

const lab5: LabDef = {
  id: "full-adder",
  module: 2,
  moduleName: "Combinational Circuits",
  index: 5,
  title: "Full Adder from two Half Adders",
  difficulty: "Core",
  minutes: 25,
  objective: "Extend the half adder with a carry input using two half adders and an OR gate.",
  prerequisites: ["Lab 4"],
  theory:
    "S = A ⊕ B ⊕ Cin and Cout = A·B + Cin·(A ⊕ B). The first half adder produces the partial sum and the A·B carry; the second adds Cin; the two carry terms are OR-ed because at most one of them can be 1.",
  task: "Build the full adder from gates and verify all eight input combinations.",
  inputs: ["A", "B", "CIN"],
  outputs: ["SUM", "COUT"],
  scaffold: [...switchColumn(["A", "B", "CIN"]), ...ledColumn(["SUM", "COUT"], 900, 120, 100)],
  steps: [
    { title: "Stage 1", body: "Half adder #1: XOR(A,B) gives the partial sum P, AND(A,B) gives carry G." },
    { title: "Stage 2", body: "Half adder #2: XOR(P, Cin) gives SUM, AND(P, Cin) gives carry P·Cin." },
    {
      title: "Combine the carries",
      body: "OR(G, P·Cin) → COUT. Run the checkpoint.",
      checkTitle: "Full adder truth table",
      check: {
        kind: "truth",
        inputs: ["A", "B", "CIN"],
        outputs: ["SUM", "COUT"],
        rows: [[0, 0], [1, 0], [1, 0], [0, 1], [1, 0], [0, 1], [0, 1], [1, 1]],
      },
      hint: "COUT is the majority function of the three inputs.",
    },
  ],
  solution: "full-adder",
  mistakes: ["OR-ing SUM with Cin instead of XOR-ing.", "Driving COUT from a single AND gate."],
  quiz: [
    { q: "Cout of a full adder is best described as:", options: ["A ⊕ B", "the majority of A, B, Cin", "A · B · Cin", "A + B"], answer: 1, why: "Cout = AB + ACin + BCin — 1 whenever at least two inputs are 1." },
    { q: "How many gates does the two-half-adder construction need?", options: ["3", "4", "5", "6"], answer: 2, why: "Two XORs, two ANDs and one OR." },
  ],
};

const lab6: LabDef = {
  id: "ripple-carry-adder",
  module: 2,
  moduleName: "Combinational Circuits",
  index: 6,
  title: "4-bit Ripple-Carry Adder",
  difficulty: "Core",
  minutes: 35,
  objective: "Chain four full adders and observe how the carry ripples through the word.",
  prerequisites: ["Lab 5"],
  theory:
    "Connecting Cout of stage i to Cin of stage i+1 gives an n-bit adder. The carry must propagate through every stage, so the worst-case delay is proportional to n — adding 0111 + 0001 flips every carry. Carry-lookahead adders compute the carries in parallel with generate/propagate logic to break that linear chain.",
  task: "Build a 4-bit adder: A3..A0 + B3..B0 → S3..S0 with COUT.",
  inputs: ["A0", "A1", "A2", "A3", "B0", "B1", "B2", "B3"],
  outputs: ["S0", "S1", "S2", "S3", "COUT"],
  scaffold: [
    ...switchColumn(["A0", "A1", "A2", "A3"], 40, 40, 70),
    ...switchColumn(["B0", "B1", "B2", "B3"], 200, 40, 70),
    ...ledColumn(["S0", "S1", "S2", "S3"], 1000, 40, 70),
    sp("led", "COUT", 1000, 340),
  ],
  steps: [
    { title: "Place four full adders", body: "One per bit position; you may also use the Ripple-Carry Adder block with width 4 plus a Bus Splitter to reach individual LEDs." },
    { title: "Chain the carries", body: "Cout of bit 0 → Cin of bit 1, and so on. Tie Cin of bit 0 to a Constant 0.", hint: "Neglecting the initial carry-in leaves the LSB stage reading X." },
    {
      title: "Checkpoint — add three test vectors",
      body: "5+3, 15+1 and 10+10.",
      checkTitle: "4-bit addition",
      check: {
        kind: "script",
        steps: [
          { reset: true, set: { A0: 1, A1: 0, A2: 1, A3: 0, B0: 1, B1: 1, B2: 0, B3: 0 }, expect: { S0: 0, S1: 0, S2: 0, S3: 1, COUT: 0 }, note: "5 + 3 = 8" },
          { reset: true, set: { A0: 1, A1: 1, A2: 1, A3: 1, B0: 1, B1: 0, B2: 0, B3: 0 }, expect: { S0: 0, S1: 0, S2: 0, S3: 0, COUT: 1 }, note: "15 + 1 = 16 (overflow)" },
          { reset: true, set: { A0: 0, A1: 1, A2: 0, A3: 1, B0: 0, B1: 1, B2: 0, B3: 1 }, expect: { S0: 0, S1: 0, S2: 1, S3: 0, COUT: 1 }, note: "10 + 10 = 20" },
        ],
      },
      hint: "Check the carry chain end to end: an error in stage 1 shows up in every higher sum bit.",
    },
    { title: "See the ripple", body: "Set A = 0111 and B = 0000, select the COUT LED and press P to probe it, then probe S3 as well. Now toggle B0: one input change flips every carry in the chain. The Checks tab shows how many delta cycles the simulator needed to settle — compare it with a change that does not ripple." },
  ],
  solution: "ripple-adder",
  mistakes: ["Feeding Cout to the wrong stage (off-by-one).", "Leaving Cin of bit 0 floating.", "Wiring A3 as the LSB — this lab uses A0 = least significant bit."],
  quiz: [
    { q: "Why is a carry-lookahead adder faster than a ripple-carry adder?", options: ["It uses fewer gates", "It computes carries in parallel instead of waiting for them to ripple", "It is clocked", "It uses wider wires"], answer: 1, why: "Generate/propagate logic produces all carries in a constant number of gate levels." },
    { q: "In a 4-bit ripple adder, how many full-adder delays can the final carry see?", options: ["1", "2", "4", "8"], answer: 2, why: "The carry has to pass through all four stages." },
  ],
};

const lab7: LabDef = {
  id: "mux-decoder",
  module: 2,
  moduleName: "Combinational Circuits",
  index: 7,
  title: "Multiplexers & Decoders",
  difficulty: "Core",
  minutes: 30,
  objective: "Build a 4:1 multiplexer from gates and understand the decoder dual.",
  prerequisites: ["Lab 2", "De Morgan"],
  theory:
    "A 4:1 mux is a minterm-AND-OR network: decode S1:S0 into four mutually exclusive select lines, AND each with its data input, then OR the results. Because the select lines enumerate every combination, a mux can realise ANY function of the select variables by tying the data inputs to 0/1 — it is a lookup table in hardware.",
  task: "Implement Y = D[S1:S0] using gates only.",
  inputs: ["D0", "D1", "D2", "D3", "S1", "S0"],
  outputs: ["Y"],
  scaffold: [
    ...switchColumn(["D0", "D1", "D2", "D3"], 40, 40, 70),
    ...switchColumn(["S1", "S0"], 200, 320, 70),
    sp("led", "Y", 1000, 180, { label: "Y" }),
  ],
  steps: [
    { title: "Decode the select lines", body: "Produce S1, S0 and their complements, then four AND gates for the minterms S1'S0', S1'S0, S1S0', S1S0." },
    { title: "AND with data, OR together", body: "Each minterm gates one data line; the four results feed a single 4-input OR." },
    {
      title: "Checkpoint — select each input in turn",
      body: "Only the selected data line should reach Y.",
      checkTitle: "4:1 multiplexer",
      check: {
        kind: "script",
        steps: [
          { reset: true, set: { S1: 0, S0: 0, D0: 1, D1: 0, D2: 0, D3: 0 }, expect: { Y: 1 }, note: "SEL=00 → Y=D0" },
          { reset: true, set: { S1: 0, S0: 0, D0: 0, D1: 1, D2: 1, D3: 1 }, expect: { Y: 0 }, note: "SEL=00 → Y=D0=0" },
          { reset: true, set: { S1: 0, S0: 1, D0: 1, D1: 1, D2: 0, D3: 0 }, expect: { Y: 1 }, note: "SEL=01 → Y=D1" },
          { reset: true, set: { S1: 1, S0: 0, D0: 1, D1: 1, D2: 0, D3: 1 }, expect: { Y: 0 }, note: "SEL=10 → Y=D2" },
          { reset: true, set: { S1: 1, S0: 1, D0: 0, D1: 0, D2: 0, D3: 1 }, expect: { Y: 1 }, note: "SEL=11 → Y=D3" },
        ],
      },
      hint: "If two minterms are ever active at once you will see contention on the OR input.",
    },
    { title: "Decoder dual", body: "Swap the design: enable a 2-to-4 decoder block and confirm exactly one output is high for each select combination." },
  ],
  solution: "mux-gates",
  mistakes: ["Using the same (non-inverted) select line for two minterms.", "Forgetting the complements of S1/S0."],
  quiz: [
    { q: "A 2^n:1 multiplexer can implement any Boolean function of how many variables without extra gates?", options: ["n", "n+1", "n-1", "2n"], answer: 1, why: "With n select lines and the data inputs tied to 0/1 or to the extra variable, you get n+1 variables (the classic 'MUX as LUT' result)." },
    { q: "In a 2-to-4 decoder with enable, what happens when EN=0?", options: ["All outputs are 1", "All outputs are 0", "Outputs hold their last value", "Outputs go X"], answer: 1, why: "Enable gates the whole decode network; disabled means no output is selected." },
  ],
};

/* ================================================================== *
 * Module 3 — Sequential Logic
 * ================================================================== */

const lab8: LabDef = {
  id: "latches-and-flipflops",
  module: 3,
  moduleName: "Sequential Logic",
  index: 8,
  title: "Latches vs Flip-Flops",
  difficulty: "Core",
  minutes: 30,
  objective: "Contrast a level-sensitive SR latch with an edge-triggered D flip-flop.",
  prerequisites: ["NAND gates", "Lab 2"],
  theory:
    "A latch is level-sensitive: while the enable is asserted the output follows the input. A flip-flop is edge-triggered: it samples only at the clock transition, which is what makes synchronous design possible. The SR latch has one forbidden input combination (both set and reset asserted) where the complementary outputs collapse to the same level.",
  task: "Part A: build the cross-coupled NAND SR latch with active-low inputs S_n and R_n. Part B: verify a clocked D flip-flop using CLK as a manual clock switch.",
  inputs: ["S_n", "R_n", "D", "CLK"],
  outputs: ["Q", "Q_n", "QD"],
  scaffold: [
    ...switchColumn(["S_n", "R_n"], 40, 40, 70),
    sp("switch", "D", 40, 260, { label: "D", value: 0 }),
    sp("switch", "CLK", 40, 330, { label: "CLK", value: 0 }),
    sp("led", "Q", 700, 60),
    sp("led", "Q_n", 700, 130),
    sp("led", "QD", 700, 300),
  ],
  steps: [
    { title: "Cross-couple two NANDs", body: "NAND1 inputs: S_n and Q_n; its output is Q. NAND2 inputs: Q and R_n; its output is Q_n." },
    {
      title: "Checkpoint A — set, hold, reset, forbidden",
      body: "Active-low: S_n=0 sets, R_n=0 resets, both 1 holds, both 0 is forbidden.",
      checkTitle: "NAND SR latch",
      check: {
        kind: "script",
        steps: [
          { reset: true, set: { S_n: 0, R_n: 1 }, expect: { Q: 1, Q_n: 0 }, note: "Set (S_n=0)" },
          { set: { S_n: 1, R_n: 1 }, expect: { Q: 1, Q_n: 0 }, note: "Hold" },
          { set: { S_n: 1, R_n: 0 }, expect: { Q: 0, Q_n: 1 }, note: "Reset (R_n=0)" },
          { set: { S_n: 1, R_n: 1 }, expect: { Q: 0, Q_n: 1 }, note: "Hold again" },
          { set: { S_n: 0, R_n: 0 }, expect: { Q: 1, Q_n: 1 }, note: "Forbidden: both outputs high" },
        ],
      },
      hint: "The forbidden state is not an error in the simulator — it faithfully reports both outputs high, which is why the state is illegal.",
    },
    { title: "Add a D flip-flop", body: "Place a D Flip-Flop, wire D → d and CLK → clk, and drive QD from q. Leave clr at 0 (it is active high)." },
    {
      title: "Checkpoint B — edge triggering",
      body: "Q must change only on the rising edge of CLK, never while D changes with the clock high.",
      checkTitle: "D flip-flop timing",
      check: {
        kind: "script",
        steps: [
          { reset: true, set: { D: 1, CLK: 0 }, note: "prepare" },
          { set: { CLK: 1 }, expect: { QD: 1 }, note: "rising edge samples D=1" },
          { set: { D: 0 }, expect: { QD: 1 }, note: "D changes while CLK is high — output must NOT follow" },
          { set: { CLK: 0 }, expect: { QD: 1 }, note: "falling edge is ignored" },
          { set: { CLK: 1 }, expect: { QD: 0 }, note: "next rising edge samples D=0" },
        ],
      },
      hint: "If QD follows D immediately, you built a latch (level-sensitive) rather than a flip-flop.",
    },
  ],
  solution: "sr-latch",
  explorer: "d-latch",
  mistakes: ["Wiring the cross-coupling the wrong way round (Q to NAND1).", "Using a D latch where a D flip-flop is required."],
  quiz: [
    { q: "What is the output of an SR latch (active high, NOR based) when S=R=1?", options: ["Q=1, Q_n=0", "Q=0, Q_n=1", "Both outputs 0", "Undefined / both outputs equal"], answer: 3, why: "Both outputs are forced to the same level, breaking the complement invariant — the simulator reports X." },
    { q: "A D latch differs from a D flip-flop because it:", options: ["Has two data inputs", "Is transparent while the enable is high", "Needs a reset", "Cannot store a bit"], answer: 1, why: "Level sensitivity vs edge sensitivity is the defining difference." },
  ],
};

const lab9: LabDef = {
  id: "registers-and-counters",
  module: 3,
  moduleName: "Sequential Logic",
  index: 9,
  title: "Registers & Counters",
  difficulty: "Core",
  minutes: 35,
  objective: "Build a 4-bit register with load enable and a counter, and compare synchronous vs ripple timing.",
  prerequisites: ["Lab 8"],
  theory:
    "A register is a bank of flip-flops sharing a clock, gated by a load enable. A counter is a register whose next state is the current state plus one. In a synchronous counter every stage clocks together (constant delay); in a ripple counter each stage clocks the next, so delay accumulates with width but the wiring is trivial.",
  task: "Part A: 4-bit register from D flip-flops with EN and CLK. Part B: a counter (block or ripple) driving a 4-bit probe COUNT.",
  inputs: ["D0", "D1", "D2", "D3", "EN", "CLK", "CLR"],
  outputs: ["Q0", "Q1", "Q2", "Q3", "COUNT"],
  scaffold: [
    ...switchColumn(["D0", "D1", "D2", "D3"], 40, 40, 70),
    ...switchColumn(["EN", "CLK", "CLR"], 200, 320, 70),
    ...ledColumn(["Q0", "Q1", "Q2", "Q3"], 1000, 40, 70),
    sp("probe", "COUNT", 1000, 340, { label: "COUNT", width: 4 }),
  ],
  steps: [
    { title: "Register bank", body: "Four D flip-flops; D0..D3 to their d inputs, EN gates the clock (AND each CLK with EN) or use the Register block with en wired." },
    {
      title: "Checkpoint A — load and hold",
      body: "With EN=1 a rising CLK edge loads D; with EN=0 the register holds.",
      checkTitle: "4-bit register",
      check: {
        kind: "script",
        steps: [
          { reset: true, set: { CLR: 0, EN: 1, CLK: 0, D0: 1, D1: 0, D2: 1, D3: 0 }, note: "prepare 0101" },
          { set: { CLK: 1 }, expect: { Q0: 1, Q1: 0, Q2: 1, Q3: 0 }, note: "load on rising edge" },
          { set: { CLK: 0, EN: 0, D0: 0, D1: 1, D2: 1, D3: 1 }, note: "disable load, change data" },
          { set: { CLK: 1 }, expect: { Q0: 1, Q1: 0, Q2: 1, Q3: 0 }, note: "EN=0 → hold" },
        ],
      },
      hint: "If the register loads while EN=0, your enable is not gating the clock.",
    },
    { title: "Counter", body: "Place a Counter block (width 4), wire CLK → clk, CLR → clr, tie en to 1 with a Constant, and drive the COUNT probe from q. Or build the ripple version from toggle flip-flops (see reference)." },
    {
      title: "Checkpoint B — count 1,2,3",
      body: "Each rising edge must increment COUNT.",
      checkTitle: "4-bit counter",
      check: {
        kind: "script",
        steps: [
          { reset: true, set: { CLR: 1, CLK: 0 }, expect: { COUNT: 0 }, note: "clear" },
          { set: { CLR: 0 }, expect: { COUNT: 0 }, note: "release clear" },
          { set: { CLK: 1 }, expect: { COUNT: 1 }, note: "edge 1" },
          { set: { CLK: 0 }, expect: { COUNT: 1 }, note: "no change on falling edge" },
          { set: { CLK: 1 }, expect: { COUNT: 2 }, note: "edge 2" },
          { set: { CLK: 0 }, note: "—" },
          { set: { CLK: 1 }, expect: { COUNT: 3 }, note: "edge 3" },
        ],
      },
      hint: "Use the Step button in the toolbar instead of a switch when you drive the counter from a Clock part.",
    },
  ],
  solution: "ripple-counter",
  explorer: "ripple-counter",
  mistakes: ["Connecting Q instead of Q̄ between ripple stages (counts down / stalls).", "Leaving the counter's enable floating → X."],
  quiz: [
    { q: "Main disadvantage of a ripple counter versus a synchronous counter:", options: ["More flip-flops", "Propagation delay grows with the number of stages", "Cannot count down", "Needs a reset"], answer: 1, why: "Each stage waits for the previous stage's output to settle." },
    { q: "A 4-bit counter with modulus 10 wraps around at:", options: ["16", "10", "9", "8"], answer: 1, why: "The modulus parameter makes it count 0..9 and then return to 0." },
  ],
};

const lab10: LabDef = {
  id: "shift-register",
  module: 3,
  moduleName: "Sequential Logic",
  index: 10,
  title: "Shift Register (SIPO)",
  difficulty: "Core",
  minutes: 25,
  objective: "Move serial data into a parallel register, one bit per clock edge.",
  prerequisites: ["Lab 8", "Lab 9"],
  theory:
    "Chaining D flip-flops so that Q of stage i drives D of stage i+1 shifts the whole word one position per clock edge. Serial-in / parallel-out (SIPO) registers are how UARTs, SPI peripherals and scan chains move data.",
  task: "Shift the pattern 1001 in through SIN and read it out on Q3..Q0 (Q3 is the first bit shifted in).",
  inputs: ["SIN", "CLK", "CLR"],
  outputs: ["Q3", "Q2", "Q1", "Q0"],
  scaffold: [
    ...switchColumn(["SIN", "CLK", "CLR"], 40, 60, 80),
    ...ledColumn(["Q3", "Q2", "Q1", "Q0"], 1000, 60, 80),
  ],
  steps: [
    { title: "Chain four D flip-flops", body: "SIN → FF0.d, FF0.q → FF1.d, FF1.q → FF2.d, FF2.q → FF3.d. All flip-flops share CLK." },
    { title: "Label the parallel outputs", body: "FF3.q is the oldest bit, so wire FF3→Q3, FF2→Q2, FF1→Q1, FF0→Q0." },
    {
      title: "Checkpoint — shift in 1001",
      body: "Four rising edges with SIN = 1,0,0,1.",
      checkTitle: "SIPO shift register",
      check: {
        kind: "script",
        steps: [
          { reset: true, set: { CLR: 1, CLK: 0 }, note: "clear the register" },
          { set: { CLR: 0, SIN: 1 }, note: "bit 0 of the pattern ready" },
          { set: { CLK: 1 }, expect: { Q0: 1 }, note: "shift #1" },
          { set: { CLK: 0, SIN: 0 }, note: "—" },
          { set: { CLK: 1 }, expect: { Q1: 1, Q0: 0 }, note: "shift #2" },
          { set: { CLK: 0 }, note: "—" },
          { set: { CLK: 1 }, expect: { Q2: 1, Q1: 0, Q0: 0 }, note: "shift #3" },
          { set: { CLK: 0, SIN: 1 }, note: "—" },
          { set: { CLK: 1 }, expect: { Q3: 1, Q2: 0, Q1: 0, Q0: 1 }, note: "shift #4 → 1001" },
        ],
      },
      hint: "Q3 holds the FIRST bit you shifted in, because it has travelled the furthest.",
    },
    {
      title: "Timing question",
      body: "If each flip-flop needs 20 ns of setup and has 15 ns of clock-to-Q delay, with 5 ns of wiring between stages, the clock period must be at least 15 + 5 + 20 = 40 ns, so the maximum shift rate is 25 MHz. Note that it does not depend on the number of stages: every stage only has to reach its neighbour within one period.",
    },
  ],
  solution: "shift-register",
  mistakes: ["Reversing the chain (Q0 becomes the oldest bit).", "Driving every flip-flop's d from SIN — that copies, it does not shift."],
  quiz: [
    { q: "After shifting 1001 into an empty 4-bit SIPO register (MSB first), the parallel output Q3Q2Q1Q0 is:", options: ["1001", "1100", "0100", "1010"], answer: 0, why: "The first bit ends up in the last stage: Q3=1, Q2=0, Q1=0, Q0=1." },
    { q: "A shift register is used in a UART to:", options: ["Store the program", "Convert between serial and parallel data", "Generate the clock", "Decode addresses"], answer: 1, why: "Receive side is SIPO, transmit side is PISO." },
  ],
};

/* ================================================================== *
 * Module 4 — ALU
 * ================================================================== */

const lab11: LabDef = {
  id: "alu-1bit",
  module: 4,
  moduleName: "Arithmetic Logic Unit",
  index: 11,
  title: "1-bit ALU Slice",
  difficulty: "Core",
  minutes: 30,
  objective: "Combine add and logic functions behind an opcode multiplexer.",
  prerequisites: ["Lab 5", "Lab 7"],
  theory:
    "An ALU computes several functions in parallel and uses a multiplexer to select which result reaches the output. The opcode is the mux's select bus. Flags (zero, carry, negative) are derived from the selected result so the control unit can branch on them.",
  task: "Use the 1-bit ALU Slice block (or build one from a full adder + gates + mux) and verify ADD, AND, OR, XOR and NOT.",
  inputs: ["A", "B", "CIN", "OP0", "OP1", "OP2"],
  outputs: ["RES", "COUT", "ZERO"],
  scaffold: [
    ...switchColumn(["A", "B", "CIN"], 40, 40, 70),
    ...switchColumn(["OP0", "OP1", "OP2"], 200, 250, 70),
    sp("led", "RES", 900, 60),
    sp("led", "COUT", 900, 140),
    sp("led", "ZERO", 900, 220),
  ],
  steps: [
    { title: "Place the slice", body: "Palette → ALU → '1-bit ALU Slice'. Wire A, B and CIN to the left, and OP2:OP0 through a Bus Joiner (width 3) to the op input." },
    { title: "Wire the flags", body: "res → RES, cout → COUT, zero → ZERO." },
    {
      title: "Checkpoint — exercise the opcodes",
      body: "OP = 0 ADD, 2 AND, 3 OR, 4 XOR, 5 NOT A.",
      checkTitle: "1-bit ALU",
      check: {
        kind: "script",
        steps: [
          { reset: true, set: { A: 1, B: 1, CIN: 0, OP0: 0, OP1: 0, OP2: 0 }, expect: { RES: 0, COUT: 1, ZERO: 1 }, note: "ADD 1+1 = 10" },
          { reset: true, set: { A: 1, B: 0, CIN: 1, OP0: 0, OP1: 0, OP2: 0 }, expect: { RES: 0, COUT: 1 }, note: "ADD 1+0+1 = 10" },
          { reset: true, set: { A: 1, B: 1, OP0: 0, OP1: 1, OP2: 0 }, expect: { RES: 1 }, note: "AND" },
          { reset: true, set: { A: 0, B: 0, OP0: 1, OP1: 1, OP2: 0 }, expect: { RES: 0, ZERO: 1 }, note: "OR" },
          { reset: true, set: { A: 1, B: 1, OP0: 0, OP1: 0, OP2: 1 }, expect: { RES: 0 }, note: "XOR" },
          { reset: true, set: { A: 1, OP0: 1, OP1: 0, OP2: 1 }, expect: { RES: 0, ZERO: 1 }, note: "NOT A" },
        ],
      },
      hint: "OP0 is the least significant bit of the opcode bus.",
    },
  ],
  explorer: "alu",
  mistakes: ["Wiring the opcode bits in reverse order.", "Reading COUT during a logic operation (it is only meaningful for ADD/SUB)."],
  quiz: [
    { q: "Why does an ALU use a multiplexer at its output?", options: ["To increase the bit width", "To select one of several simultaneously computed functions", "To store the result", "To generate the clock"], answer: 1, why: "All function units compute in parallel; the opcode-steered mux publishes exactly one." },
    { q: "The ZERO flag is usually computed by:", options: ["An AND of all result bits", "A NOR (reduced OR then invert) of all result bits", "The carry out", "An XOR tree"], answer: 1, why: "ZERO = NOT(OR of all bits) — 1 only when every bit is 0." },
  ],
};

const lab12: LabDef = {
  id: "alu-4bit",
  module: 4,
  moduleName: "Arithmetic Logic Unit",
  index: 12,
  title: "4-bit ALU with Subtraction",
  difficulty: "Advanced",
  minutes: 40,
  objective: "Scale the slice to four bits and implement subtraction by two's complement.",
  prerequisites: ["Lab 6", "Lab 11"],
  theory:
    "Subtraction reuses the adder: A − B = A + (NOT B) + 1. The opcode therefore only has to invert B and force the carry-in to 1. Overflow detection for signed numbers looks at the carry into and out of the sign bit; the carry-out flag tells you about unsigned overflow.",
  task: "Use the N-bit ALU (width 4) with two 4-bit operand buses and verify ADD, SUB, AND, OR and XOR.",
  inputs: ["A0", "A1", "A2", "A3", "B0", "B1", "B2", "B3", "OP0", "OP1", "OP2"],
  outputs: ["RESULT", "COUT", "ZERO"],
  scaffold: [
    ...switchColumn(["A0", "A1", "A2", "A3"], 40, 40, 70),
    ...switchColumn(["B0", "B1", "B2", "B3"], 200, 40, 70),
    ...switchColumn(["OP0", "OP1", "OP2"], 360, 40, 70),
    sp("probe", "RESULT", 1000, 60, { label: "RESULT", width: 4 }),
    sp("led", "COUT", 1000, 160),
    sp("led", "ZERO", 1000, 230),
  ],
  steps: [
    { title: "Build the operand buses", body: "Two Bus Joiners (width 4) turn A3..A0 and B3..B0 into buses for the ALU's a and b inputs." },
    { title: "Opcode bus", body: "A third Bus Joiner (width 3) feeds op. Tie cin to Constant 0 — the ALU handles the +1 for SUB internally." },
    {
      title: "Checkpoint — arithmetic and logic",
      body: "Verify 5+3, 3−5 (two's complement), AND, OR, XOR.",
      checkTitle: "4-bit ALU",
      check: {
        kind: "script",
        steps: [
          { reset: true, set: { A0: 1, A1: 0, A2: 1, A3: 0, B0: 1, B1: 1, B2: 0, B3: 0, OP0: 0, OP1: 0, OP2: 0 }, expect: { RESULT: 8, COUT: 0, ZERO: 0 }, note: "5 + 3 = 8" },
          { reset: true, set: { A0: 1, A1: 1, A2: 1, A3: 1, B0: 1, B1: 0, B2: 0, B3: 0, OP0: 0, OP1: 0, OP2: 0 }, expect: { RESULT: 0, COUT: 1 }, note: "15 + 1 overflows to 0 with carry" },
          { reset: true, set: { A0: 1, A1: 1, A2: 0, A3: 0, B0: 1, B1: 0, B2: 1, B3: 0, OP0: 1, OP1: 0, OP2: 0 }, expect: { RESULT: 14, COUT: 1 }, note: "3 − 5 = −2 = 1110 (borrow set)" },
          { reset: true, set: { A0: 0, A1: 0, A2: 1, A3: 1, B0: 0, B1: 1, B2: 0, B3: 1, OP0: 0, OP1: 1, OP2: 0 }, expect: { RESULT: 8 }, note: "12 AND 10 = 8" },
          { reset: true, set: { A0: 0, A1: 1, A2: 0, A3: 1, B0: 1, B1: 0, B2: 1, B3: 0, OP0: 1, OP1: 1, OP2: 0 }, expect: { RESULT: 15 }, note: "10 OR 5" },
          { reset: true, set: { A0: 0, A1: 1, A2: 0, A3: 1, B0: 1, B1: 0, B2: 1, B3: 0, OP0: 0, OP1: 0, OP2: 1 }, expect: { RESULT: 15 }, note: "10 XOR 5" },
          { reset: true, set: { A0: 0, A1: 0, A2: 0, A3: 0, B0: 0, B1: 0, B2: 0, B3: 0, OP0: 0, OP1: 1, OP2: 0 }, expect: { RESULT: 0, ZERO: 1 }, note: "0 OR 0 sets ZERO" },
        ],
      },
      hint: "OP = 1 is SUB: the ALU computes A + NOT B + 1 and reports the borrow on COUT.",
    },
  ],
  explorer: "alu",
  mistakes: ["Forgetting the Bus Joiners (single-bit wires into a 4-bit pin are zero-extended).", "Expecting COUT to mean overflow for signed arithmetic."],
  quiz: [
    { q: "Hardware subtraction is implemented as:", options: ["A separate subtractor circuit", "A + NOT B + 1 through the same adder", "A − B using a decoder", "Shifting A right"], answer: 1, why: "Two's complement lets one adder do both, which is why the opcode only inverts B and sets carry-in." },
    { q: "3 − 5 in a 4-bit ALU produces:", options: ["2 with no flags", "14 (1110) with the borrow/carry flag set", "−2 as a signed pattern the ALU cannot represent", "0"], answer: 1, why: "Two's complement of −2 in 4 bits is 1110 = 14; NEG would be set and COUT indicates the borrow." },
  ],
};

/* ================================================================== *
 * Module 5 — Memory & Cache
 * ================================================================== */

const lab13: LabDef = {
  id: "ram",
  module: 5,
  moduleName: "Memory & Cache",
  index: 13,
  title: "RAM: Address, Data and Write Enable",
  difficulty: "Core",
  minutes: 25,
  objective: "Write a word to an address and read it back, understanding the timing of a synchronous write.",
  prerequisites: ["Lab 9"],
  theory:
    "A RAM has an address bus, a data-in bus, a write enable and (here) a clock. Reads are asynchronous — the output follows the address immediately. Writes are synchronous — the cell is updated on the active clock edge while WE=1. That asymmetry is what makes memory usable inside a single-cycle datapath.",
  task: "Wire a RAM block (3 address lines, 4-bit words, preloaded with 1 2 3 4 5 6 7 8) and demonstrate a write followed by a read-back.",
  inputs: ["A0", "A1", "A2", "D0", "D1", "D2", "D3", "WE", "CLK"],
  outputs: ["DOUT"],
  scaffold: [
    ...switchColumn(["A0", "A1", "A2"], 40, 40, 70),
    ...switchColumn(["D0", "D1", "D2", "D3"], 200, 40, 70),
    ...switchColumn(["WE", "CLK"], 360, 40, 70),
    sp("ram", "", 620, 120, { addrWidth: 3, dataWidth: 4, init: "1 2 3 4 5 6 7 8", label: "RAM" }),
    sp("probe", "DOUT", 900, 150, { label: "DOUT", width: 4 }),
  ],
  steps: [
    { title: "Wire the buses", body: "Bus Joiners (width 3 for the address, width 4 for the data) feed the RAM; its dout drives the DOUT probe." },
    {
      title: "Checkpoint — write then read",
      body: "Write 5 to address 1, then read address 1 and address 0.",
      checkTitle: "RAM write / read",
      check: {
        kind: "script",
        steps: [
          { reset: true, set: { A0: 1, A1: 0, A2: 0 }, expect: { DOUT: 2 }, note: "read address 1 (preloaded)" },
          { set: { WE: 1, CLK: 0, D0: 1, D1: 0, D2: 1, D3: 0 }, note: "present data 5 with WE=1" },
          { set: { CLK: 1 }, note: "rising edge performs the write" },
          { set: { WE: 0, CLK: 0 }, expect: { DOUT: 5 }, note: "read back address 1" },
          { set: { A0: 0, A1: 0, A2: 0 }, expect: { DOUT: 1 }, note: "address 0 is untouched" },
        ],
      },
      hint: "Nothing is written until the clock edge arrives with WE high.",
    },
    { title: "Explore", body: "Open the RAM's inspector to see its whole contents as a monitor read-out." },
  ],
  explorer: "ram",
  mistakes: ["Expecting the write to happen as soon as WE goes high.", "Wiring the address bits MSB-first."],
  quiz: [
    { q: "In this RAM model, reads are:", options: ["Synchronous to the clock", "Asynchronous (combinational)", "Only possible after a write", " Buffered by the cache"], answer: 1, why: "dout follows the address immediately; only writes wait for the clock edge." },
    { q: "How many words does a RAM with 3 address lines have?", options: ["3", "6", "8", "16"], answer: 2, why: "2^3 = 8 addressable words." },
  ],
};

const lab14: LabDef = {
  id: "cache-direct-mapped",
  module: 5,
  moduleName: "Memory & Cache",
  index: 14,
  title: "Direct-Mapped Cache",
  difficulty: "Advanced",
  minutes: 35,
  objective: "Observe cold, capacity and conflict misses in a 4-line direct-mapped cache.",
  prerequisites: ["Lab 13"],
  theory:
    "An address splits into tag | index. The index selects exactly one line, so the tag decides hit or miss. Two addresses with the same index but different tags evict each other — a conflict miss — even when the cache is mostly empty.",
  task: "Drive the cache block (4 lines, direct mapped, 6-bit addresses) with an address stream and observe HIT / MISS.",
  inputs: ["A0", "A1", "A2", "A3", "A4", "A5", "CLK"],
  outputs: ["HIT", "MISS", "DATA"],
  scaffold: [
    ...switchColumn(["A0", "A1", "A2", "A3", "A4", "A5"], 40, 40, 70),
    sp("switch", "CLK", 200, 40, { label: "CLK" }),
    sp("cache", "", 560, 100, { addrWidth: 6, dataWidth: 8, lines: 4, assoc: 1, replace: "lru", label: "CACHE" }),
    sp("led", "HIT", 940, 120),
    sp("led", "MISS", 940, 200),
    sp("probe", "DATA", 940, 280, { label: "DATA", width: 8 }),
  ],
  steps: [
    { title: "Wire address and clock", body: "A Bus Joiner (width 6) feeds addr; tie we to Constant 0 for read-only traffic; CLK drives the access." },
    {
      title: "Checkpoint — a conflict-miss stream",
      body: "Access 0, then 0 again, then 8 (same index, different tag), then 0 once more.",
      checkTitle: "Direct-mapped behaviour",
      check: {
        kind: "script",
        steps: [
          { reset: true, set: { A0: 0, A1: 0, A2: 0, A3: 0, A4: 0, A5: 0, CLK: 0 }, note: "address 0 presented" },
          { set: { CLK: 1 }, expect: { MISS: 1, HIT: 0 }, note: "cold miss on address 0" },
          { set: { CLK: 0 }, note: "—" },
          { set: { CLK: 1 }, expect: { HIT: 1, MISS: 0 }, note: "hit on address 0" },
          { set: { CLK: 0, A3: 1 }, note: "switch to address 8 (same index 0, tag differs)" },
          { set: { CLK: 1 }, expect: { MISS: 1 }, note: "conflict miss — line 0 is replaced" },
          { set: { CLK: 0, A3: 0 }, note: "back to address 0" },
          { set: { CLK: 1 }, expect: { MISS: 1 }, note: "address 0 was evicted, so it misses again" },
        ],
      },
      hint: "Index = address mod 4, tag = address / 4. Addresses 0, 4, 8 and 12 all fight for line 0.",
    },
    { title: "Measure", body: "The cache inspector shows live hit/miss counters and every line's tag — copy them into your report." },
  ],
  explorer: "cache",
  mistakes: ["Assuming a miss means the cache is full.", "Forgetting that the access happens on the clock edge."],
  quiz: [
    { q: "Addresses 0 and 8 in a 4-line direct-mapped cache:", options: ["Map to different lines", "Map to the same line and thrash", "Are always hits", "Cannot be cached"], answer: 1, why: "8 mod 4 = 0 mod 4 = 0, so they compete for line 0." },
    { q: "A cold miss happens when:", options: ["The line was evicted by a conflict", "The cache is empty / the block has never been loaded", "The CPU writes to memory", "The replacement policy is FIFO"], answer: 1, why: "Also called a compulsory miss — the first reference to any block." },
  ],
};

const lab15: LabDef = {
  id: "cache-associative",
  module: 5,
  moduleName: "Memory & Cache",
  index: 15,
  title: "Fully Associative Cache & Replacement",
  difficulty: "Advanced",
  minutes: 35,
  objective: "Compare hit rates between direct-mapped and fully associative organisations on the same address stream.",
  prerequisites: ["Lab 14"],
  theory:
    "In a fully associative cache any block may live in any line, so the tag must be compared against every line in parallel. Conflict misses largely disappear, at the cost of comparators. With more than one way but fewer than the line count you get an n-way set-associative compromise. LRU and FIFO decide which line is sacrificed on a miss.",
  task: "Set the same cache block to fully associative and replay the Lab 14 stream — address 0 must now survive the access to 8.",
  inputs: ["A0", "A1", "A2", "A3", "A4", "A5", "CLK"],
  outputs: ["HIT", "MISS"],
  scaffold: [
    ...switchColumn(["A0", "A1", "A2", "A3", "A4", "A5"], 40, 40, 70),
    sp("switch", "CLK", 200, 40, { label: "CLK" }),
    sp("cache", "", 560, 100, { addrWidth: 6, dataWidth: 8, lines: 4, assoc: 0, replace: "lru", label: "CACHE" }),
    sp("led", "HIT", 940, 120),
    sp("led", "MISS", 940, 200),
  ],
  steps: [
    { title: "Set associativity", body: "Select the cache and set Associativity to 'Fully associative' in the inspector." },
    {
      title: "Checkpoint — the same stream, better behaviour",
      body: "0, 0, 8, 0 — the last access must now hit.",
      checkTitle: "Fully associative behaviour",
      check: {
        kind: "script",
        steps: [
          { reset: true, set: { A0: 0, A1: 0, A2: 0, A3: 0, A4: 0, A5: 0, CLK: 0 }, note: "address 0" },
          { set: { CLK: 1 }, expect: { MISS: 1 }, note: "cold miss" },
          { set: { CLK: 0 }, note: "—" },
          { set: { CLK: 1 }, expect: { HIT: 1 }, note: "hit" },
          { set: { CLK: 0, A3: 1 }, note: "address 8 — a different line this time" },
          { set: { CLK: 1 }, expect: { MISS: 1 }, note: "cold miss on 8, address 0 survives" },
          { set: { CLK: 0, A3: 0 }, note: "back to address 0" },
          { set: { CLK: 1 }, expect: { HIT: 1 }, note: "hit — no conflict eviction" },
        ],
      },
      hint: "With 4 ways, tags for 0 and 8 coexist in different lines.",
    },
    { title: "Compare", body: "Note the hit-rate counter in the inspector for both configurations and explain the difference in your report." },
  ],
  explorer: "cache",
  mistakes: ["Leaving associativity at 1 and wondering why the results are identical to Lab 14."],
  quiz: [
    { q: "Main hardware cost of full associativity:", options: ["More address lines", "A tag comparator for every line", "A bigger clock", "Extra data buses"], answer: 1, why: "Every line's tag must be compared in parallel with the requested address." },
    { q: "LRU replaces the line that:", options: ["Was added first", "Has been unused the longest", "Has the smallest tag", "Is invalid"], answer: 1, why: "Least Recently Used — an approximation of the optimal Belady policy." },
  ],
};

/* ================================================================== *
 * Module 6 — CPU Datapath & Control
 * ================================================================== */

const CPU_PROGRAM_NOTE =
  "The CPU block contains its own assembler. The demo program is:\n\nLDA 12; loop: SBN 8, done; JMP loop; done: OUT; STA 13; HLT — it subtracts M[8]=3 from ACC=7 until the result goes negative, then publishes it.";

const lab16: LabDef = {
  id: "instruction-cycle",
  module: 6,
  moduleName: "CPU Datapath & Control",
  index: 16,
  title: "Instruction Cycle: a Single-Cycle CPU",
  difficulty: "Advanced",
  minutes: 45,
  objective: "Watch fetch → decode → execute → writeback for a real program and inspect the datapath.",
  prerequisites: ["Lab 12", "Lab 13"],
  theory:
    "Every instruction goes through the same four phases. FETCH puts the PC on the address bus and reads the instruction into the IR; DECODE splits the opcode nibble from the operand; EXECUTE routes operands through the ALU or memory; WRITEBACK stores the result and computes the next PC. In a single-cycle CPU all four happen inside one clock period, so the period must accommodate the slowest instruction.",
  task: "Wire the CPU block to a manual clock and step through the demo program, recording PC, IR, ACC and the output port.",
  inputs: ["CLK", "RST"],
  outputs: ["PC", "IR", "ACC", "OUT", "HALT"],
  scaffold: [
    sp("switch", "CLK", 40, 60, { label: "CLK" }),
    sp("switch", "RST", 40, 140, { label: "RST" }),
    sp("micro_cpu", "", 320, 60, { width: 8, memSize: 16, label: "CPU" }),
    sp("probe", "PC", 720, 40, { label: "PC", width: 8 }),
    sp("probe", "IR", 720, 110, { label: "IR", width: 8 }),
    sp("probe", "ACC", 720, 180, { label: "ACC", width: 8 }),
    sp("probe", "OUT", 720, 250, { label: "OUT", width: 8 }),
    sp("led", "HALT", 720, 320),
  ],
  steps: [
    { title: "Connect the datapath probes", body: "pc → PC, ir → IR, acc → ACC, outport → OUT, halted → HALT. Tie inport to Constant 0 and wire CLK / RST." },
    { title: "Reset and step", body: "Pulse RST (1 then 0), then toggle CLK 0→1 repeatedly. Each rising edge executes exactly one instruction. The inspector shows the memory image and the assembler listing." },
    {
      title: "Checkpoint — the program must behave",
      body: "ACC starts at 7, is reduced by 3 three times, wraps negative (254) and is published on OUT.",
      checkTitle: "Instruction trace",
      check: {
        kind: "script",
        steps: [
          { reset: true, set: { RST: 1, CLK: 0 }, expect: { ACC: 0, PC: 0 }, note: "reset" },
          { set: { RST: 0 }, expect: { PC: 0 }, note: "release reset" },
          { set: { CLK: 1 }, expect: { ACC: 7, PC: 1 }, note: "LDA 12 → ACC = 7" },
          { set: { CLK: 0 }, note: "—" },
          { set: { CLK: 1 }, expect: { ACC: 4 }, note: "SBN 8 → ACC = 7 − 3 = 4, not negative" },
          { set: { CLK: 0 }, note: "—" },
          { set: { CLK: 1 }, expect: { PC: 1 }, note: "JMP loop" },
          { set: { CLK: 0 }, note: "—" },
          { set: { CLK: 1 }, expect: { ACC: 1 }, note: "SBN → ACC = 1" },
          { set: { CLK: 0 }, note: "—" },
          { set: { CLK: 1 }, expect: { PC: 1 }, note: "JMP loop" },
          { set: { CLK: 0 }, note: "—" },
          { set: { CLK: 1 }, expect: { ACC: 254, PC: 4 }, note: "SBN → −2 (254 unsigned), branch taken to 'done'" },
          { set: { CLK: 0 }, note: "—" },
          { set: { CLK: 1 }, expect: { OUT: 254 }, note: "OUT publishes ACC" },
          { set: { CLK: 0 }, note: "—" },
          { set: { CLK: 1 }, note: "STA 13" },
          { set: { CLK: 0 }, note: "—" },
          { set: { CLK: 1 }, expect: { HALT: 1 }, note: "HLT stops the machine" },
        ],
      },
      hint: "Forgetting to increment the PC is the classic bug — the machine would re-execute the same instruction forever.",
    },
    { title: "3D datapath", body: "Open the 3D view and choose the 'CPU datapath' scene: the animated blocks follow the same FETCH/DECODE/EXECUTE/WRITEBACK phases you just stepped through." },
  ],
  explorer: "cpu",
  mistakes: ["Leaving RST high — the machine keeps re-initialising.", "Forgetting that one clock edge = one instruction."],
  quiz: [
    { q: "In a single-cycle CPU the clock period is determined by:", options: ["The fastest instruction", "The slowest instruction", "The number of registers", "The program length"], answer: 1, why: "Every instruction must complete inside one period, so the worst case sets the timing." },
    { q: "What does the IR hold?", options: ["The next PC value", "The instruction currently being executed", "The ALU result", "The stack pointer"], answer: 1, why: "FETCH copies the memory word at PC into the instruction register." },
    { q: "SBN 8, done means:", options: ["Subtract M[8] and always jump", "Subtract M[8]; if ACC < 0 jump to 'done'", "Store ACC at 8", "Skip if equal"], answer: 1, why: "Subtract-and-branch-if-negative: the second byte holds the branch target." },
  ],
};

const lab17: LabDef = {
  id: "pipeline",
  module: 6,
  moduleName: "CPU Datapath & Control",
  index: 17,
  title: "Pipelining & Hazards",
  difficulty: "Advanced",
  minutes: 40,
  objective: "Reason about pipeline stages, hazards and the cost of stalls.",
  prerequisites: ["Lab 16"],
  theory:
    "A pipeline overlaps the phases of successive instructions so one instruction completes per cycle even though each takes several cycles. Hazards break that ideal: structural (two stages need the same hardware), data (an instruction needs a result not yet written back) and control (a branch decides the next PC late). Fixes are forwarding/bypassing, stalling (bubbles) and branch prediction.",
  task: "Use the CPU block with the looping program, then answer the hazard questions. The 3D 'Pipeline' scene animates five instructions moving through three stages.",
  inputs: ["CLK", "RST"],
  outputs: ["ACC", "HALT"],
  scaffold: [
    sp("switch", "CLK", 40, 60, { label: "CLK" }),
    sp("switch", "RST", 40, 140, { label: "RST" }),
    sp("micro_cpu", "", 320, 60, { width: 8, memSize: 16, label: "CPU" }),
    sp("probe", "ACC", 720, 100, { label: "ACC", width: 8 }),
    sp("led", "HALT", 720, 200),
  ],
  steps: [
    { title: "Run the loop", body: "Reset, then press Run (or Step repeatedly). Count how many cycles the loop body takes." },
    {
      title: "Checkpoint — the loop terminates",
      body: "The machine must reach HLT with ACC = 254.",
      checkTitle: "Program completes",
      check: {
        kind: "script",
        steps: [
          { reset: true, set: { RST: 1, CLK: 0 }, note: "reset" },
          { set: { RST: 0 }, note: "release" },
          // nine instructions = nine rising edges = eighteen half-cycles
          ...Array.from({ length: 18 }, (_, i) => ({ set: { CLK: i % 2 === 0 ? 1 : 0 }, note: i % 2 === 0 ? `rising edge ${i / 2 + 1}` : "clock low" })),
          { set: { CLK: 0 }, expect: { HALT: 1, ACC: 254 }, note: "halted with the expected accumulator" },
        ],
      },
      hint: "Nine rising edges execute the whole program.",
    },
    { title: "Hazard analysis", body: "Open the 3D pipeline scene. Identify where a data hazard would appear if the SBN result were needed by the very next instruction, and where a control hazard appears at the branch." },
  ],
  explorer: "cpu",
  mistakes: ["Assuming pipelining makes each instruction faster (it improves throughput, not latency)."],
  quiz: [
    { q: "Two instructions write the same register back-to-back. This is a:", options: ["Structural hazard", "Write-after-write (WAW) hazard", "Control hazard", "Cold miss"], answer: 1, why: "WAW: the final value must come from the later instruction, which an out-of-order completion could invert." },
    { q: "Forwarding (bypassing) primarily solves:", options: ["Control hazards", "Data hazards", "Structural hazards", "Cache misses"], answer: 1, why: "It routes an ALU result directly to the next stage instead of waiting for the register write-back." },
    { q: "A 3-stage pipeline executing 9 instructions (no hazards) takes:", options: ["27 cycles", "11 cycles", "9 cycles", "6 cycles"], answer: 1, why: "Fill (2) + 9 = 11 cycles; steady state retires one per cycle." },
  ],
};

const lab18: LabDef = {
  id: "interrupts-io",
  module: 6,
  moduleName: "CPU Datapath & Control",
  index: 18,
  title: "Interrupts & I/O (concept lab)",
  difficulty: "Advanced",
  minutes: 25,
  objective: "Understand what an interrupt service routine must save and restore.",
  prerequisites: ["Lab 16"],
  theory:
    "An interrupt asynchronously redirects the PC to a service routine. Because the routine runs on top of the interrupted program it must preserve the machine state: ACC, the flags and the return address (usually pushed on a stack). The IN/OUT instructions move data between the CPU and peripherals; the 'inport' pin of the CPU block models such a device register.",
  task: "Explore the CPU's OUT port and answer the questions — this lab is conceptual, the checkpoint only verifies that the program still halts.",
  inputs: ["CLK", "RST"],
  outputs: ["OUT", "HALT"],
  scaffold: [
    sp("switch", "CLK", 40, 60, { label: "CLK" }),
    sp("switch", "RST", 40, 140, { label: "RST" }),
    sp("micro_cpu", "", 320, 60, { width: 8, memSize: 16, label: "CPU" }),
    sp("probe", "OUT", 720, 100, { label: "OUT", width: 8 }),
    sp("led", "HALT", 720, 200),
  ],
  steps: [
    { title: "Watch the I/O port", body: "Run the program and observe the OUT probe change exactly when the OUT instruction executes." },
    {
      title: "Checkpoint",
      body: "The program must halt.",
      checkTitle: "Program halts",
      check: {
        kind: "script",
        steps: [
          { reset: true, set: { RST: 1, CLK: 0 }, note: "reset" },
          { set: { RST: 0 }, note: "release" },
          ...Array.from({ length: 20 }, (_, i) => ({ set: { CLK: i % 2 === 0 ? 1 : 0 }, note: `cycle ${i + 1}` })),
          { set: { CLK: 0 }, expect: { HALT: 1 }, note: "halted" },
        ],
      },
    },
    { title: "Design question", body: "Sketch what an interrupt entry sequence would look like on this machine: save ACC, save PC, jump to the handler, restore, return. Which instructions are missing from the ISA to support it?" },
  ],
  explorer: "cpu",
  mistakes: ["Assuming the interrupted program's state survives automatically."],
  quiz: [
    { q: "The first thing an interrupt service routine normally does is:", options: ["Reset the CPU", "Save the processor state it will clobber", "Disable memory", "Clear the cache"], answer: 1, why: "Otherwise the interrupted program resumes with corrupted registers." },
    { q: "Memory-mapped I/O means:", options: ["Devices have their own instruction set", "Device registers appear at memory addresses", "I/O is always slower", "Interrupts are impossible"], answer: 1, why: "Load/store instructions address peripherals just like RAM." },
  ],
};

const COA_LABS: Lab[] = [lab1, lab2, lab3, lab4, lab5, lab6, lab7, lab8, lab9, lab10, lab11, lab12, lab13, lab14, lab15, lab16, lab17, lab18].map(
  (l) => ({ ...l, track: "coa" as const }),
);

export const LABS: Lab[] = [...DE_LABS, ...COA_LABS];

export const LAB_BY_ID: Record<string, Lab> = Object.fromEntries(LABS.map((l) => [l.id, l]));

export function getLab(id: string): Lab | undefined {
  return LAB_BY_ID[id];
}

export const labsForTrack = (track: TrackId) => LABS.filter((l) => l.track === track);
export const modulesForTrack = (track: TrackId) => MODULES.filter((m) => m.track === track);

/** Number of steps that must be completed (checkpoints, expression checks, worksheets). */
export const checkpointCount = (lab: Lab) => lab.steps.filter(isGatedStep).length;

/** Short code: "A7" for syllabus assignments, "7" for COA labs. */
export const labCode = (lab: Lab) => (lab.track === "de2026" ? `A${lab.index}` : String(lab.index));

/** Display title: "Assignment 7 · …" or "7. …". */
export const labTitle = (lab: Lab) => (lab.track === "de2026" ? `Assignment ${lab.index} · ${lab.title}` : `${lab.index}. ${lab.title}`);

export function labsByModule(module: number): Lab[] {
  return LABS.filter((l) => l.module === module);
}

/** Build the starter circuit for a lab (inputs/outputs pre-placed and labelled). */
export function buildScaffold(lab: Lab): Circuit {
  const components: CompInstance[] = [];
  lab.scaffold.forEach((part, i) => {
    const def = COMPONENTS[part.type];
    if (!def) return;
    components.push({
      id: `s${i + 1}`,
      type: part.type,
      x: part.x,
      y: part.y,
      rot: 0,
      params: { ...defaultParams(def), ...(part.params ?? {}) },
      label: part.label,
    });
  });
  return {
    version: 1,
    name: `${lab.index}. ${lab.title}`,
    description: lab.task,
    components,
    wires: [],
  };
}

/** Enforce part restrictions (e.g. "NAND only"). */
export function restrictionIssues(lab: Lab, circuit: Circuit): string[] {
  if (!lab.allowedTypes) return [];
  const allowed = new Set([...lab.allowedTypes, "switch", "led", "probe", "constant", "clock", "splitter_in", "splitter_out", "port_in", "port_out"]);
  const bad = circuit.components.filter((c) => !allowed.has(c.type));
  return bad.map((c) => `${c.type} is not allowed in this lab — use ${lab.allowedTypes!.join(" / ")} instead`);
}

export const CPU_NOTE = CPU_PROGRAM_NOTE;
