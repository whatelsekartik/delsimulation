"use client";

/**
 * CurriculumView — the syllabus page.
 *
 * DE track: course card exactly as in the FY B.Tech IT syllabus booklet
 * (program, credits, teaching scheme, evaluation, objectives, outcomes,
 * guidelines), the 16 assignments in booklet order with CO mapping, ICs and
 * live status, a faculty term-plan selector (any 12 of 16) and a lab-journal
 * export. COA track: the module grid.
 */
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import Icon, { IconButton } from "@/components/editor/Icon";
import { buildJournal } from "@/lib/journal";
import { checkpointCount, DE_COURSE, labCode, labsForTrack, modulesForTrack, TRACKS, type Lab } from "@/lib/labs";
import { restoreWorkspace, safeStorage, STORAGE_KEY, useLabStore } from "@/lib/store";

const head = "text-[10px] font-extrabold uppercase tracking-[0.16em] text-[var(--muted)]";

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export default function CurriculumView() {
  const completed = useLabStore((s) => s.completedSteps);
  const theme = useLabStore((s) => s.theme);
  const highContrast = useLabStore((s) => s.highContrast);
  const track = useLabStore((s) => s.track);
  const termPlan = useLabStore((s) => s.termPlan);
  const store = useLabStore.getState();

  const [query, setQuery] = useState("");
  const [planning, setPlanning] = useState(false);
  const [student, setStudent] = useState("");

  useEffect(() => {
    const raw = safeStorage.get(STORAGE_KEY);
    if (raw) restoreWorkspace(raw);
  }, []);

  const labs = useMemo(() => labsForTrack(track).sort((a, b) => a.index - b.index), [track]);
  const counted = useMemo(() => (track === "de2026" ? labs.filter((l) => termPlan.includes(l.id)) : labs), [labs, termPlan, track]);
  const progress = (l: Lab) => {
    const total = checkpointCount(l);
    return { total, got: Math.min(total, (completed[l.id] ?? []).length) };
  };
  const totals = counted.reduce(
    (acc, l) => {
      const p = progress(l);
      return { got: acc.got + p.got, total: acc.total + p.total, labsDone: acc.labsDone + (p.got >= p.total ? 1 : 0) };
    },
    { got: 0, total: 0, labsDone: 0 },
  );
  const pct = totals.total ? Math.round((totals.got / totals.total) * 100) : 0;
  const visible = labs.filter((l) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return [l.title, l.objective, l.moduleName, ...(l.ics ?? []), ...l.inputs, ...l.outputs].some((s) => s.toLowerCase().includes(q)) || String(l.index) === q;
  });

  const exportJournal = () => {
    const s = useLabStore.getState();
    const info = TRACKS.find((t) => t.id === track)!;
    download(`${track === "de2026" ? "de-lab" : "coa-lab"}-journal.md`, buildJournal(counted, s, { student: student.trim() || undefined, trackName: info.name, isDE: track === "de2026" }));
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--panel)] px-4 py-2.5">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3">
          <Link href="/" className="flex items-center gap-2 text-sm font-extrabold tracking-tight text-[var(--text)]">
            <span aria-hidden className="grid h-7 w-7 place-items-center rounded bg-[var(--accent)] text-[var(--accent-ink)]">
              <Icon name="wave" size={15} />
            </span>
            LogicLab
          </Link>
          <div className="flex rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-0.5" role="group" aria-label="Curriculum">
            {TRACKS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => store.setTrack(t.id)}
                aria-pressed={track === t.id}
                className={`rounded px-2.5 py-1 text-xs font-extrabold ${track === t.id ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "text-[var(--muted)] hover:text-[var(--text)]"}`}
              >
                {t.short}
              </button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <IconButton icon={theme === "dark" ? "sun" : "moon"} label={theme === "dark" ? "Light theme" : "Dark theme"} onClick={() => store.setTheme(theme === "dark" ? "light" : "dark")} />
            <IconButton icon="contrast" label="High-contrast mode" active={highContrast} onClick={() => store.setHighContrast(!highContrast)} />
            <Link href="/" className="btn btn-sm btn-primary">
              Open Studio →
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-7 sm:px-6">
        {track === "de2026" ? (
          <section className="card mb-6 p-5">
            <p className={`${head} text-[var(--accent)]`}>{DE_COURSE.booklet}</p>
            <h1 className="mt-1 text-2xl font-black tracking-tight sm:text-3xl">{DE_COURSE.course}</h1>
            <p className="mt-0.5 text-sm font-semibold text-[var(--muted)]">Program: {DE_COURSE.program}</p>

            <div className="mt-4 grid gap-3 md:grid-cols-3">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-3">
                <p className={head}>Teaching scheme (hrs/week)</p>
                <table className="mt-1.5 w-full text-center font-mono text-xs tabular-nums">
                  <thead>
                    <tr className="text-[var(--muted)]">
                      <th className="font-bold">Credits</th>
                      <th className="font-bold">Lecture</th>
                      <th className="font-bold">Practical</th>
                      <th className="font-bold">Tutorial</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="text-sm font-extrabold">
                      <td>{DE_COURSE.credits}</td>
                      <td>{DE_COURSE.scheme.lecture}</td>
                      <td>{DE_COURSE.scheme.practical}</td>
                      <td>{DE_COURSE.scheme.tutorial}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-3">
                <p className={head}>Evaluation scheme &amp; marks</p>
                <table className="mt-1.5 w-full text-center font-mono text-xs tabular-nums">
                  <thead>
                    <tr className="text-[var(--muted)]">
                      <th className="font-bold">TW</th>
                      <th className="font-bold">OR</th>
                      <th className="font-bold">PR</th>
                      <th className="font-bold">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="text-sm font-extrabold">
                      <td>{DE_COURSE.evaluation.tw}</td>
                      <td>{DE_COURSE.evaluation.or}</td>
                      <td>{DE_COURSE.evaluation.pr}</td>
                      <td>{DE_COURSE.evaluation.total}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-3">
                <div className="flex items-baseline justify-between">
                  <p className={head}>Term progress</p>
                  <span className="font-mono text-sm font-black text-[var(--accent)]">{pct}%</span>
                </div>
                <div className="mt-2 h-2.5 overflow-hidden rounded border border-[var(--border-subtle)] bg-[var(--panel)]">
                  <div className="h-full bg-[var(--wire-high)] transition-[width]" style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1.5 font-mono text-[11px] font-semibold text-[var(--muted)] tabular-nums">
                  {totals.labsDone}/{counted.length} assignments complete · {totals.got}/{totals.total} checkpoints
                </p>
              </div>
            </div>

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div>
                <p className={head}>Prior knowledge</p>
                <p className="mt-1 text-sm">{DE_COURSE.prior}</p>
                <p className={`${head} mt-3`}>Course objectives</p>
                <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-sm">
                  {DE_COURSE.objectives.map((o) => (
                    <li key={o}>{o}</li>
                  ))}
                </ol>
                <p className={`${head} mt-3`}>Course outcomes — after learning the course, students will be able to:</p>
                <ul className="mt-1 space-y-1 text-sm">
                  {DE_COURSE.outcomes.map((o) => (
                    <li key={o.id} className="flex gap-2">
                      <span className="badge shrink-0 font-mono">{o.id}</span>
                      <span>{o.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className={head}>Guidelines</p>
                <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm leading-relaxed">
                  {DE_COURSE.guidelines.map((g) => (
                    <li key={g}>{g}</li>
                  ))}
                </ol>
                <p className="mt-2 text-xs text-[var(--muted)]">
                  In this lab each assignment shows its <strong>connection to microprocessors / CPU</strong> (guideline 4), and the term plan below implements guideline 2.
                </p>
              </div>
            </div>
          </section>
        ) : (
          <section className="card mb-6 p-5">
            <p className={`${head} text-[var(--accent)]`}>Structured laboratory curriculum</p>
            <h1 className="mt-1 text-2xl font-black tracking-tight sm:text-3xl">Logic Design &amp; Computer Organisation Virtual Lab</h1>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[var(--muted)]">
              18 auto-graded experiments from truth tables to ALUs, caches and a pipelined CPU. Progress: {totals.got}/{totals.total} checkpoints ({pct}%).
            </p>
          </section>
        )}

        <section className="card mb-6 flex flex-wrap items-center gap-2 p-3">
          <div className="relative min-w-[220px] flex-1">
            <Icon name="search" size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by number, topic or IC (e.g. 74138, Gray, counter)…" aria-label="Search assignments" className="input pl-8" />
          </div>
          {track === "de2026" && (
            <button type="button" className={`btn btn-sm ${planning ? "btn-active" : ""}`} onClick={() => setPlanning(!planning)} aria-pressed={planning}>
              <Icon name="sliders" size={13} /> Faculty: term plan ({termPlan.length} selected)
            </button>
          )}
          <input type="text" value={student} onChange={(e) => setStudent(e.target.value)} placeholder="Student name / roll no. (for journal)" aria-label="Student name" className="input w-60" />
          <button type="button" className="btn btn-sm btn-primary" onClick={exportJournal}>
            <Icon name="download" size={13} /> Download lab journal
          </button>
        </section>

        {track === "de2026" && planning && (
          <section className="mb-4 rounded-lg border border-[var(--warn-border)] bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn-text)]">
            <p className="font-bold">
              Term plan: {termPlan.length} of 16 assignments selected. The syllabus asks for any 12; {termPlan.length === 12 ? "this plan is complete." : termPlan.length > 12 ? `${termPlan.length - 12} more than required.` : `select ${12 - termPlan.length} more.`}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button type="button" className="btn btn-sm" onClick={() => store.setTermPlan(labs.map((l) => l.id))}>Select all 16</button>
              <button type="button" className="btn btn-sm" onClick={() => store.setTermPlan(labs.filter((l) => l.index <= 12).map((l) => l.id))}>Assignments 1–12</button>
              <button type="button" className="btn btn-sm" onClick={() => store.setTermPlan([])}>Clear</button>
            </div>
            <p className="mt-2 text-xs">Unselected assignments stay available but are marked “not in term plan” and excluded from progress and the journal. The plan is saved in this browser.</p>
          </section>
        )}

        {track === "de2026" ? (
          <section className="card overflow-hidden">
            <div className="border-b border-[var(--border)] bg-[var(--panel-2)] px-4 py-2.5">
              <h2 className="text-base font-black">Detailed syllabus — suggested list of assignments</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] text-left text-[11px] uppercase tracking-wider text-[var(--muted)]">
                    {planning && <th className="px-3 py-2">Plan</th>}
                    <th className="px-3 py-2">No.</th>
                    <th className="px-3 py-2">Assignment</th>
                    <th className="px-3 py-2">CO</th>
                    <th className="px-3 py-2">ICs</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {visible.map((lab) => {
                    const p = progress(lab);
                    const done = p.got >= p.total;
                    const inPlan = termPlan.includes(lab.id);
                    return (
                      <tr key={lab.id} className={`border-b border-[var(--border-subtle)]/50 align-top ${inPlan ? "" : "opacity-55"}`}>
                        {planning && (
                          <td className="px-3 py-2.5">
                            <input type="checkbox" checked={inPlan} onChange={() => store.toggleTermPlan(lab.id)} aria-label={`Include assignment ${lab.index} in the term plan`} className="h-4 w-4 accent-[var(--accent)]" />
                          </td>
                        )}
                        <td className="px-3 py-2.5 font-mono text-base font-black text-[var(--accent)]">{lab.index}</td>
                        <td className="px-3 py-2.5">
                          <p className="font-bold">{lab.title}</p>
                          <p className="mt-0.5 text-xs text-[var(--muted)]">{lab.objective}</p>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs font-bold">{lab.outcomes?.join(", ")}</td>
                        <td className="max-w-[16rem] px-3 py-2.5 text-xs text-[var(--muted)]">{lab.ics?.join(", ")}</td>
                        <td className="px-3 py-2.5">
                          <span className={`badge whitespace-nowrap font-mono ${done ? "border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]" : ""}`}>
                            {done ? "✓ Done" : `${p.got}/${p.total}`}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <Link href={`/?lab=${lab.id}`} className="btn btn-sm btn-primary whitespace-nowrap">
                            <Icon name="play" size={12} /> {done ? "Review" : "Start"}
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          <div className="space-y-7">
            {modulesForTrack("coa").map((m) => {
              const mlabs = visible.filter((l) => l.module === m.id);
              if (!mlabs.length) return null;
              return (
                <section key={m.id}>
                  <div className="mb-3 border-b-2 border-[var(--border)] pb-2">
                    <span className="font-mono text-xs font-extrabold uppercase tracking-wider text-[var(--accent)]">Module {m.id}</span>
                    <h2 className="text-xl font-black">{m.name}</h2>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    {mlabs.map((lab) => {
                      const p = progress(lab);
                      const done = p.got >= p.total;
                      return (
                        <article key={lab.id} className={`card flex flex-col justify-between p-4 ${done ? "border-[var(--ok-border)]" : ""}`}>
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="text-sm font-extrabold">
                                <span className="font-mono text-[var(--accent)]">{labCode(lab)}.</span> {lab.title}
                              </h3>
                              <span className={`badge shrink-0 font-mono ${done ? "border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]" : ""}`}>{done ? "✓ Passed" : `${p.got}/${p.total}`}</span>
                            </div>
                            <p className="mt-2 text-xs leading-relaxed text-[var(--muted)]">{lab.objective}</p>
                          </div>
                          <div className="mt-3 flex gap-2">
                            <Link href={`/?lab=${lab.id}`} className="btn btn-sm btn-primary">
                              <Icon name="play" size={12} /> {done ? "Review" : "Start"}
                            </Link>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
