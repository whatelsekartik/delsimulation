/**
 * journal.ts — lab-journal (record book) generator.
 *
 * Produces the classic practical-record layout — aim, apparatus, theory,
 * procedure, observations, conclusion, viva — filled in with the student's
 * own checkpoint results, hand-recorded observation tables and quiz answers.
 * Nothing is invented: unattempted parts are marked as such.
 */
import type { GradeResult } from "./grading";
import { checkpointCount, DE_COURSE, labTitle, type Lab } from "./labs";

export interface JournalState {
  checkResults: Record<string, GradeResult>;
  quizAnswers: Record<string, number>;
  completedSteps: Record<string, number[]>;
  worksheets: Record<string, (number | null)[][]>;
}

const pad = (v: number, n: number) => v.toString(2).padStart(n, "0");

export function journalEntry(lab: Lab, st: JournalState, circuit?: { parts: number; wires: number }): string {
  const done = st.completedSteps[lab.id] ?? [];
  const total = checkpointCount(lab);
  const lines: string[] = [
    `## ${labTitle(lab)}`,
    "",
    `**Aim:** ${lab.objective}`,
    "",
  ];
  if (lab.ics?.length) lines.push(`**Apparatus / ICs:** ${lab.ics.join(", ")}${lab.track === "de2026" ? ", digital trainer kit, connecting wires" : ""}`, "");
  if (lab.outcomes?.length) lines.push(`**Course outcome(s):** ${lab.outcomes.join(", ")}`, "");
  if (circuit) lines.push(`**Circuit:** ${circuit.parts} parts, ${circuit.wires} wires`, "");
  lines.push("### Theory", lab.theory, "", "### Procedure");
  lab.steps.forEach((s, i) => lines.push(`${i + 1}. **${s.title}** — ${s.body}`));
  lines.push("", "### Observations");

  lab.steps.forEach((step, i) => {
    if (step.check) {
      const r = st.checkResults[`${lab.id}:${i}`];
      lines.push("", `#### ${step.checkTitle ?? step.title}`, r ? `Result: **${r.passed ? "PASSED" : "NOT PASSED"}** — ${r.score}/${r.total} assertions` : "Result: not run");
      if (r) {
        lines.push("", "| Step | Expected | Observed | OK |", "|---|---|---|---|");
        for (const row of r.results) if (row.expected) lines.push(`| ${row.label} | ${row.expected} | ${row.actual ?? ""} | ${row.ok ? "✓" : "✗"} |`);
      }
    }
    if (step.worksheet) {
      const ws = step.worksheet;
      const grid = st.worksheets[`${lab.id}:${i}`];
      lines.push("", `#### Observation table (recorded manually)${done.includes(i) ? " — verified ✓" : ""}`);
      lines.push("", `| ${[...ws.inputs, ...ws.outputs].join(" | ")} |`, `|${[...ws.inputs, ...ws.outputs].map(() => "---").join("|")}|`);
      ws.rows.forEach((_row, r) => {
        const ins = pad(r, ws.inputs.length).split("");
        const obs = ws.outputs.map((_, c) => {
          const v = grid?.[r]?.[c];
          return v === null || v === undefined ? " " : String(v);
        });
        lines.push(`| ${[...ins, ...obs].join(" | ")} |`);
      });
    }
    if (step.exprCheck) lines.push("", `#### Expression verification — ${done.includes(i) ? "all expressions verified ✓" : "not completed"}`);
  });

  lines.push(
    "",
    "### Conclusion",
    done.length >= total && total > 0
      ? `All ${total} checkpoint(s) were verified by exhaustive simulation; the circuit meets the specification.`
      : `${done.length} of ${total} checkpoint(s) verified so far.`,
  );
  if (lab.cpuLink) lines.push("", "### Connection to microprocessors / CPU", lab.cpuLink);
  lines.push("", "### Viva / post-lab questions");
  lab.quiz.forEach((q, i) => {
    const a = st.quizAnswers[`${lab.id}:${i}`];
    lines.push(`${i + 1}. ${q.q}`, a === undefined ? "   - *Not answered*" : `   - Answer: ${q.options[a]} ${a === q.answer ? "(correct)" : `(incorrect — correct: ${q.options[q.answer]})`}`);
  });
  return lines.join("\n");
}

export function buildJournal(labs: Lab[], st: JournalState, opts: { student?: string; trackName: string; isDE: boolean }): string {
  const head: string[] = [`# ${opts.trackName} — Laboratory Journal`, ""];
  if (opts.isDE) {
    head.push(
      `**Program:** ${DE_COURSE.program}  `,
      `**Course:** ${DE_COURSE.course} (${DE_COURSE.credits} credits, practical ${DE_COURSE.scheme.practical} hrs/week)  `,
      `**Evaluation:** TW ${DE_COURSE.evaluation.tw} · PR ${DE_COURSE.evaluation.pr} · Total ${DE_COURSE.evaluation.total}  `,
      `**Syllabus:** ${DE_COURSE.booklet}  `,
    );
  }
  if (opts.student) head.push(`**Student:** ${opts.student}  `);
  head.push(`**Generated:** ${new Date().toLocaleString()}`, "", "### Index", "", "| No. | Assignment | Checkpoints | Status |", "|---|---|---|---|");
  for (const lab of labs) {
    const total = checkpointCount(lab);
    const got = Math.min(total, (st.completedSteps[lab.id] ?? []).length);
    head.push(`| ${lab.index} | ${lab.title} | ${got}/${total} | ${got >= total && total > 0 ? "Completed" : got ? "In progress" : "Not started"} |`);
  }
  return [...head, "", ...labs.map((l) => journalEntry(l, st) + "\n\n---\n")].join("\n");
}
