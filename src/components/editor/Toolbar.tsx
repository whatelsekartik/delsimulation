"use client";

/**
 * Toolbar — precision instrument header: inline project title, menus (Labs,
 * Examples, Tools, File), tactile transport deck with Hz readout, 2D/3D mode
 * switch, theme/high-contrast toggles, and quick Command Palette / Help triggers.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { EXAMPLES } from "@/lib/examples";
import { checkpointCount, labTitle, labsForTrack, modulesForTrack, TRACKS } from "@/lib/labs";
import { circuitToSvg, circuitToVerilog } from "@/lib/netlistTools";
import { saveWorkspace, useLabStore } from "@/lib/store";
import Icon, { IconButton, type IconName } from "./Icon";

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

function download(filename: string, data: Blob) {
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function Menu({
  label,
  icon,
  align = "left",
  children,
}: {
  label: string;
  icon: IconName;
  align?: "left" | "right";
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className={`btn btn-sm ${open ? "btn-active" : ""}`}
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Icon name={icon} size={15} />
        <span className="hidden sm:inline">{label}</span>
        <Icon name="chevron" size={11} />
      </button>
      {open && (
        <div
          role="menu"
          className={`absolute top-full z-40 mt-1.5 max-h-[74vh] w-76 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--panel)] p-1.5 shadow-2xl ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

function Item({
  onClick,
  title,
  detail,
  icon,
  kbd,
}: {
  onClick: () => void;
  title: string;
  detail?: string;
  icon?: IconName;
  kbd?: string;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex w-full items-start gap-2.5 rounded-md px-2.5 py-1.5 text-left transition hover:bg-[var(--hover)]"
    >
      {icon && <Icon name={icon} size={15} className="mt-0.5 shrink-0 text-[var(--accent)]" />}
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-xs font-bold text-[var(--text)]">{title}</span>
          {kbd && <span className="shrink-0 font-mono text-[10px] font-bold text-[var(--muted)]">{kbd}</span>}
        </span>
        {detail && <span className="block text-[11px] leading-snug text-[var(--muted)]">{detail}</span>}
      </span>
    </button>
  );
}

export default function Toolbar({
  onToggleParts,
  onToggleGuide,
  partsOpen,
  guideOpen,
}: {
  onToggleParts: () => void;
  onToggleGuide: () => void;
  partsOpen: boolean;
  guideOpen: boolean;
}) {
  const circuit = useLabStore((s) => s.circuit);
  const running = useLabStore((s) => s.running);
  const speedMs = useLabStore((s) => s.speedMs);
  const theme = useLabStore((s) => s.theme);
  const highContrast = useLabStore((s) => s.highContrast);
  const view3d = useLabStore((s) => s.view3d);
  const dock = useLabStore((s) => s.dock);
  const probes = useLabStore((s) => s.probes);
  const canUndo = useLabStore((s) => s.past.length > 0);
  const canRedo = useLabStore((s) => s.future.length > 0);
  const completed = useLabStore((s) => s.completedSteps);
  const track = useLabStore((s) => s.track);
  const termPlan = useLabStore((s) => s.termPlan);
  const store = useLabStore.getState();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [glOk, setGlOk] = useState(true);
  const [editingTitle, setEditingTitle] = useState(false);

  useEffect(() => setGlOk(webglAvailable()), []);

  const slug = circuit.name.replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "circuit";
  const hz = (1000 / Math.max(60, speedMs)).toFixed(1);

  const importFile = async (file: File) => {
    if (file.size > 2_000_000) return store.setStatus("That file is larger than 2 MB — not a LogicLab circuit.");
    try {
      store.openExample(JSON.parse(await file.text()), `Imported ${file.name}.`);
    } catch {
      store.setStatus("Import failed: the file is not valid JSON.");
    }
  };

  const share = async () => {
    store.setStatus("Publishing a share link…");
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: circuit.name, data: circuit }),
      });
      const json = (await res.json()) as { project?: { slug: string }; error?: string };
      if (!res.ok || !json.project) throw new Error(json.error ?? `server error ${res.status}`);
      const url = `${window.location.origin}/?project=${json.project.slug}`;
      let copied = false;
      try {
        await navigator.clipboard.writeText(url);
        copied = true;
      } catch {
        copied = false;
      }
      store.setStatus(copied ? `Share link copied to clipboard: ${url}` : `Share link ready: ${url}`);
    } catch (err) {
      store.setStatus(`Could not publish the link: ${(err as Error).message}`);
    }
  };

  const exportPng = () => {
    const canvas = document.querySelector<HTMLCanvasElement>("canvas[data-schematic]");
    if (!canvas) return store.setStatus("Switch back to the 2D schematic to export a PNG.");
    canvas.toBlob((blob) => blob && download(`${slug}.png`, blob));
  };

  return (
    <header className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5 border-b border-[var(--border)] bg-[var(--panel)] px-2 py-1.5 lg:flex-nowrap">
      <IconButton icon="parts" label={partsOpen ? "Hide the parts palette" : "Show the parts palette"} active={partsOpen} onClick={onToggleParts} />

      <Link href="/" className="flex shrink-0 items-center gap-1.5 rounded px-1 text-sm font-extrabold tracking-tight text-[var(--text)]" aria-label="LogicLab home">
        <span aria-hidden className="grid h-6 w-6 place-items-center rounded bg-[var(--accent)] text-[var(--accent-ink)]">
          <Icon name="wave" size={14} />
        </span>
        <span className="hidden md:inline">LogicLab</span>
      </Link>

      {/* Inline editable document badge */}
      <div className="hidden 2xl:flex items-center">
        {editingTitle ? (
          <input
            type="text"
            autoFocus
            aria-label="Circuit name"
            value={circuit.name}
            onChange={(e) => store.rename(e.target.value)}
            onBlur={() => setEditingTitle(false)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === "Escape") setEditingTitle(false);
            }}
            className="input h-7 w-40 py-0.5 text-xs font-bold"
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditingTitle(true)}
            title={`${circuit.name} — click to rename`}
            className="max-w-[9.5rem] truncate rounded border border-transparent bg-[var(--panel-2)] px-2 py-1 text-xs font-bold text-[var(--text)] hover:border-[var(--border-subtle)]"
          >
            {circuit.name}
          </button>
        )}
      </div>

      {/* Menus */}
      <div className="flex items-center gap-1">
        <Menu label="Labs" icon="book">
          {(close) => (
            <>
              <div className="flex gap-1 p-1" role="group" aria-label="Curriculum">
                {TRACKS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => store.setTrack(t.id)}
                    aria-pressed={track === t.id}
                    className={`flex-1 rounded px-2 py-1 text-[11px] font-extrabold ${track === t.id ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "border border-[var(--border-subtle)] text-[var(--muted)] hover:text-[var(--text)]"}`}
                  >
                    {t.id === "de2026" ? "DE Lab · FY IT 2026" : "COA Lab"}
                  </button>
                ))}
              </div>
              {modulesForTrack(track).map((m) => (
                <div key={m.id}>
                  <p className="px-2.5 pb-0.5 pt-2 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[var(--muted)]">
                    {track === "coa" ? `Module ${m.id} · ${m.name}` : m.name}
                  </p>
                  {labsForTrack(track)
                    .filter((l) => l.module === m.id)
                    .sort((a, b) => a.index - b.index)
                    .map((l) => {
                      const total = checkpointCount(l);
                      const done = Math.min(total, (completed[l.id] ?? []).length);
                      const planned = track !== "de2026" || termPlan.includes(l.id);
                      return (
                        <Item
                          key={l.id}
                          title={labTitle(l)}
                          detail={`${l.difficulty} · ${l.minutes} min · ${done}/${total} done${planned ? "" : " · not in term plan"}`}
                          icon={done >= total && total > 0 ? "check" : undefined}
                          onClick={() => {
                            store.startLab(l.id);
                            close();
                          }}
                        />
                      );
                    })}
                </div>
              ))}
              <div className="mt-1 border-t border-[var(--border-subtle)] pt-1">
                <Link href="/labs" className="block rounded px-2.5 py-1.5 text-xs font-bold text-[var(--accent)] hover:bg-[var(--hover)]">
                  Syllabus, term plan &amp; lab journal →
                </Link>
              </div>
            </>
          )}
        </Menu>

        <Menu label="Examples" icon="folder">
          {(close) => (
            <>
              {EXAMPLES.map((ex) => (
                <Item
                  key={ex.id}
                  title={ex.name}
                  detail={`${ex.group} · ${ex.description}`}
                  onClick={() => {
                    store.openExample(ex.build());
                    close();
                  }}
                />
              ))}
            </>
          )}
        </Menu>

        <Menu label="Tools" icon="table">
          {(close) => (
            <>
              <Item
                icon="table"
                title="Circuit Truth Table"
                detail="Sweep switches and verify all 2^N output rows"
                onClick={() => {
                  store.openTools("truth");
                  close();
                }}
              />
              <Item
                icon="grid"
                title="K-Map & Logic Synthesizer"
                detail="Minimize 2–4 var functions & generate gates"
                onClick={() => {
                  store.openTools("kmap");
                  close();
                }}
              />
              <Item
                icon="code"
                title="Boolean Expression → Circuit"
                detail="Type or paste an expression; get its truth table and gates"
                onClick={() => {
                  store.openTools("expr");
                  close();
                }}
              />
              <Item
                icon="code"
                title="Structural Verilog HDL (.v)"
                detail="Inspect or export synthesizable Verilog-2001"
                onClick={() => {
                  store.openTools("verilog");
                  close();
                }}
              />
              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <Item
                icon="search"
                title="Command Palette"
                kbd="Ctrl+K"
                detail="Jump to any lab, part, or action"
                onClick={() => {
                  store.setModal("command");
                  close();
                }}
              />
              <Item
                icon="help"
                title="Shortcuts & 4-Valued Logic"
                kbd="?"
                detail="Complete keyboard & signal state reference"
                onClick={() => {
                  store.setModal("shortcuts");
                  close();
                }}
              />
            </>
          )}
        </Menu>

        <Menu label="File" icon="file">
          {(close) => (
            <>
              <Item
                icon="save"
                title="Save in browser"
                kbd="Ctrl+S"
                detail="Autosaves continuously to local storage"
                onClick={() => {
                  store.setStatus(saveWorkspace() ? "Workspace saved in this browser." : "Local storage blocked — use Export instead.");
                  close();
                }}
              />
              <Item
                icon="download"
                title="Export circuit (.json)"
                detail="Portable LogicLab project file"
                onClick={() => {
                  download(`${slug}.json`, new Blob([JSON.stringify(circuit, null, 2)], { type: "application/json" }));
                  close();
                }}
              />
              <Item
                icon="upload"
                title="Import circuit (.json)"
                onClick={() => {
                  fileRef.current?.click();
                  close();
                }}
              />
              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <Item
                icon="image"
                title="Export vector schematic (.svg)"
                detail="Crisp scalable blueprint for lab reports"
                onClick={() => {
                  download(`${slug}.svg`, new Blob([circuitToSvg(circuit)], { type: "image/svg+xml" }));
                  close();
                }}
              />
              <Item
                icon="image"
                title="Export raster snapshot (.png)"
                detail="Current canvas viewport as PNG"
                onClick={() => {
                  exportPng();
                  close();
                }}
              />
              <Item
                icon="code"
                title="Export Verilog netlist (.v)"
                detail="Synthesizable structural HDL module"
                onClick={() => {
                  download(`${slug.replace(/-/g, "_")}.v`, new Blob([circuitToVerilog(circuit)], { type: "text/plain" }));
                  close();
                }}
              />
              <Item
                icon="link"
                title="Publish & copy share link"
                detail="Immutable cloud snapshot anyone can open"
                onClick={() => {
                  void share();
                  close();
                }}
              />
              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <Item
                icon="contrast"
                title={highContrast ? "Standard contrast" : "High-contrast mode"}
                detail="Toggle AAA laboratory contrast"
                onClick={() => {
                  store.setHighContrast(!highContrast);
                  close();
                }}
              />
              <Item
                icon="trash"
                title="Clear schematic sheet"
                detail="Removes all parts (undoable with Ctrl+Z)"
                onClick={() => {
                  store.clearAll();
                  close();
                }}
              />
            </>
          )}
        </Menu>
      </div>

      {/* Simulation Transport Deck */}
      <div className="flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-0.5" role="group" aria-label="Simulation">
        <button
          type="button"
          className={`btn btn-sm ${running ? "btn-active" : "btn-primary"}`}
          onClick={store.toggleRun}
          aria-pressed={running}
          title="Run / pause automatic clock (F5)"
        >
          <Icon name={running ? "pause" : "play"} size={14} />
          {running ? "Pause" : "Run"}
        </button>
        <button type="button" className="btn btn-sm" onClick={store.step} title="Advance one clock transition (F6)">
          <Icon name="step" size={14} />
          <span className="hidden sm:inline">Step</span>
        </button>
        <IconButton icon="reset" label="Reset flip-flops, memories and latches" onClick={store.resetSim} />
        <label className="hidden items-center gap-1 px-1 font-mono text-[11px] font-bold text-[var(--muted)] xl:flex" title="Clock frequency">
          <span className="w-10 text-right tabular-nums text-[var(--text)]">{hz}Hz</span>
          <input
            type="range"
            min={80}
            max={1500}
            step={20}
            value={1580 - speedMs}
            onChange={(e) => store.setSpeed(1580 - Number(e.target.value))}
            className="h-1.5 w-14 cursor-pointer accent-[var(--accent)]"
            aria-label="Clock speed"
          />
        </label>
      </div>

      <div className="hidden sm:flex items-center gap-1" role="group" aria-label="History">
        <IconButton icon="undo" label="Undo (Ctrl+Z)" onClick={store.undo} disabled={!canUndo} />
        <IconButton icon="redo" label="Redo (Ctrl+Y)" onClick={store.redo} disabled={!canRedo} />
      </div>

      {/* Right Mode & Appearance Controls */}
      <div className="ml-auto flex items-center gap-1">
        {/* Segmented 2D / 3D Switch */}
        <div className="hidden md:flex items-center rounded-md border border-[var(--border)] bg-[var(--panel-2)] p-0.5" role="group" aria-label="Workspace view mode">
          <button
            type="button"
            onClick={() => store.setView3d(false)}
            aria-pressed={!view3d}
            className={`rounded px-2 py-1 text-xs font-extrabold transition ${!view3d ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "text-[var(--muted)] hover:text-[var(--text)]"}`}
          >
            2D CAD
          </button>
          <button
            type="button"
            disabled={!glOk}
            onClick={() => store.setView3d(true)}
            aria-pressed={view3d}
            title={glOk ? "Explore 3D architecture & signal flow" : "WebGL unavailable on this device"}
            className={`rounded px-2 py-1 text-xs font-extrabold transition disabled:opacity-40 ${view3d ? "bg-[var(--accent)] text-[var(--accent-ink)]" : "text-[var(--muted)] hover:text-[var(--text)]"}`}
          >
            3D View
          </button>
        </div>
        <span className="md:hidden">
          <IconButton
            icon="cube"
            label={glOk ? (view3d ? "Back to 2D schematic" : "Open 3D explainer") : "3D needs WebGL"}
            active={view3d}
            disabled={!glOk}
            onClick={() => store.setView3d(!view3d)}
          />
        </span>

        <button
          type="button"
          className={`btn btn-sm ${dock ? "btn-active" : ""}`}
          onClick={() => store.setDock(!dock)}
          aria-pressed={dock}
          aria-label={dock ? "Hide the logic analyser" : "Show the logic analyser"}
          title="Toggle Logic Analyser"
        >
          <Icon name="wave" size={15} />
          <span className="hidden xl:inline">Analyser</span>
          {probes.length > 0 && (
            <span className="rounded-full bg-[var(--accent)] px-1.5 font-mono text-[10px] font-extrabold text-[var(--accent-ink)]">
              {probes.length}
            </span>
          )}
        </button>

        <IconButton icon={theme === "dark" ? "sun" : "moon"} label={theme === "dark" ? "Switch to the light theme" : "Switch to the dark theme"} onClick={() => store.setTheme(theme === "dark" ? "light" : "dark")} />
        <span className="hidden sm:inline-flex">
          <IconButton icon="contrast" label={highContrast ? "High-contrast mode ON (click for standard contrast)" : "Enable high-contrast mode"} active={highContrast} onClick={() => store.setHighContrast(!highContrast)} />
        </span>
        <span className="hidden sm:inline-flex">
          <IconButton icon="help" label="Keyboard shortcuts & logic reference (?)" onClick={() => store.setModal("shortcuts")} />
        </span>
        <IconButton icon="book" label={guideOpen ? "Hide the guide panel" : "Show the guide panel"} active={guideOpen} onClick={onToggleGuide} />
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void importFile(f);
          e.target.value = "";
        }}
      />
    </header>
  );
}
