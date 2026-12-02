"use client";

/**
 * LabPanel — the guided experiment: specification, theory, apparatus,
 * steps gated by automatic checkpoints, AI-expression verification, manual
 * observation tables (trainer kit), CPU connection, viva and journal export.
 */
import { useMemo, useState } from "react";
import { addExpressionToCircuit, parseExpression, truthColumn } from "@/lib/boolexpr";
import { getExample } from "@/lib/examples";
import { readLabelled } from "@/lib/grading";
import { journalEntry } from "@/lib/journal";
import {
  checkpointCount,
  getLab,
  isGatedStep,
  labCode,
  labTitle,
  labsForTrack,
  modulesForTrack,
  TRACKS,
  type ExprCheckSpec,
  type Lab,
  type TrackId,
  type WorksheetSpec,
} from "@/lib/labs";
import { simulate } from "@/lib/simulate";
import { getSolution } from "@/lib/solutions";
import { useLabStore } from "@/lib/store";
import Icon from "./Icon";

const head = "text-[10px] font-extrabold uppercase tracking-[0.14em] text-[var(--muted)]";

function postProgress(labId: string, stepIndex: number, score = 1, total = 1) {
  const { deviceKey } = useLabStore.getState();
  fetch("/api/progress", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ deviceKey, labId, stepIndex, passed: true, score, total }),
  }).catch(() => undefined); // local progress is kept even when offline
}

function TrackSwitch() {
  const track = useLabStore((s) => s.track);
  const setTrack = useLabStore((s) => s.setTrack);
  return (
    <div className="flex rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-0.5" role="group" aria-label="Curriculum">
      {TRACKS.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => setTrack(t.id)}
          aria-pressed={track === t.id}
          className={`flex-1 rounded px-2 py-1 text-[11px] font-extrabold transition ${track === t.id ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "text-[var(--muted)] hover:text-[var(--text)]"}`}
        >
          {t.id === "de2026" ? "DE Lab (FY IT)" : "COA Lab"}
        </button>
      ))}
    </div>
  );
}

