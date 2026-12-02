"use client";

/**
 * ToolsModal.tsx — precision engineering modals:
 *   • Tools studio: Live Truth Table, K-Map Synthesizer, Structural Verilog
 *   • Keyboard & 4-Valued Logic Reference (`?`)
 *   • Quick Command Palette (`Ctrl+K`)
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { COMPONENT_LIST } from "@/lib/components";
import { EXAMPLES } from "@/lib/examples";
import { LABS, labTitle } from "@/lib/labs";
import { expressionToCircuit, parseExpression, truthColumn } from "@/lib/boolexpr";
import {
  analyseCircuitTruthTable,
  circuitToSvg,
  circuitToVerilog,
  kmapLayout,
  minimizeTruthColumn,
  synthesizeBooleanCircuit,
} from "@/lib/netlistTools";
import { useLabStore, type ToolsTab } from "@/lib/store";
import Icon, { PartGlyph } from "./Icon";

function downloadText(filename: string, content: string, mime = "text/plain") {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const GROUP_BORDERS = [
  "ring-2 ring-[#0052cc] bg-[#dbeafe]/55",
  "ring-2 ring-[#047857] bg-[#d1fae5]/55",
  "ring-2 ring-[#b45309] bg-[#fef3c7]/65",
  "ring-2 ring-[#6d28d9] bg-[#ede9fe]/60",
];

export default function ToolsModal() {
  const modal = useLabStore((s) => s.modal);
  const setModal = useLabStore((s) => s.setModal);

  if (!modal) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setModal(null);
      }}
    >
      {modal === "tools" && <StudioDialog onClose={() => setModal(null)} />}
      {modal === "shortcuts" && <ShortcutsDialog onClose={() => setModal(null)} />}
      {modal === "command" && <CommandDialog onClose={() => setModal(null)} />}
    </div>
  );
}

/* ================================================================== *
 * 1. Engineering Studio (Truth Table · K-Map · Verilog)
 * ================================================================== */

