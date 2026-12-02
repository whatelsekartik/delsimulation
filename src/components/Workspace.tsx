"use client";

/**
 * Workspace — the unified LogicLab studio:
 *   Parts Palette │ 2D Schematic CAD (or 3D Explainer) + Resizable Logic Analyser │ Guide / Inspector / DRC
 * Side panels collapse cleanly into drawers on tablets and phones.
 */
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import CircuitCanvas from "./editor/CircuitCanvas";
import Icon from "./editor/Icon";
import LabPanel from "./editor/LabPanel";
import Toolbar from "./editor/Toolbar";
import ToolsModal from "./editor/ToolsModal";
import { DiagnosticsPanel, InspectorPanel, PalettePanel, WaveformPanel } from "./editor/Panels";
import { useAutosave, useKeyboardShortcuts, useProgressSync, useReducedMotion, useRunLoop, useWorkspaceBoot } from "@/lib/hooks";
import { useLabStore, type RightTab } from "@/lib/store";

const View3D = dynamic(() => import("./editor/View3D"), {
  ssr: false,
  loading: () => (
    <div className="grid h-full place-items-center bg-[var(--canvas-bg)] text-xs font-semibold text-[var(--muted)]">
      Initialising 3D architecture explainer…
    </div>
  ),
});

const isDesktop = () => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;
const sideClass = (open: boolean | null) => (open === null ? "hidden lg:flex" : open ? "flex" : "hidden");