function LabPicker() {
  const track = useLabStore((s) => s.track);
  const completed = useLabStore((s) => s.completedSteps);
  const termPlan = useLabStore((s) => s.termPlan);
  const startLab = useLabStore((s) => s.startLab);
  const info = TRACKS.find((t) => t.id === track)!;
  return (
    <div className="h-full overflow-y-auto p-3.5">
      <TrackSwitch />
      <p className={`${head} mt-3`}>Free-play sandbox</p>
      <h2 className="mt-0.5 text-base font-extrabold text-[var(--text)]">{info.name}</h2>
      <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">{info.blurb} Pick one for a labelled scaffold, step-by-step guidance and automatic grading.</p>
      {modulesForTrack(track).map((m) => (
        <section key={m.id} className="mt-3.5">
          <h3 className={head}>{track === "coa" ? `Module ${m.id} · ${m.name}` : m.name}</h3>
          <ul className="mt-1.5 space-y-1.5">
            {labsForTrack(track)
              .filter((l) => l.module === m.id)
              .sort((a, b) => a.index - b.index)
              .map((l) => {
                const total = checkpointCount(l);
                const done = Math.min(total, (completed[l.id] ?? []).length);
                const complete = done >= total && total > 0;
                const planned = track !== "de2026" || termPlan.includes(l.id);
                return (
                  <li key={l.id}>
                    <button
                      type="button"
                      className={`flex w-full items-center gap-2 rounded-md border px-2.5 py-1.5 text-left transition hover:border-[var(--accent)] ${
                        complete ? "border-[var(--ok-border)] bg-[var(--ok-bg)]" : "border-[var(--border)] bg-[var(--panel-2)]"
                      } ${planned ? "" : "opacity-55"}`}
                      onClick={() => startLab(l.id)}
                    >
                      <span className="grid h-7 w-8 shrink-0 place-items-center rounded border border-[var(--border-subtle)] bg-[var(--panel)] font-mono text-[11px] font-extrabold text-[var(--accent)]">
                        {labCode(l)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-bold text-[var(--text)]">{l.title}</span>
                        <span className="block text-[11px] text-[var(--muted)]">
                          {l.difficulty} · {l.minutes} min{planned ? "" : " · not in term plan"}
                        </span>
                      </span>
                      <span className={`shrink-0 font-mono text-[11px] font-extrabold tabular-nums ${complete ? "text-[var(--ok-text)]" : "text-[var(--muted)]"}`}>
                        {done}/{total}
                      </span>
                    </button>
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/* ---------------- AI prompt ---------------- */

function AiPromptBox({ prompt }: { prompt: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2.5 rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-2">
      <p className={head}>Prompt for your AI tool</p>
      <p className="mt-1 whitespace-pre-line font-mono text-[11px] leading-snug text-[var(--text)]">{prompt}</p>
      <button
        type="button"
        className="btn btn-sm mt-2"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(prompt);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          } catch {
            setCopied(false);
          }
        }}
      >
        <Icon name="copy" size={13} /> {copied ? "Copied" : "Copy prompt"}
      </button>
    </div>
  );
}

/* ---------------- Expression verifier ---------------- */

function ExprCheckBox({ lab, index, spec, done }: { lab: Lab; index: number; spec: ExprCheckSpec; done: boolean }) {
  const answers = useLabStore((s) => s.exprAnswers);
  const store = useLabStore.getState();
  const [buildMsg, setBuildMsg] = useState("");

  const status = spec.targets.map((t) => {
    const src = answers[`${lab.id}:${index}:${t.name}`] ?? "";
    if (!src.trim()) return { t, src, state: "empty" as const, msg: "" };
    const p = parseExpression(src);
    if ("error" in p) return { t, src, state: "error" as const, msg: p.error };
    const unknown = p.vars.filter((v) => !spec.inputs.includes(v));
    if (unknown.length) return { t, src, state: "error" as const, msg: `Unknown variable ${unknown.join(", ")} — use ${spec.inputs.join(", ")}` };
    const col = truthColumn(p.ast, spec.inputs);
    const bad = col.map((v, r) => (v === t.rows[r] ? -1 : r)).filter((r) => r >= 0);
    return {
      t,
      src,
      state: bad.length ? ("wrong" as const) : ("ok" as const),
      msg: bad.length
        ? `Wrong on ${bad.length} row(s): ${bad
            .slice(0, 4)
            .map((r) => spec.inputs.map((n, k) => `${n}=${(r >> (spec.inputs.length - 1 - k)) & 1}`).join(" "))
            .join("; ")}${bad.length > 4 ? "…" : ""}`
        : `Equivalent to the specification on all ${col.length} rows (${p.text})`,
      ast: p.ast,
    };
  });
  const allOk = status.every((s) => s.state === "ok");

  return (
    <div className="mt-2.5 space-y-2">
      {status.map((s) => (
        <div key={s.t.name} className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-2">
          <label className="block">
            <span className="mb-1 flex items-center justify-between">
              <span className="font-mono text-xs font-extrabold text-[var(--text)]">{s.t.name} =</span>
              <span
                className={`badge font-mono ${
                  s.state === "ok"
                    ? "border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]"
                    : s.state === "wrong" || s.state === "error"
                      ? "border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-text)]"
                      : ""
                }`}
              >
                {s.state === "ok" ? "VERIFIED" : s.state === "wrong" ? "WRONG" : s.state === "error" ? "SYNTAX" : "EMPTY"}
              </span>
            </span>
            <input
              type="text"
              className="input font-mono text-xs"
              value={s.src}
              placeholder={`paste the AI's ${s.t.name} expression, e.g. A^B^C`}
              onChange={(e) => store.setExprAnswer(`${lab.id}:${index}:${s.t.name}`, e.target.value)}
              spellCheck={false}
            />
          </label>
          {s.msg && <p className={`mt-1 text-[11px] leading-snug ${s.state === "ok" ? "text-[var(--ok-text)]" : "text-[var(--err-text)]"}`}>{s.msg}</p>}
          {s.state === "ok" && "ast" in s && s.ast && (
            <button
              type="button"
              className="btn btn-sm mt-1.5"
              onClick={() => {
                const res = addExpressionToCircuit(useLabStore.getState().circuit, s.ast!, s.t.name);
                if ("error" in res) setBuildMsg(res.error);
                else {
                  store.commit(res.circuit);
                  setBuildMsg(`${s.t.name} wired onto the canvas.`);
                }
              }}
            >
              <Icon name="parts" size={13} /> Build on canvas
            </button>
          )}
        </div>
      ))}
      {buildMsg && <p className="text-[11px] font-semibold text-[var(--muted)]">{buildMsg}</p>}
      <button
        type="button"
        className="btn btn-sm btn-primary"
        disabled={!allOk || done}
        onClick={() => {
          store.markStep(lab.id, index);
          store.setStatus("All expressions verified against the specification.");
          postProgress(lab.id, index);
        }}
      >
        <Icon name="check" size={13} /> {done ? "Expressions verified" : allOk ? "Record verification" : "Verify all four to continue"}
      </button>
    </div>
  );
}

/* ---------------- Manual observation table ---------------- */

function WorksheetBox({ lab, index, spec, done }: { lab: Lab; index: number; spec: WorksheetSpec; done: boolean }) {
  const key = `${lab.id}:${index}`;
  const grid = useLabStore((s) => s.worksheets[key]);
  const store = useLabStore.getState();
  const [checked, setChecked] = useState<null | { wrong: number; blank: number }>(null);
  const [sim, setSim] = useState<number[][] | null>(null);
  const n = spec.inputs.length;
  const cell = (r: number, c: number) => grid?.[r]?.[c] ?? null;

  const compareWithCircuit = () => {
    const circuit = useLabStore.getState().circuit;
    const rows: number[][] = [];
    for (let r = 0; r < spec.rows.length; r++) {
      const states: Record<string, unknown> = {};
      spec.inputs.forEach((name, k) => {
        const sw = circuit.components.find((c) => c.type === "switch" && String(c.params.label ?? "").toUpperCase() === name.toUpperCase());
        if (sw) states[sw.id] = { value: (r >> (n - 1 - k)) & 1 };
      });
      const res = simulate(circuit, { states, tick: -1, skipStaticChecks: true });
      rows.push(spec.outputs.map((o) => {
        const v = readLabelled(circuit, res, o);
        return v && v.length === 1 && (v[0] === 0 || v[0] === 1) ? v[0] : -1;
      }));
    }
    setSim(rows);
  };

  return (
    <div className="mt-2.5">
      <div className="overflow-x-auto rounded-md border border-[var(--border)]">
        <table className="w-full border-collapse font-mono text-[11px] tabular-nums">
          <thead>
            <tr className="bg-[var(--panel-2)]">
              {spec.inputs.map((i) => (
                <th key={i} className="border-b border-[var(--border)] px-1.5 py-1 font-extrabold text-[var(--muted)]">{i}</th>
              ))}
              {spec.outputs.map((o) => (
                <th key={o} className="border-b border-l border-[var(--border)] bg-[var(--accent-soft)] px-1.5 py-1 font-extrabold text-[var(--accent)]">{o}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {spec.rows.map((exp, r) => (
              <tr key={r} className="odd:bg-[var(--panel)] even:bg-[var(--panel-2)]/60">
                {spec.inputs.map((_, k) => (
                  <td key={k} className="px-1.5 py-0.5 text-center text-[var(--text)]">{(r >> (n - 1 - k)) & 1}</td>
                ))}
                {spec.outputs.map((o, c) => {
                  const v = cell(r, c);
                  const wrong = checked && v !== null && v !== exp[c];
                  const simDiff = sim && v !== null && sim[r][c] !== -1 && sim[r][c] !== v;
                  return (
                    <td key={o} className="border-l border-[var(--border-subtle)] p-0.5 text-center">
                      <button
                        type="button"
                        aria-label={`${o} for row ${r}: ${v === null ? "blank" : v}`}
                        onClick={() => {
                          setChecked(null);
                          store.setWorksheetCell(key, spec.rows.length, spec.outputs.length, r, c, v === null ? 0 : v === 0 ? 1 : null);
                        }}
                        className={`h-6 w-full rounded font-extrabold ${
                          wrong
                            ? "bg-[var(--err-bg)] text-[var(--err-text)] ring-1 ring-[var(--err-border)]"
                            : simDiff
                              ? "bg-[var(--warn-bg)] text-[var(--warn-text)] ring-1 ring-[var(--warn-border)]"
                              : v === null
                                ? "bg-[var(--panel)] text-[var(--muted)] hover:bg-[var(--hover)]"
                                : "bg-[var(--panel)] text-[var(--text)] hover:bg-[var(--hover)]"
                        }`}
                      >
                        {v === null ? "·" : v}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1.5 text-[10.5px] text-[var(--muted)]">Click a cell to cycle · → 0 → 1. Red = differs from the specification, amber = differs from your simulated circuit.</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <button
          type="button"
          className="btn btn-sm btn-primary"
          onClick={() => {
            let wrong = 0;
            let blank = 0;
            spec.rows.forEach((exp, r) =>
              exp.forEach((e, c) => {
                const v = cell(r, c);
                if (v === null) blank++;
                else if (v !== e) wrong++;
              }),
            );
            setChecked({ wrong, blank });
            if (!wrong && !blank && !done) {
              store.markStep(lab.id, index);
              postProgress(lab.id, index);
            }
          }}
        >
          <Icon name="check" size={13} /> Check observations
        </button>
        <button type="button" className="btn btn-sm" onClick={compareWithCircuit}>
          <Icon name="table" size={13} /> Compare with my circuit
        </button>
      </div>
      {checked && (
        <p className={`mt-2 rounded border p-2 text-xs font-bold ${!checked.wrong && !checked.blank ? "border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]" : "border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-text)]"}`}>
          {!checked.wrong && !checked.blank
            ? "✓ All observations match the specification — truth table verified."
            : `${checked.wrong} cell(s) disagree with the specification${checked.blank ? `, ${checked.blank} still blank` : ""}. Re-check those rows on the kit.`}
        </p>
      )}
    </div>
  );
}

/* ---------------- Main panel ---------------- */

export default function LabPanel() {
  const activeLabId = useLabStore((s) => s.activeLabId);
  const activeStep = useLabStore((s) => s.activeStep);
  const completedSteps = useLabStore((s) => s.completedSteps);
  const checkResults = useLabStore((s) => s.checkResults);
  const quizAnswers = useLabStore((s) => s.quizAnswers);
  const termPlan = useLabStore((s) => s.termPlan);
  const store = useLabStore.getState();
  const [hints, setHints] = useState<Record<string, boolean>>({});
  const [theory, setTheory] = useState(true);
  const [confirmAction, setConfirmAction] = useState<null | "reset" | "reveal">(null);

  const lab = activeLabId ? getLab(activeLabId) : undefined;
  const trackLabs = useMemo(() => (lab ? labsForTrack(lab.track as TrackId).sort((a, b) => a.index - b.index) : []), [lab]);
  if (!lab) return <LabPicker />;

  const done = completedSteps[lab.id] ?? [];
  const gatedIdx = lab.steps.map((s, i) => (isGatedStep(s) ? i : -1)).filter((i) => i >= 0);
  const gate = gatedIdx.find((i) => !done.includes(i));
  const index = trackLabs.findIndex((l) => l.id === lab.id);
  const isDE = lab.track === "de2026";
  const planned = !isDE || termPlan.includes(lab.id);

  const runStepCheck = (i: number) => {
    const step = lab.steps[i];
    if (!step.check) return;
    const result = store.runCheck(lab.id, i, step.check);
    if (result.passed) postProgress(lab.id, i, result.score, result.total);
  };

  const executeConfirm = () => {
    if (confirmAction === "reset") store.resetLab();
    else if (confirmAction === "reveal") {
      const c = getSolution(lab.id);
      if (c) store.loadCircuit(c, "Reference solution loaded — run the checkpoints to verify it, then study the wiring.");
    }
    setConfirmAction(null);
  };

  const downloadEntry = () => {
    const s = useLabStore.getState();
    const md = journalEntry(lab, s, { parts: s.circuit.components.length, wires: s.circuit.wires.length });
    const url = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${isDE ? `assignment-${lab.index}` : `lab-${lab.index}`}-journal.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const go = (id: string) => {
    setConfirmAction(null);
    store.startLab(id);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-[var(--border)] bg-[var(--panel-2)] p-3">
        <div className="flex items-center gap-1">
          <button type="button" className="btn btn-sm btn-icon" disabled={index <= 0} onClick={() => go(trackLabs[index - 1].id)} aria-label="Previous" title="Previous">
            <Icon name="left" />
          </button>
          <label className="min-w-0 flex-1">
            <span className="sr-only">Choose an experiment</span>
            <select className="input py-1 text-xs font-bold" value={lab.id} onChange={(e) => go(e.target.value)}>
              {modulesForTrack(lab.track).map((m) => (
                <optgroup key={m.id} label={m.name}>
                  {trackLabs
                    .filter((l) => l.module === m.id)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {labTitle(l)}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
          <button type="button" className="btn btn-sm btn-icon" disabled={index >= trackLabs.length - 1} onClick={() => go(trackLabs[index + 1].id)} aria-label="Next" title="Next">
            <Icon name="right" />
          </button>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="badge font-mono text-[var(--accent)]">{isDE ? `ASSIGNMENT ${lab.index}` : `LAB ${lab.index}`}</span>
          {lab.outcomes?.map((o) => (
            <span key={o} className="badge font-mono">{o}</span>
          ))}
          {!planned && <span className="badge border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn-text)]">not in term plan</span>}
        </div>
        <h2 className="mt-1.5 text-base font-extrabold leading-tight text-[var(--text)]">{lab.title}</h2>
        <div className="mt-1 flex items-center justify-between text-[11px] font-semibold text-[var(--muted)]">
          <span>
            {lab.difficulty} · {lab.minutes} min
          </span>
          <span className="font-mono font-extrabold tabular-nums text-[var(--accent)]">
            {done.length}/{gatedIdx.length} complete
          </span>
        </div>
        <div className="mt-1.5 h-2 overflow-hidden rounded border border-[var(--border-subtle)] bg-[var(--panel)]" role="progressbar" aria-valuenow={done.length} aria-valuemin={0} aria-valuemax={gatedIdx.length} aria-label="Checkpoints passed">
          <div className="h-full bg-[var(--wire-high)] transition-[width]" style={{ width: `${gatedIdx.length ? (done.length / gatedIdx.length) * 100 : 0}%` }} />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3.5">
        <section className="mb-3 rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-2.5">
          <h3 className={head}>Aim</h3>
          <p className="mt-1 text-xs font-semibold leading-relaxed text-[var(--text)]">{lab.objective}</p>
          <h3 className={`${head} mt-2.5`}>Task</h3>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text)]">{lab.task}</p>
          {(lab.inputs.length > 0 || lab.outputs.length > 0) && (
            <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px]">
              <span className="font-bold text-[var(--muted)]">In:</span>
              {lab.inputs.map((inp) => (
                <code key={inp} className="rounded border border-[var(--border-subtle)] bg-[var(--panel)] px-1.5 font-mono font-bold text-[var(--accent)]">{inp}</code>
              ))}
              <span className="ml-1.5 font-bold text-[var(--muted)]">Out:</span>
              {lab.outputs.map((out) => (
                <code key={out} className="rounded border border-[var(--border-subtle)] bg-[var(--panel)] px-1.5 font-mono font-bold text-[var(--wire-high)]">{out}</code>
              ))}
            </div>
          )}
          {lab.ics && lab.ics.length > 0 && (
            <>
              <h3 className={`${head} mt-2.5`}>Apparatus</h3>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--text)]">{lab.ics.join(" · ")}{isDE ? " · digital trainer kit" : ""}</p>
            </>
          )}
          {(lab.tools?.length || lab.id === "boolean-simplification") && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {(lab.tools?.includes("kmap") || lab.id === "boolean-simplification") && (
                <button type="button" className="btn btn-sm" onClick={() => store.openTools("kmap")}><Icon name="grid" size={13} /> K-Map</button>
              )}
              {lab.tools?.includes("expr") && (
                <button type="button" className="btn btn-sm" onClick={() => store.openTools("expr")}><Icon name="code" size={13} /> Expression</button>
              )}
              {lab.tools?.includes("truth") && (
                <button type="button" className="btn btn-sm" onClick={() => store.openTools("truth")}><Icon name="table" size={13} /> Truth table</button>
              )}
            </div>
          )}
          {(lab.id === "instruction-cycle" || lab.id === "pipeline") && (
            <button
              type="button"
              className="btn btn-sm mt-2.5 w-full"
              onClick={() => {
                store.setScene3d(lab.id === "pipeline" ? "pipeline" : "datapath");
                store.setView3d(true);
              }}
            >
              <Icon name="cube" size={14} /> Open 3D {lab.id === "pipeline" ? "Pipeline" : "CPU Datapath"} View
            </button>
          )}
        </section>

        <section className="mb-3">
          <button type="button" className={`${head} flex w-full items-center justify-between py-0.5`} onClick={() => setTheory(!theory)} aria-expanded={theory}>
            <span>Theory</span>
            <Icon name="chevron" size={12} className={theory ? "" : "-rotate-90"} />
          </button>
          {theory && (
            <>
              <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">{lab.theory}</p>
              <p className="mt-1 text-[11px] font-semibold text-[var(--muted)]">Prerequisites: {lab.prerequisites.join(", ")}.</p>
            </>
          )}
        </section>

        <h3 className={`${head} mb-1.5`}>Procedure</h3>
        <ol className="space-y-1.5">
          {lab.steps.map((step, i) => {
            const result = checkResults[`${lab.id}:${i}`];
            const passed = done.includes(i);
            const locked = gate !== undefined && i > gate;
            const open = activeStep === i && !locked;
            const kind = step.check ? "Check" : step.exprCheck ? "Verify" : step.worksheet ? "Record" : null;
            return (
              <li
                key={i}
                className={`rounded-md border bg-[var(--panel-2)] ${open ? "border-[var(--accent)] ring-1 ring-[var(--accent)]" : passed ? "border-[var(--ok-border)]" : "border-[var(--border)]"} ${locked ? "opacity-60" : ""}`}
              >
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-2.5 py-2 text-left"
                  onClick={() => store.setStep(open ? -1 : i)}
                  aria-expanded={open}
                  disabled={locked}
                  title={locked ? "Complete the earlier step to unlock this one" : undefined}
                >
                  <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border text-[10px] font-extrabold ${passed ? "border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]" : "border-[var(--border-subtle)] bg-[var(--panel)] text-[var(--text)]"}`}>
                    {passed ? <Icon name="check" size={12} /> : locked ? <Icon name="lock" size={11} /> : i + 1}
                  </span>
                  <span className="flex-1 text-xs font-bold text-[var(--text)]">{step.title}</span>
                  {kind && !passed && <span className="badge uppercase">{kind}</span>}
                </button>
                {open && (
                  <div className="rounded-b-md border-t border-[var(--border)] bg-[var(--panel)] px-2.5 py-2.5">
                    <p className="whitespace-pre-line text-xs leading-relaxed text-[var(--muted)]">{step.body}</p>
                    {step.aiPrompt && <AiPromptBox prompt={step.aiPrompt} />}
                    {step.exprCheck && <ExprCheckBox lab={lab} index={i} spec={step.exprCheck} done={passed} />}
                    {step.worksheet && <WorksheetBox lab={lab} index={i} spec={step.worksheet} done={passed} />}
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {step.check && (
                        <button type="button" className="btn btn-sm btn-primary" onClick={() => runStepCheck(i)}>
                          <Icon name="play" size={13} /> Run checkpoint
                        </button>
                      )}
                      {step.hint && (
                        <button type="button" className="btn btn-sm" onClick={() => setHints({ ...hints, [`${lab.id}:${i}`]: !hints[`${lab.id}:${i}`] })} aria-expanded={Boolean(hints[`${lab.id}:${i}`])}>
                          <Icon name="bulb" size={13} /> {hints[`${lab.id}:${i}`] ? "Hide hint" : "Hint"}
                        </button>
                      )}
                    </div>
                    {step.hint && hints[`${lab.id}:${i}`] && (
                      <p className="mt-2 rounded border border-[var(--warn-border)] bg-[var(--warn-bg)] p-2 text-[11px] font-medium leading-snug text-[var(--warn-text)]">{step.hint}</p>
                    )}
                    {result && (
                      <div className={`mt-2.5 rounded-md border p-2.5 ${result.passed ? "border-[var(--ok-border)] bg-[var(--ok-bg)]" : "border-[var(--err-border)] bg-[var(--err-bg)]"}`} role="status">
                        <p className={`text-xs font-extrabold ${result.passed ? "text-[var(--ok-text)]" : "text-[var(--err-text)]"}`}>
                          {result.passed ? "✓ Checkpoint passed." : "✗ Not passing yet."} <span className="font-medium">{result.summary}</span>
                        </p>
                        <ul className="mt-1.5 space-y-0.5">
                          {result.results
                            .filter((r) => r.expected)
                            .sort((a, b) => Number(a.ok) - Number(b.ok))
                            .slice(0, 14)
                            .map((r, k) => (
                              <li key={k} className="font-mono text-[10.5px] leading-snug tabular-nums">
                                <span className={`font-extrabold ${r.ok ? "text-[var(--ok-text)]" : "text-[var(--err-text)]"}`}>{r.ok ? "PASS" : "FAIL"}</span>{" "}
                                <span className="font-semibold text-[var(--text)]">{r.label}</span>
                                <span className="text-[var(--muted)]"> — want {r.expected}</span>
                                {!r.ok && r.actual && <span className="font-bold text-[var(--err-text)]">, got {r.actual}</span>}
                              </li>
                            ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>

        {lab.cpuLink && (
          <section className="mt-4 rounded-md border border-[var(--accent)] bg-[var(--accent-soft)] p-2.5">
            <h3 className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[var(--accent)]">
              <Icon name="cube" size={12} /> Connection to microprocessors / CPU
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text)]">{lab.cpuLink}</p>
          </section>
        )}

        {lab.mistakes.length > 0 && (
          <section className="mt-4">
            <h3 className={head}>Common pitfalls</h3>
            <ul className="mt-1 list-disc space-y-1 pl-4 text-[11px] leading-snug text-[var(--muted)]">
              {lab.mistakes.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </section>
        )}

        <section className="mt-4 border-t border-[var(--border)] pt-3">
          <h3 className={head}>Viva questions</h3>
          {lab.quiz.map((q, qi) => {
            const answer = quizAnswers[`${lab.id}:${qi}`];
            return (
              <fieldset key={qi} className="mt-2 rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-2.5">
                <legend className="px-1 text-xs font-bold text-[var(--text)]">
                  {qi + 1}. {q.q}
                </legend>
                <div className="mt-1 grid gap-1">
                  {q.options.map((opt, oi) => {
                    const chosen = answer === oi;
                    const revealed = answer !== undefined;
                    const correct = oi === q.answer;
                    return (
                      <button
                        key={oi}
                        type="button"
                        onClick={() => store.answerQuiz(lab.id, qi, oi)}
                        aria-pressed={chosen}
                        className={`flex items-center gap-1.5 rounded border px-2 py-1.5 text-left text-[11px] font-semibold transition ${
                          revealed && correct
                            ? "border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]"
                            : revealed && chosen
                              ? "border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-text)]"
                              : "border-[var(--border)] bg-[var(--panel)] text-[var(--text)] hover:border-[var(--accent)]"
                        }`}
                      >
                        <span className="font-mono font-bold">{String.fromCharCode(65 + oi)}.</span>
                        <span className="flex-1">{opt}</span>
                        {revealed && correct && <Icon name="check" size={12} />}
                        {revealed && chosen && !correct && <Icon name="close" size={12} />}
                      </button>
                    );
                  })}
                </div>
                {answer !== undefined && <p className="mt-1.5 text-[11px] leading-snug text-[var(--muted)]">{q.why}</p>}
              </fieldset>
            );
          })}
        </section>

        {confirmAction && (
          <div className="mt-4 rounded-md border border-[var(--warn-border)] bg-[var(--warn-bg)] p-2.5 text-xs">
            <p className="font-bold text-[var(--warn-text)]">
              {confirmAction === "reveal" ? "Replace your current circuit with the reference solution?" : "Discard your wiring and restore the starter scaffold?"}
            </p>
            <div className="mt-2 flex gap-1.5">
              <button type="button" className="btn btn-sm btn-primary" onClick={executeConfirm}>Confirm</button>
              <button type="button" className="btn btn-sm" onClick={() => setConfirmAction(null)}>Cancel</button>
            </div>
          </div>
        )}

        <section className="mt-4 flex flex-wrap gap-1.5 border-t border-[var(--border)] pt-3">
          <button type="button" className="btn btn-sm" onClick={downloadEntry}>
            <Icon name="download" size={13} /> Journal entry (.md)
          </button>
          {lab.explorer && (
            <button type="button" className="btn btn-sm" onClick={() => { const c = getExample(lab.explorer!); if (c) store.openExample(c); }}>
              <Icon name="folder" size={13} /> Demo circuit
            </button>
          )}
          <button type="button" className="btn btn-sm" onClick={() => setConfirmAction("reset")}>
            <Icon name="reset" size={13} /> Reset scaffold
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setConfirmAction("reveal")}>
            <Icon name="bulb" size={13} /> Reveal solution
          </button>
          <button type="button" className="btn btn-sm" onClick={store.exitLab}>
            Free sandbox
          </button>
        </section>
      </div>
    </div>
  );
}
