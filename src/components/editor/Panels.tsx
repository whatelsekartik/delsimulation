"use client";

/**
 * Panels.tsx — parts palette (with mini schematic symbols), rich device
 * inspector (including live CPU disassembly, RAM/ROM grids, and cache tables),
 * design-rule checks, and the high-contrast logic analyser.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { CATEGORY_LABEL, COMPONENT_LIST, COMPONENTS, getPins, num, searchComponents, str, type CompDef, type ParamDef } from "@/lib/components";
import { assemble, DEMO_PROGRAM, type CpuState } from "@/lib/cpu";
import { busToString, toNumber, HI, ONE, UNK, ZERO, type Bus } from "@/lib/logic";
import { getLab } from "@/lib/labs";
import { useLabStore } from "@/lib/store";
import Icon, { IconButton, PartGlyph } from "./Icon";

const head = "text-[10px] font-extrabold uppercase tracking-[0.14em] text-[var(--muted)]";

/** Pin name; a leading "!" (active low) is rendered as an overbar, as on datasheets. */
function PinName({ label }: { label: string }) {
  if (!label.startsWith("!")) return <>{label}</>;
  return (
    <span className="overline" title="active low">
      {label.slice(1)}
    </span>
  );
}

const CPU_SAMPLE_PROGRAMS: { label: string; code: string }[] = [
  { label: "SBN Division / Remainder Loop (Default)", code: DEMO_PROGRAM },
  {
    label: "Sum 1 + 2 + 3 + 4 -> OUT (10)",
    code: `; Sum integers 4 down to 1 into M[10]
      LDA 12        ; ACC = 4
loop: ADD 10        ; ACC = ACC + sum
      STA 10        ; sum = ACC
      LDA 12        ; ACC = count
      SBN 11, done  ; count - 1; if < 0 jump done
      STA 12
      JMP loop
done: LDA 10
      OUT
      HLT
ORG 10
      DAT 0         ; running sum
ORG 11
      DAT 1         ; constant 1
ORG 12
      DAT 4         ; counter`,
  },
  {
    label: "Fibonacci Step (5, 8, 13 -> OUT)",
    code: `; Compute next Fibonacci terms and publish 13
      LDA 10        ; 3
      ADD 11        ; + 5 = 8
      STA 12        ; M[12] = 8
      ADD 11        ; 8 + 5 = 13
      OUT
      STA 13
      HLT
ORG 10
      DAT 3
ORG 11
      DAT 5`,
  },
];

/* ------------------------------------------------------------------ *
 * Palette
 * ------------------------------------------------------------------ */

