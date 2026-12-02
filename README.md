# LogicLab — browser logic design & computer-organisation virtual lab

Open the URL and you are in the lab in crisp **Light + High-Contrast** mode by
default: a precision 2D schematic CAD editor on top of a 4-valued, event-driven
logic simulator, paired with an interactive Karnaugh-map synthesizer, live
truth-table analyzer, structural Verilog-2001 & vector SVG exporters, CPU
disassembler, logic analyser, 18 auto-graded experiments, and a theme-aware 3D
architecture explainer. Everything simulates client-side; the server only stores
immutable share links and checkpoint progress.

## Curricula

**FY B.Tech (IT) · Digital Electronics Laboratory · Regulations 2026 (default).**
All 16 assignments from the syllabus booklet are guided, auto-graded labs. The
course card shows credits 2, practical 4 hrs/week, and TW 50 / PR 50 / total 100.
Each lab is mapped to CO1–CO3:

| No. | Assignment | How it is checked |
|---|---|---|
| 1 | Boolean functions with gates | SOP + POS truth tables |
| 2–5 | BCD↔Excess-3, Binary↔Gray converters | 16-row tables; codes 10–15 are don't-cares |
| 6 | Full adder / subtractor, basic and universal gates | truth tables + a rule that rejects non-NAND/NOR gates in part 2 |
| 7 | MUX full adder (74153) + cascaded 74151 function | truth tables + "must use a multiplexer" |
| 8 | DEMUX full adder + 4:16 cascade (74138) | truth tables + "must use a 74138" |
| 9 | Encoder 74148 / decoder 74138 | function tables incl. priority and enables |
| 10, 12 | Async / sync up & down counters (7476 MS-JK) | count sequence + async/sync clocking rule |
| 11 | 3-bit controlled up/down ripple counter | up then down sequence |
| 13 | Full adder/subtractor with an AI tool | AI-expression verifier, gate checkpoint, manual observation table |
| 14, 15 | Mod-N (7490) and BCD counters | count sequences, 7-segment display |
| 16 | Micro project | coverage check (gates + flip-flops + MSI + I/O, DRC clean) |

The syllabus page has a faculty **term plan** (choose any 12 of 16) and a
**lab-journal export** (aim, apparatus, theory, procedure, observations,
conclusion, CPU connection, viva). The TTL library models 74151, 74153,
74138, 74148, 7476 (falling-edge MS-JK) and 7490 from their datasheet
function tables, plus a 7-segment display.

**Logic Design & COA virtual lab** — 18 experiments up to ALUs, caches and a CPU.

## Run

```bash
npm run dev            # http://localhost:3000
npx vitest run         # simulator, curriculum and editor-model tests
npx drizzle-kit push   # create the two tables (projects, lab_progress)
```

## Layout of the code

| Path | What it is |
| --- | --- |
| `src/lib/logic.ts` | 0 / 1 / X / Z primitives, bus helpers, ripple arithmetic |
| `src/lib/components.ts` | The device library: pins, parameters, `outputs()` and `update()` per part |
| `src/lib/circuit.ts` | Circuit document, geometry, orthogonal wire router, netlist, design-rule checks, validation of untrusted JSON |
| `src/lib/simulate.ts` | The simulation kernel |
| `src/lib/cpu.ts` | Accumulator CPU (LDA/STA/ADD/SUB/SBN/JMP/OUT/HLT) and its two-pass assembler |
| `src/lib/labs.ts` | The 18 labs: theory, steps, checkpoints, quizzes |
| `src/lib/solutions.ts` | One reference solution per lab (also the grader's test fixtures) |
| `src/lib/grading.ts` | Truth-table and scripted (clocked) checkpoint grading |
| `src/lib/store.ts` | Editor state: document, undo/redo, clipboard, subcircuits, simulation, lab progress |
| `src/components/editor/*` | Canvas renderer, pointer handling, panels, toolbar, 3D view |
| `src/app/api/*` | `POST /api/projects`, `GET /api/projects/:slug`, `GET/POST /api/progress` |

## Simulation semantics

* **Values**: `0`, `1`, `X` (unknown) and `Z` (high impedance). An input that
  sees `Z` reads `X`. Dominant values win: `AND(0, X) = 0`, `OR(1, X) = 1`.
* **Nets**: one driver wins; several agreeing drivers are fine; disagreeing
  drivers resolve to `X` and raise `bus-contention` (judged on the settled
  values, so a tri-state hand-over glitch is not reported). An undriven input
  reads `X` and is flagged — it is never silently 0. A narrower driver is
  zero-extended and flagged as a width mismatch.
* **Delta cycles**: only parts whose inputs or state changed are re-evaluated,
  in document order, until nothing moves. Work is proportional to events.
* **Clocking**: every sequential part samples its inputs and clock edges from
  the settled values before any of them commits, so a flip-flop chain shifts
  one stage per edge. Latches are level-sensitive. Gate-built latches keep
  their state in the net values, which persist between evaluations.
* **Time**: `Step` advances each Clock part by one transition. Editing or
  toggling a switch re-solves the circuit without advancing time. Gate delays
  are not modelled (zero-delay, logical timing only).
* **Failure modes**: an unstable loop stops after a bounded number of delta
  cycles and is reported as `oscillation` rather than hanging the page.

## How grading stays honest

Parts are found by signal name, so layout is free. Combinational checkpoints
replay the whole truth table; sequential ones run a script (set inputs, toggle
the clock, assert). The test-suite enforces, for every lab, that the reference
solution passes every checkpoint **and** that the bare scaffold fails every
checkpoint — a checkpoint that cannot be passed, or that passes on an empty
circuit, fails the build.

## Adding a part

Append a `def({...})` entry in `components.ts`: `pins` (or `pinsFor(params)`
for parameterised widths), `outputs(inputs, params, state)` as a pure function,
and for sequential parts `stateful`, `clockPins`, `initState` and
`update(inputs, params, state, edges)` returning a *new* state object. It then
appears in the palette, inspector and simulator without further wiring.

## Security & privacy

Circuits are data, never code. Every document from a file, a share link or
local storage passes through `normaliseCircuit`, which keeps only primitive
parameters, de-duplicates ids and bounds sizes; the server applies the same
function before storing. Share links are immutable, unlisted snapshots — there
is no endpoint to update, delete or list them. Progress is keyed by a random
device key; no personal data is collected and there are no accounts.

## Not built (deliberately out of scope for this version)

Accounts and instructor/classroom tools, HDL import, offline/PWA support,
gate propagation delays, a web-worker simulation thread, a K-map tool,
mirror/align tools and named wires.