function StudioDialog({ onClose }: { onClose: () => void }) {
  const toolsTab = useLabStore((s) => s.toolsTab);
  const openTools = useLabStore((s) => s.openTools);
  const circuit = useLabStore((s) => s.circuit);
  const store = useLabStore.getState();

  const [varCount, setVarCount] = useState<2 | 3 | 4>(3);
  const [cells, setCells] = useState<(0 | 1 | 2)[]>(() => {
    // Default preset: Σ(1,3,5,7) simplifies to C.
    const init = new Array<0 | 1 | 2>(16).fill(0);
    [1, 3, 5, 7].forEach((m) => (init[m] = 1));
    return init;
  });
  const [outName, setOutName] = useState("F");
  const [copied, setCopied] = useState("");
  const [exprSrc, setExprSrc] = useState("F = A·B + A'·C");
  const expr = useMemo(() => parseExpression(exprSrc), [exprSrc]);

  const sweep = useMemo(() => (toolsTab === "truth" ? analyseCircuitTruthTable(circuit) : null), [toolsTab, circuit]);
  const verilog = useMemo(() => (toolsTab === "verilog" ? circuitToVerilog(circuit) : ""), [toolsTab, circuit]);

  const vars = useMemo(() => ["A", "B", "C", "D"].slice(0, varCount), [varCount]);
  const minimized = useMemo(() => minimizeTruthColumn(vars, cells.slice(0, 1 << varCount)), [vars, cells, varCount]);
  const layout = useMemo(() => kmapLayout(varCount), [varCount]);

  const copy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(""), 1800);
    } catch {
      store.setStatus("Clipboard unavailable — use Download instead.");
    }
  };

  const applyPreset = (vc: 2 | 3 | 4, ones: number[], dcs: number[] = []) => {
    setVarCount(vc);
    const next = new Array<0 | 1 | 2>(16).fill(0);
    ones.forEach((m) => (next[m] = 1));
    dcs.forEach((m) => (next[m] = 2));
    setCells(next);
  };

  const tabs: { id: ToolsTab; label: string; icon: "table" | "grid" | "code" }[] = [
    { id: "truth", label: "Truth Table", icon: "table" },
    { id: "kmap", label: "K-Map", icon: "grid" },
    { id: "expr", label: "Expression", icon: "code" },
    { id: "verilog", label: "Verilog", icon: "code" },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Engineering tools"
      className="card flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden bg-[var(--panel)] shadow-2xl"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--panel-2)] px-4 py-2.5">
        <div className="flex gap-1" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={toolsTab === t.id}
              onClick={() => openTools(t.id)}
              className={`btn btn-sm ${toolsTab === t.id ? "btn-primary" : ""}`}
            >
              <Icon name={t.icon} size={14} />
              {t.label}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-sm ml-auto" onClick={onClose} aria-label="Close tools">
          <Icon name="close" size={14} /> Close
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {toolsTab === "truth" && sweep && (
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-[var(--text)]">Live Combinational Truth Table</h2>
                <p className="text-xs text-[var(--muted)]">
                  Exhaustively evaluates every Input Switch combination on <strong>{circuit.name}</strong>.
                </p>
              </div>
              {sweep.rows.length > 0 && (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      const md = [
                        `| ${[...sweep.inputs, ...sweep.outputs].join(" | ")} |`,
                        `| ${[...sweep.inputs, ...sweep.outputs].map(() => "---").join(" | ")} |`,
                        ...sweep.rows.map((r) => `| ${[...r.ins, ...r.outs].join(" | ")} |`),
                      ].join("\n");
                      void copy("md", md);
                    }}
                  >
                    <Icon name="copy" size={13} /> {copied === "md" ? "Copied Markdown!" : "Copy Markdown"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      const csv = [
                        [...sweep.inputs, ...sweep.outputs].join(","),
                        ...sweep.rows.map((r) => [...r.ins, ...r.outs].join(",")),
                      ].join("\n");
                      downloadText("truth-table.csv", csv, "text/csv");
                    }}
                  >
                    <Icon name="download" size={13} /> CSV
                  </button>
                </div>
              )}
            </div>

            {sweep.hasSequential && (
              <p className="mb-3 rounded-md border border-[var(--warn-border)] bg-[var(--warn-bg)] px-3 py-2 text-xs font-medium text-[var(--warn-text)]">
                Note: This circuit contains sequential elements (flip-flops/latches/memory). Each row below evaluates from a fresh reset state.
              </p>
            )}
            {sweep.truncated && (
              <p className="mb-3 rounded-md border border-[var(--warn-border)] bg-[var(--warn-bg)] px-3 py-2 text-xs font-medium text-[var(--warn-text)]">
                Showing the first 6 switches (64 combinations) to keep evaluation instantaneous.
              </p>
            )}

            {sweep.rows.length === 0 ? (
              <div className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-6 text-center text-xs text-[var(--muted)]">
                Place at least one <strong>Input Switch</strong> and one <strong>Output LED</strong> or <strong>Bus Probe</strong> on the schematic to generate its truth table.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-md border border-[var(--border)]">
                <table className="w-full border-collapse font-mono text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--panel-2)]">
                      <th className="px-2.5 py-1.5 text-left text-[10px] uppercase tracking-wider text-[var(--muted)]">#</th>
                      {sweep.inputs.map((inp) => (
                        <th key={inp} className="border-l border-[var(--border-subtle)] px-2.5 py-1.5 text-center font-extrabold text-[var(--text)]">
                          {inp}
                        </th>
                      ))}
                      {sweep.outputs.map((out) => (
                        <th key={out} className="border-l border-[var(--border)] bg-[var(--accent-soft)] px-2.5 py-1.5 text-center font-extrabold text-[var(--accent)]">
                          {out}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {sweep.rows.map((r, idx) => (
                      <tr key={idx} className="border-b border-[var(--border-subtle)]/50 odd:bg-[var(--panel)] even:bg-[var(--panel-2)]/60">
                        <td className="px-2.5 py-1 text-[10px] text-[var(--muted)]">{idx}</td>
                        {r.ins.map((bit, j) => (
                          <td key={j} className="border-l border-[var(--border-subtle)]/50 px-2.5 py-1 text-center font-semibold text-[var(--text)]">
                            {bit}
                          </td>
                        ))}
                        {r.outs.map((val, j) => {
                          const tone = val.includes("X")
                            ? "text-[var(--wire-x)]"
                            : val.includes("Z")
                              ? "text-[var(--wire-z)]"
                              : val.includes("1")
                                ? "text-[var(--wire-high)]"
                                : "text-[var(--muted)]";
                          return (
                            <td key={j} className={`border-l border-[var(--border)] px-2.5 py-1 text-center font-extrabold ${tone}`}>
                              {val}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {toolsTab === "kmap" && (
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-[var(--text)]">Karnaugh Map &amp; Logic Synthesizer</h2>
                <p className="text-xs text-[var(--muted)]">
                  Click a cell to cycle 0 → 1 → X (don&apos;t-care). Groups are minimal prime implicants; synthesize the result straight onto the canvas.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-[var(--muted)]">Variables:</span>
                {([2, 3, 4] as const).map((n) => (
                  <button key={n} type="button" className={`btn btn-sm ${varCount === n ? "btn-active" : ""}`} onClick={() => setVarCount(n)}>
                    {n} vars
                  </button>
                ))}
              </div>
            </div>

            <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-bold text-[var(--muted)]">Presets:</span>
              <button type="button" className="btn btn-sm" onClick={() => applyPreset(3, [1, 3, 5, 7])}>
                Lab 3: Σ(1,3,5,7)
              </button>
              <button type="button" className="btn btn-sm" onClick={() => applyPreset(3, [3, 5, 6, 7])}>
                3-Input Majority
              </button>
              <button type="button" className="btn btn-sm" onClick={() => applyPreset(3, [1, 2, 4, 7])}>
                Full-Adder Sum
              </button>
              <button type="button" className="btn btn-sm" onClick={() => applyPreset(4, [5, 6, 7, 8, 9], [10, 11, 12, 13, 14, 15])}>
                BCD→XS-3 E3
              </button>
              <button type="button" className="btn btn-sm" onClick={() => applyPreset(4, [1, 2, 3, 4, 9], [10, 11, 12, 13, 14, 15])}>
                BCD→XS-3 E2
              </button>
              <button type="button" className="btn btn-sm" onClick={() => applyPreset(4, [7, 8, 9, 10], [0, 1, 2, 13, 14, 15])}>
                XS-3→BCD D2
              </button>
              <button type="button" className="btn btn-sm" onClick={() => applyPreset(varCount, [])}>
                All 0
              </button>
            </div>

            <div className="grid gap-4 md:grid-cols-[auto_1fr]">
              {/* K-Map grid */}
              <div className="rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-3">
                <div className="mb-1.5 font-mono text-xs font-bold text-[var(--muted)]">
                  {layout.rowVars} \ {layout.colVars}
                </div>
                <table className="border-collapse font-mono tabular-nums">
                  <thead>
                    <tr>
                      <th className="p-1.5" />
                      {layout.colLabels.map((cl) => (
                        <th key={cl} className="px-3 py-1 text-xs font-extrabold text-[var(--text)]">
                          {cl}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {layout.rowLabels.map((rl, rIdx) => (
                      <tr key={rl}>
                        <th className="px-2 py-1 text-right text-xs font-extrabold text-[var(--text)]">{rl}</th>
                        {layout.colLabels.map((_, cIdx) => {
                          const m = layout.mintermAt(rIdx, cIdx);
                          const val = cells[m] ?? 0;
                          const gIdx = minimized.implicants.findIndex((imp) => imp.minterms.includes(m));
                          const ring = val === 1 && gIdx >= 0 ? GROUP_BORDERS[gIdx % GROUP_BORDERS.length] : "";
                          return (
                            <td key={cIdx} className="border border-[var(--border)] p-1">
                              <button
                                type="button"
                                onClick={() => {
                                  const next = cells.slice();
                                  next[m] = val === 0 ? 1 : val === 1 ? 2 : 0;
                                  setCells(next);
                                }}
                                aria-label={`Minterm m${m}, value ${val === 2 ? "don't care" : val}`}
                                className={`relative flex h-12 w-14 flex-col items-center justify-center rounded font-mono transition ${val !== 0 && gIdx >= 0 ? GROUP_BORDERS[gIdx % GROUP_BORDERS.length] : ring} ${
                                  val === 1
                                    ? "font-extrabold text-[var(--wire-high)]"
                                    : val === 2
                                      ? "font-extrabold text-[var(--wire-x)]"
                                      : "bg-[var(--panel)] text-[var(--muted)] hover:bg-[var(--hover)]"
                                }`}
                              >
                                <span className="text-base leading-none">{val === 2 ? "X" : val}</span>
                                <span className="mt-0.5 text-[9px] font-semibold opacity-70">m{m}</span>
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Minimized equation & synthesis controls */}
              <div className="flex flex-col justify-between rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-3.5">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Minimal Sum-of-Products</span>
                  <div className="mt-1.5 rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-2.5 font-mono text-base font-extrabold text-[var(--accent)]">
                    {outName || "F"}({vars.join(", ")}) = {minimized.expression}
                  </div>

                  {minimized.implicants.length > 0 && (
                    <div className="mt-3">
                      <span className="text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Prime Implicant Groups</span>
                      <ul className="mt-1.5 flex flex-wrap gap-1.5">
                        {minimized.implicants.map((imp, idx) => (
                          <li key={idx} className={`rounded px-2 py-1 font-mono text-xs font-bold text-[var(--text)] ${GROUP_BORDERS[idx % GROUP_BORDERS.length]}`}>
                            {imp.term} <span className="text-[10px] font-normal text-[var(--muted)]">Σ({imp.minterms.join(",")})</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <label className="mt-3 block max-w-[11rem]">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Output LED label</span>
                    <input type="text" className="input py-1 font-mono text-xs" value={outName} onChange={(e) => setOutName(e.target.value.slice(0, 12))} />
                  </label>
                </div>

                <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--border-subtle)] pt-3">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      const c = synthesizeBooleanCircuit(minimized, outName.trim() || "F", false);
                      store.openExample(c, `Synthesized ${outName || "F"} = ${minimized.expression} onto the schematic.`);
                      onClose();
                    }}
                  >
                    <Icon name="parts" size={14} /> Synthesize AND-OR Circuit
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      const c = synthesizeBooleanCircuit(minimized, outName.trim() || "F", true);
                      store.openExample(c, `Synthesized universal NAND-only circuit for ${outName || "F"} = ${minimized.expression}.`);
                      onClose();
                    }}
                  >
                    Synthesize NAND-Only
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {toolsTab === "expr" && (
          <div>
            <h2 className="text-base font-extrabold text-[var(--text)]">Boolean Expression → Truth Table → Circuit</h2>
            <p className="text-xs text-[var(--muted)]">
              Type or paste an expression (for example an AI tool&apos;s answer). Accepted: <code className="font-mono">+ | OR</code>, <code className="font-mono">· * &amp; AND</code> or juxtaposition,{" "}
              <code className="font-mono">^ ⊕ XOR</code>, <code className="font-mono">&apos; ~ ! NOT</code>, parentheses and an optional <code className="font-mono">F =</code>.
            </p>
            <input
              type="text"
              className="input mt-3 font-mono text-sm"
              value={exprSrc}
              onChange={(e) => setExprSrc(e.target.value)}
              aria-label="Boolean expression"
              spellCheck={false}
            />
            {"error" in expr ? (
              <p className="mt-2 rounded border border-[var(--err-border)] bg-[var(--err-bg)] px-3 py-2 text-xs font-bold text-[var(--err-text)]">{expr.error}</p>
            ) : expr.vars.length > 6 ? (
              <p className="mt-2 rounded border border-[var(--warn-border)] bg-[var(--warn-bg)] px-3 py-2 text-xs font-bold text-[var(--warn-text)]">At most 6 variables are supported here ({expr.vars.length} used).</p>
            ) : (
              (() => {
                const col = truthColumn(expr.ast, expr.vars);
                const ones = col.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
                const name = expr.lhs ?? "F";
                return (
                  <div className="mt-3 grid gap-4 md:grid-cols-[auto_1fr]">
                    <div className="max-h-[46vh] overflow-auto rounded-md border border-[var(--border)]">
                      <table className="border-collapse font-mono text-xs tabular-nums">
                        <thead>
                          <tr className="bg-[var(--panel-2)]">
                            {expr.vars.map((v) => (
                              <th key={v} className="border-b border-[var(--border)] px-2.5 py-1 font-extrabold text-[var(--text)]">{v}</th>
                            ))}
                            <th className="border-b border-l border-[var(--border)] bg-[var(--accent-soft)] px-2.5 py-1 font-extrabold text-[var(--accent)]">{name}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {col.map((v, r) => (
                            <tr key={r} className="odd:bg-[var(--panel)] even:bg-[var(--panel-2)]/60">
                              {expr.vars.map((_, k) => (
                                <td key={k} className="px-2.5 py-0.5 text-center">{(r >> (expr.vars.length - 1 - k)) & 1}</td>
                              ))}
                              <td className={`border-l border-[var(--border)] px-2.5 py-0.5 text-center font-extrabold ${v ? "text-[var(--wire-high)]" : "text-[var(--muted)]"}`}>{v}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-3.5">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Normalised</span>
                        <p className="mt-1 font-mono text-sm font-extrabold text-[var(--accent)]">{name} = {expr.text}</p>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-widest text-[var(--muted)]">Canonical form</span>
                        <p className="mt-1 font-mono text-xs text-[var(--text)]">{name}({expr.vars.join(", ")}) = Σm({ones.join(", ") || "–"})</p>
                      </div>
                      <div className="flex flex-wrap gap-2 border-t border-[var(--border-subtle)] pt-3">
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => {
                            store.openExample(expressionToCircuit(expr.ast, expr.vars, name), `Built ${name} = ${expr.text} with gates.`);
                            onClose();
                          }}
                        >
                          <Icon name="parts" size={14} /> Build circuit
                        </button>
                        {expr.vars.length >= 2 && expr.vars.length <= 4 && (
                          <button
                            type="button"
                            className="btn"
                            onClick={() => {
                              applyPreset(expr.vars.length as 2 | 3 | 4, ones);
                              setOutName(name);
                              openTools("kmap");
                            }}
                          >
                            <Icon name="grid" size={14} /> Minimise in K-Map
                          </button>
                        )}
                      </div>
                      {expr.vars.length >= 2 && expr.vars.length <= 4 && (
                        <p className="text-[11px] text-[var(--muted)]">The K-map names variables A, B, C, D in the same order as {expr.vars.join(", ")}.</p>
                      )}
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        )}

        {toolsTab === "verilog" && (
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-[var(--text)]">Structural Verilog-2001 Netlist</h2>
                <p className="text-xs text-[var(--muted)]">
                  Synthesizable HDL module generated directly from the active schematic nets and components.
                </p>
              </div>
              <div className="flex gap-1.5">
                <button type="button" className="btn btn-sm" onClick={() => void copy("v", verilog)}>
                  <Icon name="copy" size={13} /> {copied === "v" ? "Copied!" : "Copy Verilog"}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => downloadText(`${circuit.name.replace(/\W+/g, "_").toLowerCase() || "circuit"}.v`, verilog)}
                >
                  <Icon name="download" size={13} /> Download .v
                </button>
              </div>
            </div>
            <pre className="max-h-[54vh] overflow-auto rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-3.5 font-mono text-xs leading-relaxed text-[var(--text)]">
              <code>{verilog}</code>
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}

/* ================================================================== *
 * 2. Keyboard Shortcuts & 4-Valued Logic Reference (`?`)
 * ================================================================== */

function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts and logic reference"
      className="card flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden bg-[var(--panel)] shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--panel-2)] px-4 py-2.5">
        <h2 className="text-sm font-extrabold text-[var(--text)]">Keyboard Shortcuts &amp; 4-Valued Logic Guide</h2>
        <button type="button" className="btn btn-sm" onClick={onClose}>
          <Icon name="close" size={14} /> Close
        </button>
      </div>
      <div className="grid gap-4 overflow-y-auto p-4 sm:grid-cols-2">
        <section>
          <h3 className="mb-2 text-[10px] font-extrabold uppercase tracking-widest text-[var(--muted)]">Schematic Editing</h3>
          <ul className="space-y-1.5 text-xs">
            {[
              ["Ctrl + K", "Quick Command Palette"],
              ["Drag / 2-Click Pin", "Route orthogonal wire"],
              ["Right-Click", "Context menu / quick place"],
              ["R", "Rotate selected part(s) 90°"],
              ["Del / Backspace", "Delete selected parts or wires"],
              ["Ctrl + D", "Duplicate selection"],
              ["Ctrl + C / Ctrl + V", "Copy & paste selection"],
              ["G / U", "Group / unpack subcircuit"],
              ["Arrow Keys", "Nudge selection (Shift = 50px)"],
              ["Space + Drag", "Pan schematic sheet"],
              ["F", "Fit entire circuit in view"],
            ].map(([k, desc]) => (
              <li key={k} className="flex items-center justify-between gap-2 rounded border border-[var(--border-subtle)]/50 bg-[var(--panel-2)] px-2.5 py-1">
                <span className="text-[var(--text)]">{desc}</span>
                <kbd className="kbd">{k}</kbd>
              </li>
            ))}
          </ul>
        </section>

        <div className="space-y-4">
          <section>
            <h3 className="mb-2 text-[10px] font-extrabold uppercase tracking-widest text-[var(--muted)]">Simulation &amp; Probes</h3>
            <ul className="space-y-1.5 text-xs">
              {[
                ["F5", "Run / pause automatic clock"],
                ["F6", "Step one clock transition"],
                ["P", "Probe selected part in analyser"],
                ["Click / Enter", "Toggle Switch or manual Clock"],
                ["Ctrl + Z / Ctrl + Y", "Undo / Redo (100 steps)"],
                ["Ctrl + S", "Save workspace to browser"],
                ["?", "Open this reference sheet"],
              ].map(([k, desc]) => (
                <li key={k} className="flex items-center justify-between gap-2 rounded border border-[var(--border-subtle)]/50 bg-[var(--panel-2)] px-2.5 py-1">
                  <span className="text-[var(--text)]">{desc}</span>
                  <kbd className="kbd">{k}</kbd>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h3 className="mb-2 text-[10px] font-extrabold uppercase tracking-widest text-[var(--muted)]">4-Valued Logic Semantics</h3>
            <div className="space-y-1.5 rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-2.5 text-xs">
              <p><strong className="font-mono text-[var(--wire-high)]">1 (High)</strong> — Solid bold emerald line. Dominant in OR (`1 | X = 1`).</p>
              <p><strong className="font-mono text-[var(--wire-low)]">0 (Low)</strong> — Solid slate line. Dominant in AND (`0 & X = 0`).</p>
              <p><strong className="font-mono text-[var(--wire-x)]">X (Unknown)</strong> — Dashed orange line + `X` tag. Produced by unconnected inputs or bus contention.</p>
              <p><strong className="font-mono text-[var(--wire-z)]">Z (Hi-Z)</strong> — Dotted violet line + `Z` tag. Released tri-state driver.</p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

/* ================================================================== *
 * 3. Quick Command Palette (`Ctrl+K`)
 * ================================================================== */

function CommandDialog({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const store = useLabStore.getState();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const items = useMemo(() => {
    const term = q.trim().toLowerCase();
    const all: { id: string; group: string; title: string; detail: string; part?: (typeof COMPONENT_LIST)[number]; run: () => void }[] = [
      { id: "tool-truth", group: "Tools", title: "Open Circuit Truth Table Analyzer", detail: "Sweep all switches and inspect outputs", run: () => store.openTools("truth") },
      { id: "tool-kmap", group: "Tools", title: "Open K-Map & Boolean Synthesizer", detail: "Minimize 2–4 var functions (with don't-cares) and generate gates", run: () => store.openTools("kmap") },
      { id: "tool-expr", group: "Tools", title: "Boolean expression → truth table → circuit", detail: "Verify an AI tool's answer or build gates from an equation", run: () => store.openTools("expr") },
      {
        id: "tool-syllabus",
        group: "Tools",
        title: "Open syllabus, term plan & lab journal",
        detail: "FY B.Tech IT Digital Electronics Laboratory (Regulations 2026)",
        run: () => {
          window.location.href = "/labs";
        },
      },
      { id: "tool-verilog", group: "Tools", title: "Export / View Structural Verilog (.v)", detail: "Synthesizable Verilog-2001 netlist", run: () => store.openTools("verilog") },
      {
        id: "tool-svg",
        group: "Tools",
        title: "Download Vector Schematic (.svg)",
        detail: "Crisp scalable diagram for reports",
        run: () => {
          const c = useLabStore.getState().circuit;
          downloadText(`${c.name.replace(/\W+/g, "-").toLowerCase() || "circuit"}.svg`, circuitToSvg(c), "image/svg+xml");
          onClose();
        },
      },
      {
        id: "act-theme",
        group: "View",
        title: "Toggle Light / Dark Theme",
        detail: "Switch colour scheme",
        run: () => {
          const cur = useLabStore.getState().theme;
          store.setTheme(cur === "light" ? "dark" : "light");
          onClose();
        },
      },
      {
        id: "act-hc",
        group: "View",
        title: "Toggle High-Contrast Mode",
        detail: "Crisp AAA laboratory contrast",
        run: () => {
          store.setHighContrast(!useLabStore.getState().highContrast);
          onClose();
        },
      },
      ...COMPONENT_LIST.map((def) => ({
        id: `part-${def.type}`,
        group: "Place Component",
        title: `Place ${def.name}`,
        detail: def.blurb,
        part: def,
        run: () => {
          store.addComponent(def.type);
          onClose();
        },
      })),
      ...LABS.map((lab) => ({
        id: `lab-${lab.id}`,
        group: "Guided Labs",
        title: labTitle(lab),
        detail: `${lab.track === "de2026" ? "DE Lab (FY IT 2026)" : "COA Lab"} · ${lab.moduleName} · ${lab.minutes} min`,
        run: () => {
          store.startLab(lab.id);
          onClose();
        },
      })),
      ...EXAMPLES.map((ex) => ({
        id: `ex-${ex.id}`,
        group: "Reference Circuits",
        title: `Example: ${ex.name}`,
        detail: `${ex.group} — ${ex.description}`,
        run: () => {
          store.openExample(ex.build());
          onClose();
        },
      })),
    ];

    if (!term) return all.slice(0, 24);
    return all.filter((x) => x.title.toLowerCase().includes(term) || x.detail.toLowerCase().includes(term) || x.group.toLowerCase().includes(term)).slice(0, 30);
  }, [q, store, onClose]);

  useEffect(() => {
    setIdx(0);
  }, [q]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="card flex max-h-[76vh] w-full max-w-xl flex-col overflow-hidden bg-[var(--panel)] shadow-2xl"
    >
      <div className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-2.5">
        <Icon name="search" className="text-[var(--muted)]" />
        <input
          ref={inputRef}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIdx((i) => Math.min(items.length - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setIdx((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter" && items[idx]) {
              e.preventDefault();
              items[idx].run();
            }
          }}
          placeholder="Jump to a lab, place a component, load an example, or run a tool…"
          className="w-full bg-transparent text-sm font-semibold text-[var(--text)] outline-none placeholder:text-[var(--muted)]"
        />
        <kbd className="kbd">Esc</kbd>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto p-1.5" role="listbox">
        {items.map((item, i) => (
          <li key={item.id}>
            <button
              type="button"
              role="option"
              aria-selected={i === idx}
              onMouseEnter={() => setIdx(i)}
              onClick={item.run}
              className={`flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left transition ${
                i === idx ? "bg-[var(--hover)] ring-1 ring-[var(--accent)]" : ""
              }`}
            >
              {item.part ? (
                <PartGlyph def={item.part} />
              ) : (
                <span className="badge shrink-0 uppercase">{item.group}</span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-bold text-[var(--text)]">{item.title}</span>
                <span className="block truncate text-[11px] text-[var(--muted)]">{item.detail}</span>
              </span>
            </button>
          </li>
        ))}
        {!items.length && <li className="p-4 text-center text-xs text-[var(--muted)]">No matching commands for “{q}”.</li>}
      </ul>
    </div>
  );
}