export function PalettePanel({ onPlaced }: { onPlaced?: () => void }) {
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const addComponent = useLabStore((s) => s.addComponent);
  const activeLabId = useLabStore((s) => s.activeLabId);
  const allowed = activeLabId ? getLab(activeLabId)?.allowedTypes : undefined;

  const grouped = useMemo(() => {
    const map = new Map<string, CompDef[]>();
    for (const def of searchComponents(query)) map.set(def.category, [...(map.get(def.category) ?? []), def]);
    return [...map.entries()];
  }, [query]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-[var(--border)] bg-[var(--panel-2)] p-2.5">
        <div className="relative">
          <Icon name="search" size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
          <label className="sr-only" htmlFor="palette-search">
            Search parts
          </label>
          <input
            id="palette-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Filter ${COMPONENT_LIST.length} components…`}
            className="input pl-8 text-xs"
          />
        </div>
        {allowed && (
          <p className="mt-2 rounded border border-[var(--warn-border)] bg-[var(--warn-bg)] px-2 py-1 text-[11px] font-semibold leading-snug text-[var(--warn-text)]">
            Lab rule: only {allowed.map((a) => COMPONENTS[a]?.name ?? a).join(", ")} (+ I/O) allowed.
          </p>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {grouped.map(([category, defs]) => {
          const isClosed = Boolean(collapsed[category]) && !query.trim();
          const title = CATEGORY_LABEL[category as keyof typeof CATEGORY_LABEL] ?? category;
          return (
            <section key={category} aria-label={title} className="mt-2.5">
              <button
                type="button"
                onClick={() => setCollapsed((c) => ({ ...c, [category]: !c[category] }))}
                aria-expanded={!isClosed}
                className={`${head} sticky top-0 z-[1] flex w-full items-center justify-between rounded bg-[var(--panel)] py-1 px-1 text-left hover:text-[var(--accent)]`}
              >
                <span>{title}</span>
                <span className="flex items-center gap-1 font-mono text-[10px]">
                  {defs.length}
                  <Icon name="chevron" size={11} className={isClosed ? "-rotate-90" : ""} />
                </span>
              </button>
              {!isClosed && (
                <ul className="mt-1 space-y-1">
                  {defs.map((def) => {
                    const restricted = Boolean(
                      allowed &&
                        !allowed.includes(def.type) &&
                        !["switch", "led", "probe", "constant", "clock", "splitter_in", "splitter_out", "port_in", "port_out"].includes(def.type),
                    );
                    return (
                      <li key={def.type}>
                        <button
                          type="button"
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData("application/x-logiclab-part", def.type);
                            e.dataTransfer.effectAllowed = "copy";
                          }}
                          onClick={() => {
                            addComponent(def.type);
                            onPlaced?.();
                          }}
                          title={`${def.name}: ${def.blurb}\nDrag onto schematic or click to place.`}
                          className={`flex w-full cursor-grab items-center gap-2.5 rounded-md border border-[var(--border-subtle)]/60 bg-[var(--panel)] px-2 py-1.5 text-left transition hover:border-[var(--accent)] hover:bg-[var(--hover)] active:cursor-grabbing ${
                            restricted ? "opacity-50" : ""
                          }`}
                        >
                          <div className="grid h-7 w-10 shrink-0 place-items-center rounded border border-[var(--border-subtle)]/50 bg-[var(--panel-2)]">
                            <PartGlyph def={def} />
                          </div>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-bold leading-tight text-[var(--text)]">{def.name}</span>
                            <span className="block truncate text-[10.5px] leading-snug text-[var(--muted)]">{def.blurb}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
        {!grouped.length && <p className="p-3 text-xs text-[var(--muted)]">No component matches “{query}”.</p>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Inspector
 * ------------------------------------------------------------------ */

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="mb-3 block">
      <span className={`${head} mb-1 block`}>{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] leading-snug text-[var(--muted)]">{hint}</span>}
    </label>
  );
}

function ParamControl({ def, value, onChange }: { def: ParamDef; value: string | number | boolean; onChange: (v: string | number | boolean) => void }) {
  if (def.kind === "select") {
    return (
      <Field label={def.label} hint={def.hint}>
        <select className="input" value={String(value)} onChange={(e) => onChange(Number.isNaN(Number(e.target.value)) ? e.target.value : Number(e.target.value))}>
          {(def.options ?? []).map((o) => (
            <option key={String(o.value)} value={String(o.value)}>
              {o.label}
            </option>
          ))}
        </select>
      </Field>
    );
  }
  if (def.kind === "bool") {
    return (
      <label className="mb-3 flex items-center gap-2 text-xs font-semibold text-[var(--text)]">
        <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
        {def.label}
      </label>
    );
  }
  if (def.kind === "number") {
    return (
      <Field label={def.label} hint={def.hint}>
        <input type="number" className="input tabular-nums" value={Number(value)} min={def.min} max={def.max} step={def.step ?? 1} onChange={(e) => onChange(e.target.value === "" ? Number(def.default) : Number(e.target.value))} />
      </Field>
    );
  }
  if (def.kind === "program") {
    return (
      <Field label={def.label} hint={def.hint}>
        <textarea className="input h-40 resize-y font-mono text-[11px] leading-snug" value={String(value)} onChange={(e) => onChange(e.target.value)} spellCheck={false} />
      </Field>
    );
  }
  return (
    <Field label={def.label} hint={def.hint}>
      <input type="text" className="input" value={String(value)} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

export function ValueBadge({ value }: { value: Bus | undefined }) {
  if (!value || !value.length) return <span className="font-mono text-[11px] text-[var(--muted)]">—</span>;
  const cls = value.some((b) => b === UNK)
    ? "text-[var(--wire-x)]"
    : value.some((b) => b === HI)
      ? "text-[var(--wire-z)]"
      : value.some((b) => b === ONE)
        ? "text-[var(--wire-high)]"
        : "text-[var(--muted)]";
  const n = value.length > 1 ? toNumber(value) : null;
  return <span className={`font-mono text-[11px] font-extrabold tabular-nums ${cls}`}>{n !== null ? `${n} · ${busToString(value)}` : busToString(value)}</span>;
}

export function InspectorPanel() {
  const circuit = useLabStore((s) => s.circuit);
  const selection = useLabStore((s) => s.selection);
  const sim = useLabStore((s) => s.sim);
  const probes = useLabStore((s) => s.probes);
  const store = useLabStore.getState();

  const comp = circuit.components.find((c) => c.id === selection.comps[0]);
  const def = comp ? COMPONENTS[comp.type] : undefined;
  const nameOf = (id: string) => {
    const c = circuit.components.find((x) => x.id === id);
    return c ? String(c.params.label ?? "") || (COMPONENTS[c.type]?.name ?? c.type) : id;
  };

  const allPins = useMemo(() => {
    const out: { comp: string; pin: string; dir: "in" | "out"; text: string }[] = [];
    for (const c of circuit.components) {
      const d = COMPONENTS[c.type];
      if (!d) continue;
      const label = String(c.params.label ?? "") || d.name;
      for (const p of getPins(d, c.params)) out.push({ comp: c.id, pin: p.name, dir: p.dir, text: `${label} · ${(p.label ?? p.name).toUpperCase().replace(/^!/, "~")} (${p.dir})` });
    }
    return out;
  }, [circuit]);

  if (selection.comps.length > 1) {
    return (
      <div className="p-3.5 text-sm">
        <p className={head}>Multi-selection</p>
        <h2 className="mt-0.5 text-base font-extrabold text-[var(--text)]">{selection.comps.length} parts selected</h2>
        <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">Align, distribute, rotate, or package these parts into a reusable hierarchical block.</p>
        <div className="mt-3 grid grid-cols-2 gap-1.5">
          <button type="button" className="btn btn-sm" onClick={() => store.alignSelection("left")}><Icon name="alignLeft" /> Align Left</button>
          <button type="button" className="btn btn-sm" onClick={() => store.alignSelection("top")}><Icon name="alignTop" /> Align Top</button>
          {selection.comps.length >= 3 && (
            <>
              <button type="button" className="btn btn-sm" onClick={() => store.alignSelection("distX")}><Icon name="distribute" /> Distribute X</button>
              <button type="button" className="btn btn-sm" onClick={() => store.alignSelection("distY")}><Icon name="distribute" /> Distribute Y</button>
            </>
          )}
          <button type="button" className="btn btn-sm" onClick={store.rotateSelection}><Icon name="rotate" /> Rotate 90°</button>
          <button type="button" className="btn btn-sm" onClick={store.duplicateSelection}><Icon name="copy" /> Duplicate</button>
          <button type="button" className="btn btn-sm col-span-2 btn-primary" onClick={store.makeSubcircuit}><Icon name="group" /> Group into Subcircuit (G)</button>
          <button type="button" className="btn btn-sm col-span-2 btn-danger" onClick={store.deleteSelection}><Icon name="trash" /> Delete Selected</button>
        </div>
      </div>
    );
  }

  if (comp && def) {
    const pins = getPins(def, comp.params);
    const hasLabelParam = (def.params ?? []).some((p) => p.name === "label");
    const compState = sim?.states[comp.id];

    return (
      <div className="h-full overflow-y-auto p-3.5 text-sm">
        <div className="mb-3 flex items-start gap-2.5">
          <div className="grid h-9 w-12 shrink-0 place-items-center rounded-md border border-[var(--border)] bg-[var(--panel-2)]">
            <PartGlyph def={def} />
          </div>
          <div className="min-w-0">
            <p className={head}>{CATEGORY_LABEL[def.category]}</p>
            <h2 className="text-base font-extrabold leading-tight text-[var(--text)]">{def.name}</h2>
          </div>
        </div>
        <p className="mb-3 text-xs leading-relaxed text-[var(--muted)]">{def.blurb}</p>

        {!hasLabelParam && (
          <Field label="Label">
            <input type="text" className="input" value={String(comp.params.label ?? "")} onChange={(e) => store.setParam(comp.id, "label", e.target.value)} placeholder="optional" />
          </Field>
        )}

        {/* Subcircuit friendly inspector instead of raw JSON */}
        {comp.type === "subcircuit" ? (
          <SubcircuitSummary body={str(comp.params, "body", "")} onUnpack={() => store.unpackSubcircuit(comp.id)} />
        ) : (
          (def.params ?? []).map((pd) => {
            if (comp.type === "micro_cpu" && pd.name === "program") {
              return (
                <div key={pd.name} className="mb-3">
                  <div className="mb-1 flex items-center justify-between">
                    <span className={head}>Assembly Program</span>
                    <select
                      aria-label="Load sample CPU program"
                      className="rounded border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--text)]"
                      value=""
                      onChange={(e) => {
                        const found = CPU_SAMPLE_PROGRAMS[Number(e.target.value)];
                        if (found) {
                          store.setParam(comp.id, "program", found.code);
                          store.resetSim();
                        }
                      }}
                    >
                      <option value="">Load preset…</option>
                      {CPU_SAMPLE_PROGRAMS.map((prog, i) => (
                        <option key={prog.label} value={i}>
                          {prog.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <textarea
                    className="input h-36 resize-y font-mono text-[11px] leading-snug"
                    value={String(comp.params.program ?? pd.default)}
                    onChange={(e) => {
                      store.setParam(comp.id, "program", e.target.value);
                      store.resetSim();
                    }}
                    spellCheck={false}
                  />
                </div>
              );
            }
            return <ParamControl key={pd.name} def={pd} value={comp.params[pd.name] ?? pd.default} onChange={(v) => store.setParam(comp.id, pd.name, v)} />;
          })
        )}

        <div className="mb-4 flex flex-wrap gap-1.5">
          {def.interactive && (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => store.toggleSwitch(comp.id)}>
              Toggle
            </button>
          )}
          <button type="button" className="btn btn-sm" onClick={store.rotateSelection}><Icon name="rotate" /> Rotate</button>
          <button type="button" className="btn btn-sm" onClick={store.duplicateSelection}><Icon name="copy" /> Duplicate</button>
          <button type="button" className="btn btn-sm btn-danger" onClick={store.deleteSelection}><Icon name="trash" /> Delete</button>
        </div>

        {/* Rich Architecture Views for CPU, Cache, RAM */}
        {comp.type === "micro_cpu" && Boolean(compState) && (
          <CpuInspectorView state={compState as CpuState} program={str(comp.params, "program", "")} memSize={num(comp.params, "memSize", 16)} />
        )}
        {comp.type === "cache" && Boolean(compState) && <CacheInspectorView state={compState as CacheInternal} />}
        {comp.type === "ram" && Boolean(compState) && <RamInspectorView cells={(compState as { cells: number[] }).cells ?? []} />}

        <h3 className={`${head} mb-1.5 mt-4`}>Pins &amp; connections</h3>
        <ul className="space-y-1.5">
          {pins.map((pin) => {
            const key = `${comp.id}.${pin.name}`;
            const value = sim ? (sim.pinValues.get(key) ?? sim.outValues.get(key)) : undefined;
            const probing = probes.includes(key);
            const links = circuit.wires.filter((w) => (w.from.comp === comp.id && w.from.pin === pin.name) || (w.to.comp === comp.id && w.to.pin === pin.name));
            const linked = new Set(links.map((w) => (w.from.comp === comp.id && w.from.pin === pin.name ? `${w.to.comp}.${w.to.pin}` : `${w.from.comp}.${w.from.pin}`)));
            const targets = allPins.filter((t) => t.comp !== comp.id && !(pin.dir === "out" && t.dir === "out") && !linked.has(`${t.comp}.${t.pin}`));
            return (
              <li key={pin.name} className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-bold text-[var(--text)]">
                    <PinName label={(pin.label ?? pin.name).toUpperCase()} />
                    {(pin.width ?? 1) > 1 ? `[${(pin.width ?? 1) - 1}:0]` : ""}
                    <span className="font-normal text-[var(--muted)]"> · {pin.dir === "in" ? "in" : "out"}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <ValueBadge value={value} />
                    <IconButton icon="probe" label={probing ? "Stop probing this pin" : "Probe this pin in the analyser"} active={probing} onClick={() => store.toggleProbe(key)} />
                  </span>
                </div>
                {links.map((w) => {
                  const other = w.from.comp === comp.id && w.from.pin === pin.name ? w.to : w.from;
                  return (
                    <div key={w.id} className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                      <span className="truncate font-medium">↔ {nameOf(other.comp)} · {other.pin.toUpperCase()}</span>
                      <button type="button" className="shrink-0 font-semibold text-[var(--err-text)] underline-offset-2 hover:underline" onClick={() => store.deleteWire(w.id)}>
                        disconnect
                      </button>
                    </div>
                  );
                })}
                <label className="mt-1.5 block">
                  <span className="sr-only">Connect {pin.name} to</span>
                  <select
                    className="input py-1 text-[11px]"
                    value=""
                    onChange={(e) => {
                      const [c, p] = e.target.value.split("|");
                      if (c && p) store.addWire({ comp: comp.id, pin: pin.name }, { comp: c, pin: p });
                    }}
                  >
                    <option value="">Connect to…</option>
                    {targets.map((t) => (
                      <option key={`${t.comp}|${t.pin}`} value={`${t.comp}|${t.pin}`}>
                        {t.text}
                      </option>
                    ))}
                  </select>
                </label>
              </li>
            );
          })}
        </ul>

        {def.reference && (
          <section className="mt-4">
            <h3 className={`${head} mb-1`}>Reference table</h3>
            <table className="w-full border-collapse font-mono text-[11px] tabular-nums">
              <thead>
                <tr>
                  {def.reference.inputs.map((i) => (
                    <th key={i} scope="col" className="border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-1 text-[var(--muted)]">{i}</th>
                  ))}
                  {def.reference.outputs.map((o) => (
                    <th key={o} scope="col" className="border border-[var(--border)] bg-[var(--accent-soft)] px-1.5 py-1 font-extrabold text-[var(--accent)]">{o}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {def.reference.rows.map((row, i) => (
                  <tr key={i}>
                    {row.map((cell, j) => (
                      <td key={j} className="border border-[var(--border)] px-1.5 py-0.5 text-center font-semibold text-[var(--text)]">{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        {def.doc && <p className="mt-4 rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-2.5 text-xs leading-relaxed text-[var(--muted)]">{def.doc}</p>}
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-3.5 text-sm">
      <p className={head}>Schematic Sheet</p>
      <h2 className="mt-0.5 text-base font-extrabold text-[var(--text)]">Circuit Properties</h2>
      <div className="mt-3">
        <Field label="Circuit Title">
          <input type="text" className="input" value={circuit.name} onChange={(e) => store.rename(e.target.value)} />
        </Field>
      </div>
      <dl className="grid grid-cols-3 gap-1.5 font-mono text-xs tabular-nums">
        {[
          ["Parts", circuit.components.length],
          ["Wires", circuit.wires.length],
          ["Nets", sim?.netlist.nets.length ?? 0],
        ].map(([k, v]) => (
          <div key={String(k)} className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-1.5">
            <dt className="text-[10px] uppercase text-[var(--muted)]">{k}</dt>
            <dd className="text-sm font-extrabold text-[var(--text)]">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-4 space-y-1.5">
        <p className={head}>Engineering Tools</p>
        <button type="button" className="btn w-full justify-start text-xs" onClick={() => store.openTools("truth")}>
          <Icon name="table" /> Live Circuit Truth Table
        </button>
        <button type="button" className="btn w-full justify-start text-xs" onClick={() => store.openTools("kmap")}>
          <Icon name="grid" /> Karnaugh Map &amp; Gate Synthesizer
        </button>
        <button type="button" className="btn w-full justify-start text-xs" onClick={() => store.openTools("verilog")}>
          <Icon name="code" /> View / Export Structural Verilog (.v)
        </button>
        <button type="button" className="btn w-full justify-start text-xs" onClick={() => store.setModal("shortcuts")}>
          <Icon name="help" /> Keyboard Shortcuts &amp; Logic Legend
        </button>
      </div>

      <p className="mt-4 rounded-md border border-[var(--border-subtle)] bg-[var(--panel-2)] p-2.5 text-xs leading-relaxed text-[var(--muted)]">
        Tip: Click any component on the sheet to edit its parameters or inspect internal memory. Right-click anywhere on the canvas for quick placement.
      </p>
    </div>
  );
}

/* ---------------- Structured Subviews for CPU / Cache / RAM / Subcircuit ---------------- */

function CpuInspectorView({ state, program, memSize }: { state: CpuState; program: string; memSize: number }) {
  const asm = useMemo(() => assemble(program, Math.min(256, Math.max(8, memSize))), [program, memSize]);
  return (
    <section className="space-y-3 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-2.5">
      <div className="flex items-center justify-between">
        <span className={head}>CPU Live State</span>
        <span className={`badge font-mono ${state.halted ? "border-[var(--err-border)] text-[var(--err-text)]" : "border-[var(--ok-border)] text-[var(--ok-text)]"}`}>
          {state.halted ? "HALTED" : `CYCLE ${state.cycles ?? 0}`}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-1 font-mono text-xs tabular-nums">
        {[
          ["PC", state.pc ?? 0],
          ["ACC", state.acc ?? 0],
          ["IR", `0x${(state.ir ?? 0).toString(16).padStart(2, "0").toUpperCase()}`],
          ["OUT", state.outPort ?? 0],
        ].map(([k, v]) => (
          <div key={String(k)} className="rounded border border-[var(--border)] bg-[var(--panel)] px-1.5 py-1 text-center">
            <div className="text-[9px] font-bold text-[var(--muted)]">{k}</div>
            <div className="font-extrabold text-[var(--text)]">{v}</div>
          </div>
        ))}
      </div>

      <div className="flex gap-1.5 font-mono text-[10px] font-bold">
        <span className={`badge ${state.z ? "border-[var(--accent)] text-[var(--accent)]" : "opacity-55"}`}>Z={state.z ? 1 : 0}</span>
        <span className={`badge ${state.n ? "border-[var(--warn-border)] text-[var(--warn-text)]" : "opacity-55"}`}>N={state.n ? 1 : 0}</span>
        <span className={`badge ${state.cout ? "border-[var(--ok-border)] text-[var(--ok-text)]" : "opacity-55"}`}>C={state.cout ? 1 : 0}</span>
        <span className="ml-auto text-[var(--muted)]">Last: {state.lastMnemonic ?? "—"}</span>
      </div>

      {asm.errors.length > 0 && (
        <div className="rounded border border-[var(--err-border)] bg-[var(--err-bg)] p-1.5 font-mono text-[10px] text-[var(--err-text)]">
          {asm.errors.join(" · ")}
        </div>
      )}

      <div>
        <span className={head}>Disassembly (PC highlighted)</span>
        <div className="mt-1 max-h-36 overflow-y-auto rounded border border-[var(--border)] bg-[var(--panel)] font-mono text-[10.5px] tabular-nums">
          {asm.listing
            .filter((r, idx, arr) => r.addr >= 0 && r.byte !== null && arr.findIndex((x) => x.addr === r.addr && x.byte !== null) === idx)
            .map((r) => {
              const active = r.addr === state.pc && !state.halted;
              return (
                <div key={r.line} className={`flex items-center gap-2 border-b border-[var(--border-subtle)]/30 px-2 py-0.5 ${active ? "bg-[var(--accent-soft)] font-extrabold text-[var(--accent)]" : "text-[var(--text)]"}`}>
                  <span className="w-6 text-[var(--muted)]">{active ? `▶${r.addr}` : r.addr}</span>
                  <span className="w-8 text-[var(--muted)]">0x{r.byte!.toString(16).padStart(2, "0").toUpperCase()}</span>
                  <span className="flex-1 truncate">{r.source.replace(/[;#].*$/, "").trim()}</span>
                </div>
              );
            })}
        </div>
      </div>

      <div>
        <span className={head}>Memory Words (0..15)</span>
        <div className="mt-1 grid grid-cols-4 gap-1 font-mono text-[10px] tabular-nums">
          {(state.mem ?? []).slice(0, 16).map((val, idx) => (
            <div
              key={idx}
              className={`rounded border px-1.5 py-0.5 ${
                idx === state.pc ? "border-[var(--accent)] bg-[var(--accent-soft)] font-extrabold text-[var(--accent)]" : "border-[var(--border-subtle)]/60 bg-[var(--panel)] text-[var(--text)]"
              }`}
            >
              <span className="text-[var(--muted)]">{idx}:</span> {val}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

interface CacheInternal {
  valid: boolean[];
  tags: number[];
  data: number[];
  hits: number;
  misses: number;
  hit: boolean;
}

function CacheInspectorView({ state }: { state: CacheInternal }) {
  const hits = state.hits ?? 0;
  const misses = state.misses ?? 0;
  const total = hits + misses;
  const pct = total ? Math.round((hits / total) * 100) : 0;
  return (
    <section className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-2.5">
      <div className="flex items-center justify-between">
        <span className={head}>Cache Telemetry</span>
        <span className="font-mono text-xs font-extrabold text-[var(--accent)]">{total ? `${pct}% hit rate` : "No accesses yet"}</span>
      </div>
      <div className="h-2 overflow-hidden rounded bg-[var(--panel)] border border-[var(--border-subtle)]">
        <div className="h-full bg-[var(--wire-high)] transition-[width]" style={{ width: `${pct}%` }} />
      </div>
      <div className="flex justify-between font-mono text-[11px] font-bold">
        <span className="text-[var(--ok-text)]">Hits: {hits}</span>
        <span className="text-[var(--warn-text)]">Misses: {misses}</span>
      </div>
      <table className="w-full border-collapse bg-[var(--panel)] font-mono text-[10.5px] tabular-nums">
        <thead>
          <tr className="bg-[var(--panel-3)] text-[var(--muted)]">
            <th className="border border-[var(--border)] px-1.5 py-0.5">Line</th>
            <th className="border border-[var(--border)] px-1.5 py-0.5">V</th>
            <th className="border border-[var(--border)] px-1.5 py-0.5">Tag</th>
            <th className="border border-[var(--border)] px-1.5 py-0.5">Data</th>
          </tr>
        </thead>
        <tbody>
          {(state.valid ?? []).slice(0, 16).map((v, i) => (
            <tr key={i} className={v ? "font-bold text-[var(--text)]" : "text-[var(--muted)] opacity-70"}>
              <td className="border border-[var(--border)] px-1.5 py-0.5 text-center">{i}</td>
              <td className="border border-[var(--border)] px-1.5 py-0.5 text-center">{v ? "1" : "0"}</td>
              <td className="border border-[var(--border)] px-1.5 py-0.5 text-center">{v ? state.tags[i] : "—"}</td>
              <td className="border border-[var(--border)] px-1.5 py-0.5 text-center">{v ? state.data[i] : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function RamInspectorView({ cells }: { cells: number[] }) {
  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-2.5">
      <div className="mb-1.5 flex items-center justify-between">
        <span className={head}>RAM Contents ({cells.length} words)</span>
      </div>
      <div className="grid grid-cols-4 gap-1 font-mono text-[10.5px] tabular-nums">
        {cells.slice(0, 32).map((v, i) => (
          <div key={i} className="rounded border border-[var(--border-subtle)]/60 bg-[var(--panel)] px-1.5 py-0.5 text-[var(--text)]">
            <span className="text-[var(--muted)]">{i}:</span> <strong>{v}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}

function SubcircuitSummary({ body, onUnpack }: { body: string; onUnpack: () => void }) {
  let parts = 0;
  let wires = 0;
  try {
    const parsed = JSON.parse(body) as { components?: unknown[]; wires?: unknown[] };
    parts = parsed.components?.length ?? 0;
    wires = parsed.wires?.length ?? 0;
  } catch {
    parts = 0;
  }
  return (
    <div className="mb-3 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-2.5 text-xs">
      <p className="font-semibold text-[var(--text)]">
        Hierarchical module containing <strong>{parts}</strong> internal nodes and <strong>{wires}</strong> nets.
      </p>
      <button type="button" className="btn btn-sm mt-2 w-full" onClick={onUnpack}>
        <Icon name="unpack" /> Unpack Subcircuit onto Canvas (U)
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Design-rule checks
 * ------------------------------------------------------------------ */

export function DiagnosticsPanel() {
  const sim = useLabStore((s) => s.sim);
  const select = useLabStore((s) => s.select);
  const issues = sim?.issues ?? [];
  const tone = (sev: string) =>
    sev === "error"
      ? { box: "border-[var(--err-border)] bg-[var(--err-bg)]", text: "text-[var(--err-text)]", icon: "alert" as const, word: "Error" }
      : sev === "warning"
        ? { box: "border-[var(--warn-border)] bg-[var(--warn-bg)]", text: "text-[var(--warn-text)]", icon: "alert" as const, word: "Warning" }
        : { box: "border-[var(--border)] bg-[var(--panel-2)]", text: "text-[var(--accent)]", icon: "info" as const, word: "Note" };

  return (
    <div className="h-full overflow-y-auto p-3.5 text-sm">
      <p className={head}>Electrical &amp; Timing DRC</p>
      <h2 className="mt-0.5 text-base font-extrabold text-[var(--text)]">Design Rule Checks</h2>
      <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">Live verification of net drivers, floating pins, bus widths, and feedback cycles.</p>

      {sim && (
        <dl className="my-3 grid grid-cols-2 gap-1.5 font-mono text-[11px] tabular-nums">
          {[
            ["Delta cycles", String(sim.settleIterations)],
            ["Events processed", String(sim.evaluations)],
            ["Active nets", String(sim.netlist.nets.length)],
            ["Kernel time", `${sim.elapsedMs} ms`],
          ].map(([label, value]) => (
            <div key={label} className="rounded border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-1.5">
              <dt className="text-[9px] font-bold uppercase tracking-wide text-[var(--muted)]">{label}</dt>
              <dd className="text-xs font-extrabold text-[var(--text)]">{value}</dd>
            </div>
          ))}
        </dl>
      )}

      {!issues.length && (
        <p className="flex items-center gap-2 rounded-md border border-[var(--ok-border)] bg-[var(--ok-bg)] p-2.5 text-xs font-bold text-[var(--ok-text)]">
          <Icon name="check" /> Clean schematic: every input is driven and all bus widths match.
        </p>
      )}
      <ul className="space-y-2">
        {issues.map((issue, i) => {
          const t = tone(issue.severity);
          return (
            <li key={i}>
              <button type="button" onClick={() => issue.compId && select("comp", issue.compId, false)} className={`w-full rounded-md border p-2.5 text-left transition hover:brightness-95 ${t.box}`}>
                <span className={`flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide ${t.text}`}>
                  <Icon name={t.icon} size={14} /> {t.word} · {issue.code}
                </span>
                <span className="mt-1 block text-xs font-medium leading-snug text-[var(--text)]">{issue.message}</span>
                {issue.hint && <span className="mt-1.5 block text-[11px] leading-snug text-[var(--muted)]"><strong>Fix:</strong> {issue.hint}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Logic analyser
 * ------------------------------------------------------------------ */

const levelOf = (bus: Bus): 0 | 1 | 2 | 3 => {
  if (!bus.length || bus.some((b) => b === UNK)) return UNK;
  if (bus.some((b) => b === HI)) return HI;
  return bus.some((b) => b === ONE) ? ONE : ZERO;
};

export function WaveformPanel() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const probes = useLabStore((s) => s.probes);
  const waveform = useLabStore((s) => s.waveform);
  const circuit = useLabStore((s) => s.circuit);
  const theme = useLabStore((s) => s.theme);
  const highContrast = useLabStore((s) => s.highContrast);
  const store = useLabStore.getState();
  const [cursor, setCursor] = useState(-1);
  const [width, setWidth] = useState(0);
  const [minSlots, setMinSlots] = useState(16);
  const samples = Math.max(minSlots, ...probes.map((p) => waveform[p]?.length ?? 0));
  const LANE = 38;
  const PAD = 112;

  const nameOf = (key: string) => {
    const id = key.slice(0, key.lastIndexOf("."));
    const c = circuit.components.find((x) => x.id === id);
    const label = c ? String(c.params.label ?? "") || (COMPONENTS[c.type]?.name ?? c.type) : id;
    return `${label}.${key.slice(key.lastIndexOf(".") + 1)}`;
  };

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(() => setWidth(wrap.clientWidth));
    ro.observe(wrap);
    setWidth(wrap.clientWidth);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !width) return;
    const height = Math.max(LANE * probes.length + 12, 64);
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.height = `${height}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const dark = theme === "dark";
    const col = dark
      ? highContrast
        ? { bg: "#020409", grid: "#1e293b", text: "#ffffff", ink: "#ffffff", low: "#94a3b8", high: "#00ff9d", x: "#ffd000", z: "#d8b4fe", cur: "#5ce1ff" }
        : { bg: "#0b1222", grid: "#17233c", text: "#93a6c9", ink: "#e8eefc", low: "#5d6f92", high: "#34d399", x: "#fbbf24", z: "#c084fc", cur: "#38bdf8" }
      : highContrast
        ? { bg: "#ffffff", grid: "#cbd5e1", text: "#090d16", ink: "#090d16", low: "#334155", high: "#007a3d", x: "#b44300", z: "#5b21b6", cur: "#0052cc" }
        : { bg: "#ffffff", grid: "#e2e8f0", text: "#475569", ink: "#0f172a", low: "#64748b", high: "#0d9456", x: "#c25100", z: "#6d28d9", cur: "#026aa7" };

    ctx.fillStyle = col.bg;
    ctx.fillRect(0, 0, width, height);
    const dx = (width - PAD - 10) / samples;
    ctx.strokeStyle = col.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= samples; i++) {
      const x = Math.round(PAD + i * dx) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    ctx.stroke();

    probes.forEach((key, lane) => {
      const data = waveform[key] ?? [];
      const top = lane * LANE + 8;
      const hi = top + 3;
      const lo = top + LANE - 13;
      ctx.fillStyle = col.text;
      ctx.font = "700 11px ui-monospace, Menlo, monospace";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(nameOf(key).slice(0, 15), 8, (hi + lo) / 2);
      let prevY: number | null = null;
      data.forEach((bus, i) => {
        const x = PAD + i * dx;
        const level = levelOf(bus);
        const colour = level === ONE ? col.high : level === ZERO ? col.low : level === UNK ? col.x : col.z;
        const isBus = bus.length > 1;
        const y = isBus || level === UNK || level === HI ? (hi + lo) / 2 : level === ONE ? hi : lo;
        ctx.strokeStyle = colour;
        ctx.lineWidth = level === ONE ? 2.6 : 2;
        if (isBus || level === UNK || level === HI) {
          ctx.globalAlpha = level === UNK || level === HI ? 0.22 : 0.14;
          ctx.fillStyle = colour;
          ctx.fillRect(x, hi, dx, lo - hi);
          ctx.globalAlpha = 1;
          ctx.strokeRect(x + 0.5, hi, dx - 1, lo - hi);
          const label = isBus ? String(toNumber(bus) ?? busToString(bus)) : level === UNK ? "X" : "Z";
          if (dx > 14) {
            ctx.fillStyle = col.ink;
            ctx.font = "800 10px ui-monospace, Menlo, monospace";
            ctx.textAlign = "center";
            ctx.fillText(label.slice(0, Math.max(1, Math.floor(dx / 6.5))), x + dx / 2, (hi + lo) / 2 + 0.5);
          }
        } else {
          ctx.beginPath();
          if (prevY !== null && prevY !== y) {
            ctx.moveTo(x, prevY);
            ctx.lineTo(x, y);
          }
          ctx.moveTo(x, y);
          ctx.lineTo(x + dx, y);
          ctx.stroke();
        }
        prevY = y;
      });
    });

    if (cursor >= 0) {
      const x = Math.round(PAD + (cursor + 0.5) * dx) + 0.5;
      ctx.strokeStyle = col.cur;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [probes, waveform, samples, theme, highContrast, circuit, cursor, width]);

  const exportCsv = () => {
    const rows = [["sample", ...probes.map(nameOf)].join(",")];
    for (let i = 0; i < samples; i++) {
      if (!probes.some((p) => waveform[p]?.[i])) continue;
      rows.push([String(i), ...probes.map((p) => (waveform[p]?.[i] ? busToString(waveform[p][i]) : ""))].join(","));
    }
    const url = URL.createObjectURL(new Blob([rows.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "waveform.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--panel)]">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-1.5">
        <h2 className="mr-auto flex items-center gap-1.5 text-xs font-extrabold text-[var(--text)]">
          <Icon name="wave" /> Logic Analyser
          <span className="font-mono text-[11px] font-semibold text-[var(--muted)]">
            {cursor >= 0 && probes.length
              ? `t=${cursor}: ${probes.map((p) => `${nameOf(p)}=${waveform[p]?.[cursor] ? busToString(waveform[p][cursor]) : "—"}`).join("  ")}`
              : `${probes.length} channel${probes.length === 1 ? "" : "s"}`}
          </span>
        </h2>
        <IconButton icon="minus" label="Show more time samples" onClick={() => setMinSlots((s) => Math.min(64, s + 8))} />
        <IconButton icon="plus" label="Zoom in waveform timebase" onClick={() => setMinSlots((s) => Math.max(8, s - 8))} />
        <button type="button" className="btn btn-sm" onClick={store.step}><Icon name="step" /> Step</button>
        <button type="button" className="btn btn-sm" onClick={store.clearWaveform}>Clear</button>
        <button type="button" className="btn btn-sm" onClick={exportCsv} disabled={!probes.length}><Icon name="download" /> CSV</button>
        <IconButton icon="close" label="Hide the analyser" onClick={() => store.setDock(false)} />
      </div>
      <div ref={wrapRef} className="relative min-h-0 flex-1 overflow-y-auto">
        {probes.length > 0 ? (
          <canvas
            ref={canvasRef}
            className="block w-full"
            role="img"
            aria-label={`Waveforms for ${probes.map(nameOf).join(", ")}`}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const dx = (rect.width - PAD - 10) / samples;
              setCursor(Math.max(0, Math.min(samples - 1, Math.floor((e.clientX - rect.left - PAD) / dx))));
            }}
            onPointerLeave={() => setCursor(-1)}
          />
        ) : (
          <p className="p-4 text-center text-xs font-medium leading-relaxed text-[var(--muted)]">
            No channels probed yet. Select any part and press <kbd className="kbd">P</kbd> (or click the waveform button next to a pin in the Inspector), then toggle switches or press <strong>Step</strong>.
          </p>
        )}
      </div>
      {probes.length > 0 && (
        <ul className="flex flex-wrap gap-1 border-t border-[var(--border)] bg-[var(--panel-2)] p-1.5">
          {probes.map((p) => (
            <li key={p}>
              <button type="button" className="btn btn-sm font-mono" onClick={() => store.toggleProbe(p)} title="Remove this probe">
                {nameOf(p)} <Icon name="close" size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