export default function Workspace() {
  useKeyboardShortcuts();
  useRunLoop();
  useReducedMotion();
  useAutosave();
  useWorkspaceBoot();
  useProgressSync();

  const tab = useLabStore((s) => s.tab);
  const dock = useLabStore((s) => s.dock);
  const view3d = useLabStore((s) => s.view3d);
  const sim = useLabStore((s) => s.sim);
  const circuit = useLabStore((s) => s.circuit);
  const tick = useLabStore((s) => s.tick);
  const running = useLabStore((s) => s.running);
  const status = useLabStore((s) => s.status);
  const setTab = useLabStore((s) => s.setTab);
  const setModal = useLabStore((s) => s.setModal);

  const [left, setLeft] = useState<boolean | null>(null);
  const [right, setRight] = useState<boolean | null>(null);
  const [desktop, setDesktop] = useState(true);
  const [dockHeight, setDockHeight] = useState(208);
  const resizeOrigin = useRef<{ startY: number; startH: number } | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const apply = () => setDesktop(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  const errors = sim?.issues.filter((i) => i.severity === "error").length ?? 0;
  const warnings = sim?.issues.filter((i) => i.severity === "warning").length ?? 0;
  const drawerOpen = left === true || right === true;

  const tabs: { id: RightTab; label: string; badge?: number; tone?: string }[] = [
    { id: "guide", label: "Lab Guide" },
    { id: "inspector", label: "Inspector" },
    {
      id: "checks",
      label: "DRC",
      badge: errors + warnings,
      tone: errors ? "bg-[var(--err-bg)] text-[var(--err-text)] border-[var(--err-border)]" : "bg-[var(--warn-bg)] text-[var(--warn-text)] border-[var(--warn-border)]",
    },
  ];

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      <Toolbar
        partsOpen={left ?? desktop}
        guideOpen={right ?? desktop}
        onToggleParts={() => setLeft((v) => !(v ?? isDesktop()))}
        onToggleGuide={() => setRight((v) => !(v ?? isDesktop()))}
      />

      <div className="relative flex min-h-0 flex-1">
        <aside
          className={`${sideClass(left)} absolute inset-y-0 left-0 z-30 w-68 flex-col border-r border-[var(--border)] bg-[var(--panel)] shadow-2xl lg:static lg:z-auto lg:w-64 lg:shadow-none`}
          aria-label="Parts palette"
        >
          <PalettePanel onPlaced={() => !isDesktop() && setLeft(false)} />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <main className="relative min-h-0 flex-1" aria-label={view3d ? "3D explainer" : "Schematic editor"}>
            {view3d ? (
              <View3D />
            ) : (
              <CircuitCanvas
                onInspect={() => {
                  setTab("inspector");
                  setRight(true);
                }}
              />
            )}
          </main>
          {dock && (
            <section
              style={{ height: dockHeight }}
              className="relative flex shrink-0 flex-col border-t border-[var(--border)]"
              aria-label="Logic analyser"
            >
              <div
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize logic analyser"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  resizeOrigin.current = { startY: e.clientY, startH: dockHeight };
                }}
                onPointerMove={(e) => {
                  if (!resizeOrigin.current) return;
                  const delta = resizeOrigin.current.startY - e.clientY;
                  setDockHeight(Math.max(130, Math.min(420, resizeOrigin.current.startH + delta)));
                }}
                onPointerUp={() => {
                  resizeOrigin.current = null;
                }}
                className="h-1.5 w-full cursor-row-resize bg-[var(--panel-3)] transition hover:bg-[var(--accent)]"
              />
              <div className="min-h-0 flex-1">
                <WaveformPanel />
              </div>
            </section>
          )}
        </div>

        <aside
          className={`${sideClass(right)} absolute inset-y-0 right-0 z-30 w-[min(92vw,390px)] flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-2xl lg:static lg:z-auto lg:w-[360px] lg:shadow-none xl:w-[390px]`}
          aria-label="Guide and properties"
        >
          <div className="flex border-b border-[var(--border)] bg-[var(--panel-2)]" role="tablist" aria-label="Side panel">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`flex flex-1 items-center justify-center gap-1.5 border-b-2 px-2 py-2 text-xs font-extrabold transition ${
                  tab === t.id
                    ? "border-[var(--accent)] bg-[var(--panel)] text-[var(--accent)]"
                    : "border-transparent text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                <span>{t.label}</span>
                {t.badge ? (
                  <span className={`rounded border px-1 font-mono text-[10px] font-extrabold tabular-nums ${t.tone}`}>
                    {t.badge}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-hidden" role="tabpanel">
            {tab === "guide" && <LabPanel />}
            {tab === "inspector" && <InspectorPanel />}
            {tab === "checks" && <DiagnosticsPanel />}
          </div>
        </aside>

        {drawerOpen && (
          <button
            type="button"
            className="absolute inset-0 z-20 bg-slate-950/45 lg:hidden"
            aria-label="Close the side panel"
            onClick={() => {
              if (left === true) setLeft(false);
              if (right === true) setRight(false);
            }}
          />
        )}
      </div>

      <footer className="flex items-center gap-x-3 border-t border-[var(--border)] bg-[var(--panel)] px-3 py-1 font-mono text-[11px] font-semibold text-[var(--muted)] tabular-nums">
        <span className={`flex shrink-0 items-center gap-1.5 font-extrabold ${running ? "text-[var(--wire-high)]" : "text-[var(--text)]"}`}>
          <span className={`inline-block h-2 w-2 rounded-full ${running ? "bg-[var(--wire-high)] pulse" : "bg-[var(--muted)]"}`} />
          {running ? "RUN" : "IDLE"} · t={tick}
        </span>

        <span className="hidden shrink-0 sm:inline">
          {circuit.components.length} parts · {circuit.wires.length} wires
        </span>

        <button
          type="button"
          onClick={() => {
            setTab("checks");
            setRight(true);
          }}
          className={`hidden shrink-0 rounded border px-1.5 py-0.2 text-[10.5px] font-extrabold md:inline-flex items-center gap-1 ${
            errors
              ? "border-[var(--err-border)] bg-[var(--err-bg)] text-[var(--err-text)]"
              : warnings
                ? "border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn-text)]"
                : "border-[var(--ok-border)] bg-[var(--ok-bg)] text-[var(--ok-text)]"
          }`}
        >
          <Icon name={errors || warnings ? "alert" : "check"} size={11} />
          {errors ? `${errors} error${errors > 1 ? "s" : ""}` : warnings ? `${warnings} warning${warnings > 1 ? "s" : ""}` : "DRC clean"}
        </button>

        <span className="min-w-0 flex-1 truncate font-sans font-semibold text-[var(--text)]" role="status" aria-live="polite">
          {status}
        </span>

        <button
          type="button"
          onClick={() => setModal("command")}
          className="hidden shrink-0 items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--panel-2)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--text)] hover:border-[var(--accent)] lg:inline-flex"
          title="Open Quick Command Palette"
        >
          <Icon name="search" size={11} /> Ctrl+K
        </button>

        <Link href="/labs" className="hidden shrink-0 font-sans font-bold text-[var(--accent)] underline-offset-2 hover:underline sm:inline">
          Syllabus →
        </Link>
      </footer>

      <ToolsModal />
    </div>
  );
}
