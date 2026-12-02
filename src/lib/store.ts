"use client";

/**
 * store.ts — the single client-side store for the workspace: the circuit
 * document, selection, undo/redo, viewport, the latest simulation result,
 * waveform samples and guided-lab progress.
 *
 * Circuit objects are treated as immutable: every edit builds a new object, so
 * history entries are cheap references and geometry can be cached per object.
 */
import { create } from "zustand";
import { COMPONENTS, defaultParams, getPins, str, type CompState, type Params } from "./components";
import {
  circuitBounds,
  emptyCircuit,
  normaliseCircuit,
  pruneWires,
  snap,
  uid,
  type Circuit,
  type CompInstance,
  type PinRef,
  type Wire,
} from "./circuit";
import { simulate, type SimResult } from "./simulate";
import { grade, type GradeResult, type LabCheck } from "./grading";
import { buildScaffold, getLab, labsForTrack, restrictionIssues, type TrackId } from "./labs";
import type { Bit, Bus } from "./logic";

export const HISTORY_LIMIT = 100;
export const WAVE_LIMIT = 256;
export const STORAGE_KEY = "logiclab:workspace:v3";
export type AlignMode = "left" | "centerX" | "top" | "centerY" | "distX" | "distY";
export type ModalKind = null | "tools" | "shortcuts" | "command";
export type ToolsTab = "truth" | "kmap" | "verilog" | "expr";

/** localStorage can throw (private mode, sandboxed iframes) — never let it crash the app. */
export const safeStorage = {
  get(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): boolean {
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
};

export interface Viewport {
  zoom: number;
  x: number;
  y: number;
}
export interface Selection {
  comps: string[];
  wires: string[];
}
export type RightTab = "guide" | "inspector" | "checks";
export type Scene3D = "circuit" | "datapath" | "pipeline" | "memory";

const NO_SELECTION: Selection = { comps: [], wires: [] };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface LabStore {
  circuit: Circuit;
  selection: Selection;
  past: Circuit[];
  future: Circuit[];
  view: Viewport;
  canvasSize: { w: number; h: number };
  sim: SimResult | null;
  states: Record<string, CompState>;
  tick: number;
  running: boolean;
  speedMs: number;
  probes: string[];
  waveform: Record<string, Bus[]>;
  clipboard: { comps: CompInstance[]; wires: Wire[] } | null;
  pendingPin: PinRef | null;
  theme: "dark" | "light";
  highContrast: boolean;
  reducedMotion: boolean;
  showGrid: boolean;
  showMinimap: boolean;
  modal: ModalKind;
  toolsTab: ToolsTab;
  activeLabId: string | null;
  activeStep: number;
  completedSteps: Record<string, number[]>;
  checkResults: Record<string, GradeResult>;
  quizAnswers: Record<string, number>;
  labCircuits: Record<string, Circuit>;
  /** Active curriculum. */
  track: TrackId;
  /** Assignments the faculty selected for the term (syllabus: any 12 of 16). */
  termPlan: string[];
  /** Hand-recorded observation tables, keyed `labId:stepIndex`. */
  worksheets: Record<string, (number | null)[][]>;
  /** Pasted expressions, keyed `labId:stepIndex:target`. */
  exprAnswers: Record<string, string>;
  tab: RightTab;
  dock: boolean;
  view3d: boolean;
  scene3d: Scene3D;
  status: string;
  deviceKey: string;

  loadCircuit: (raw: unknown, status?: string) => boolean;
  commit: (next: Circuit) => void;
  pushHistory: (snapshot: Circuit) => void;
  rename: (name: string) => void;
  undo: () => void;
  redo: () => void;
  clearAll: () => void;

  addComponent: (type: string, x?: number, y?: number, params?: Params) => string;
  updateComponent: (id: string, patch: Partial<CompInstance>) => void;
  setParam: (id: string, key: string, value: string | number | boolean) => void;
  nudge: (dx: number, dy: number) => void;
  rotateSelection: () => void;
  deleteSelection: () => void;
  duplicateSelection: () => void;
  copySelection: () => void;
  paste: () => void;
  selectAll: () => void;
  addWire: (from: PinRef, to: PinRef) => boolean;
  deleteWire: (id: string) => void;
  makeSubcircuit: () => void;
  unpackSubcircuit: (id?: string) => void;
  alignSelection: (mode: AlignMode) => void;
  setPendingPin: (pin: PinRef | null) => void;

  select: (kind: "comp" | "wire", id: string, additive: boolean) => void;
  setSelection: (sel: Selection) => void;
  clearSelection: () => void;
  setView: (v: Partial<Viewport>) => void;
  zoomBy: (factor: number) => void;
  setCanvasSize: (w: number, h: number) => void;
  fitView: () => void;

  evaluate: () => void;
  step: () => void;
  toggleRun: () => void;
  setSpeed: (ms: number) => void;
  resetSim: () => void;
  toggleSwitch: (id: string) => void;

  toggleProbe: (key: string) => void;
  clearWaveform: () => void;

  startLab: (labId: string) => void;
  resetLab: () => void;
  exitLab: () => void;
  openExample: (raw: unknown, status?: string) => boolean;
  setStep: (i: number) => void;
  runCheck: (labId: string, stepIndex: number, check: LabCheck) => GradeResult;
  answerQuiz: (labId: string, qIndex: number, answer: number) => void;
  markStep: (labId: string, stepIndex: number) => void;
  setWorksheetCell: (key: string, rows: number, cols: number, r: number, c: number, value: number | null) => void;
  setExprAnswer: (key: string, value: string) => void;
  setTrack: (t: TrackId) => void;
  toggleTermPlan: (labId: string) => void;
  setTermPlan: (ids: string[]) => void;

  setTab: (t: RightTab) => void;
  setDock: (v: boolean) => void;
  setView3d: (v: boolean) => void;
  setScene3d: (s: Scene3D) => void;
  setTheme: (t: "dark" | "light") => void;
  setHighContrast: (v: boolean) => void;
  setReducedMotion: (v: boolean) => void;
  setShowGrid: (v: boolean) => void;
  setShowMinimap: (v: boolean) => void;
  setModal: (m: ModalKind) => void;
  openTools: (tab: ToolsTab) => void;
  setStatus: (s: string) => void;
}

/* ------------------------------------------------------------------ */

function run(circuit: Circuit, states: Record<string, CompState>, tick: number, prevNetValues?: Map<string, Bus>): SimResult {
  try {
    return simulate(circuit, { states, tick, prevNetValues });
  } catch (err) {
    console.error("[sim] fatal evaluation error", err);
    return simulate(emptyCircuit(), {});
  }
}

function sample(waveform: Record<string, Bus[]>, probes: string[], sim: SimResult): Record<string, Bus[]> {
  if (!probes.length) return waveform;
  const next: Record<string, Bus[]> = {};
  for (const key of probes) {
    const net = sim.netlist.netOfPin.get(key);
    const value = (net && sim.netValues.get(net.id)) ?? sim.pinValues.get(key) ?? sim.outValues.get(key) ?? [2 as Bit];
    const arr = [...(waveform[key] ?? []), value.slice()];
    next[key] = arr.length > WAVE_LIMIT ? arr.slice(arr.length - WAVE_LIMIT) : arr;
  }
  return next;
}

function cloneParts(comps: CompInstance[], wires: Wire[], dx: number, dy: number) {
  const map = new Map<string, string>();
  const outComps: CompInstance[] = comps.map((c) => {
    const id = uid("c");
    map.set(c.id, id);
    return { ...c, id, x: c.x + dx, y: c.y + dy, params: { ...c.params } };
  });
  const outWires: Wire[] = [];
  for (const w of wires) {
    const a = map.get(w.from.comp);
    const b = map.get(w.to.comp);
    if (a && b) outWires.push({ id: uid("w"), from: { comp: a, pin: w.from.pin }, to: { comp: b, pin: w.to.pin } });
  }
  return { comps: outComps, wires: outWires };
}

/** Give new I/O parts distinct signal names (A, B, C… / Y, Y2…). */
function uniqueLabel(circuit: Circuit, type: string, base: string): string {
  const used = new Set(circuit.components.map((c) => String(c.params.label ?? "")));
  if (type === "switch") {
    for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") if (!used.has(ch)) return ch;
  }
  if (!used.has(base)) return base;
  for (let i = 2; i < 500; i++) if (!used.has(`${base}${i}`)) return `${base}${i}`;
  return base;
}

function initialDeviceKey(): string {
  if (typeof window === "undefined") return "anonymous";
  const existing = safeStorage.get("logiclab:device");
  if (existing) return existing;
  const key = uid("dev");
  safeStorage.set("logiclab:device", key);
  return key;
}

const FIRST_LAB = "de-a1-boolean-functions";
const ALL_DE = labsForTrack("de2026").map((l) => l.id);
const bootLab = getLab(FIRST_LAB);
const bootCircuit = bootLab ? buildScaffold(bootLab) : emptyCircuit("Sandbox");
const bootSim = run(bootCircuit, {}, -1);

export const useLabStore = create<LabStore>((set, get) => ({
  circuit: bootCircuit,
  selection: NO_SELECTION,
  past: [],
  future: [],
  view: { zoom: 1, x: 60, y: 60 },
  canvasSize: { w: 900, h: 600 },
  sim: bootSim,
  states: bootSim.states,
  tick: 0,
  running: false,
  speedMs: 500,
  probes: [],
  waveform: {},
  clipboard: null,
  pendingPin: null,
  theme: "light",
  highContrast: true,
  reducedMotion: false,
  showGrid: true,
  showMinimap: true,
  modal: null,
  toolsTab: "truth",
  activeLabId: bootLab ? FIRST_LAB : null,
  activeStep: 0,
  completedSteps: {},
  checkResults: {},
  quizAnswers: {},
  labCircuits: {},
  track: "de2026",
  termPlan: ALL_DE,
  worksheets: {},
  exprAnswers: {},
  tab: "guide",
  dock: false,
  view3d: false,
  scene3d: "circuit",
  status: "Ready. Drag a part from the palette, then drag between pins to wire.",
  deviceKey: initialDeviceKey(),

  /* ---------------- document ---------------- */

  loadCircuit: (raw, status) => {
    const clean = normaliseCircuit(raw);
    if (!clean) {
      get().setStatus("That file is not a LogicLab circuit (it needs components and wires).");
      return false;
    }
    const circuit = pruneWires(clean);
    set({
      circuit,
      past: [],
      future: [],
      selection: NO_SELECTION,
      states: {},
      sim: null,
      tick: 0,
      probes: [],
      waveform: {},
      dock: false, // probes belong to the previous circuit, so the analyser closes with them
      running: false,
      pendingPin: null,
    });
    get().evaluate();
    get().fitView();
    get().setStatus(status ?? `Opened "${circuit.name}" — ${circuit.components.length} parts, ${circuit.wires.length} wires.`);
    return true;
  },

  commit: (next) => {
    set((s) => ({ circuit: next, past: [...s.past, s.circuit].slice(-HISTORY_LIMIT), future: [] }));
    get().evaluate();
  },

  pushHistory: (snapshot) => set((s) => ({ past: [...s.past, snapshot].slice(-HISTORY_LIMIT), future: [] })),

  rename: (name) => set((s) => ({ circuit: { ...s.circuit, name: name.slice(0, 160) } })),

  undo: () => {
    const { past, circuit, future } = get();
    if (!past.length) return get().setStatus("Nothing to undo.");
    set({ circuit: past[past.length - 1], past: past.slice(0, -1), future: [circuit, ...future].slice(0, HISTORY_LIMIT), selection: NO_SELECTION });
    get().evaluate();
    get().setStatus("Undone.");
  },

  redo: () => {
    const { past, circuit, future } = get();
    if (!future.length) return get().setStatus("Nothing to redo.");
    set({ circuit: future[0], future: future.slice(1), past: [...past, circuit].slice(-HISTORY_LIMIT), selection: NO_SELECTION });
    get().evaluate();
    get().setStatus("Redone.");
  },

  clearAll: () => {
    get().commit({ ...emptyCircuit(get().circuit.name), description: undefined });
    set({ selection: NO_SELECTION, probes: [], waveform: {} });
    get().setStatus("Canvas cleared (Ctrl+Z brings it back).");
  },

  /* ---------------- editing ---------------- */

  addComponent: (type, x, y, params) => {
    const def = COMPONENTS[type];
    if (!def) return "";
    const s = get();
    let px: number;
    let py: number;
    if (x === undefined || y === undefined) {
      // Palette click: drop at the centre of what the user is looking at.
      px = snap((s.canvasSize.w / 2 - s.view.x) / s.view.zoom - def.w / 2);
      py = snap((s.canvasSize.h / 2 - s.view.y) / s.view.zoom - def.h / 2);
      while (s.circuit.components.some((c) => Math.abs(c.x - px) < 20 && Math.abs(c.y - py) < 20)) {
        px += 30;
        py += 30;
      }
    } else {
      px = snap(x);
      py = snap(y);
    }
    const merged: Params = { ...defaultParams(def), ...(params ?? {}) };
    if (!params?.label && ["switch", "led", "probe"].includes(type)) {
      merged.label = uniqueLabel(s.circuit, type, String(merged.label ?? ""));
    }
    const id = uid("c");
    s.commit({ ...s.circuit, components: [...s.circuit.components, { id, type, x: px, y: py, rot: 0, params: merged }] });
    set({ selection: { comps: [id], wires: [] } });
    s.setStatus(`Added ${def.name}. Drag from one of its pins to wire it.`);
    return id;
  },

  updateComponent: (id, patch) => {
    const { circuit } = get();
    get().commit({ ...circuit, components: circuit.components.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  },

  setParam: (id, key, value) => {
    const { circuit } = get();
    const comp = circuit.components.find((c) => c.id === id);
    const def = comp ? COMPONENTS[comp.type] : undefined;
    if (!comp || !def) return;
    let v = value;
    const pd = def.params?.find((p) => p.name === key);
    if (pd?.kind === "number") {
      const n = Number(value);
      v = Number.isFinite(n) ? clamp(Math.round(n), pd.min ?? -1e9, pd.max ?? 1e9) : Number(pd.default);
    }
    const next: CompInstance = { ...comp, params: { ...comp.params, [key]: v }, label: key === "label" ? String(v) : comp.label };
    // Changing a width or fan-in can remove pins; drop wires that lost their pin.
    get().commit(pruneWires({ ...circuit, components: circuit.components.map((c) => (c.id === id ? next : c)) }));
  },

  nudge: (dx, dy) => {
    const { circuit, selection } = get();
    if (!selection.comps.length) return;
    const ids = new Set(selection.comps);
    get().commit({ ...circuit, components: circuit.components.map((c) => (ids.has(c.id) ? { ...c, x: c.x + dx, y: c.y + dy } : c)) });
  },

  rotateSelection: () => {
    const { circuit, selection } = get();
    if (!selection.comps.length) return;
    const ids = new Set(selection.comps);
    get().commit({
      ...circuit,
      components: circuit.components.map((c) => (ids.has(c.id) ? { ...c, rot: ((c.rot + 90) % 360) as 0 | 90 | 180 | 270 } : c)),
    });
    get().setStatus("Rotated 90°.");
  },

  deleteSelection: () => {
    const { circuit, selection, probes, waveform } = get();
    if (!selection.comps.length && !selection.wires.length) return;
    const comps = new Set(selection.comps);
    const wires = new Set(selection.wires);
    get().commit({
      ...circuit,
      components: circuit.components.filter((c) => !comps.has(c.id)),
      wires: circuit.wires.filter((w) => !wires.has(w.id) && !comps.has(w.from.comp) && !comps.has(w.to.comp)),
    });
    const keep = probes.filter((p) => !comps.has(p.slice(0, p.lastIndexOf("."))));
    const wf: Record<string, Bus[]> = {};
    for (const p of keep) wf[p] = waveform[p] ?? [];
    set({ selection: NO_SELECTION, probes: keep, waveform: wf });
    get().setStatus(`Deleted ${comps.size} part(s) and ${wires.size} wire(s).`);
  },

  duplicateSelection: () => {
    const { circuit, selection } = get();
    if (!selection.comps.length) return;
    const ids = new Set(selection.comps);
    const src = circuit.components.filter((c) => ids.has(c.id));
    const inner = circuit.wires.filter((w) => ids.has(w.from.comp) && ids.has(w.to.comp));
    const copy = cloneParts(src, inner, 40, 40);
    get().commit({ ...circuit, components: [...circuit.components, ...copy.comps], wires: [...circuit.wires, ...copy.wires] });
    set({ selection: { comps: copy.comps.map((c) => c.id), wires: [] } });
    get().setStatus(`Duplicated ${copy.comps.length} part(s).`);
  },

  copySelection: () => {
    const { circuit, selection } = get();
    if (!selection.comps.length) return;
    const ids = new Set(selection.comps);
    set({
      clipboard: {
        comps: circuit.components.filter((c) => ids.has(c.id)),
        wires: circuit.wires.filter((w) => ids.has(w.from.comp) && ids.has(w.to.comp)),
      },
    });
    get().setStatus(`Copied ${ids.size} part(s). Ctrl+V pastes.`);
  },

  paste: () => {
    const { circuit, clipboard } = get();
    if (!clipboard?.comps.length) return get().setStatus("Clipboard is empty — select parts and press Ctrl+C first.");
    const copy = cloneParts(clipboard.comps, clipboard.wires, 40, 40);
    get().commit({ ...circuit, components: [...circuit.components, ...copy.comps], wires: [...circuit.wires, ...copy.wires] });
    // Offset the clipboard too, so repeated pastes cascade instead of stacking.
    set({ selection: { comps: copy.comps.map((c) => c.id), wires: [] }, clipboard: { comps: clipboard.comps.map((c) => ({ ...c, x: c.x + 40, y: c.y + 40 })), wires: clipboard.wires } });
    get().setStatus(`Pasted ${copy.comps.length} part(s).`);
  },

  selectAll: () => set((s) => ({ selection: { comps: s.circuit.components.map((c) => c.id), wires: [] } })),

  addWire: (from, to) => {
    const { circuit } = get();
    if (from.comp === to.comp && from.pin === to.pin) return false;
    const compA = circuit.components.find((c) => c.id === from.comp);
    const compB = circuit.components.find((c) => c.id === to.comp);
    const defA = compA ? COMPONENTS[compA.type] : undefined;
    const defB = compB ? COMPONENTS[compB.type] : undefined;
    if (!compA || !compB || !defA || !defB) return false;
    const pinA = getPins(defA, compA.params).find((p) => p.name === from.pin);
    const pinB = getPins(defB, compB.params).find((p) => p.name === to.pin);
    if (!pinA || !pinB) return false;
    if (pinA.dir === "out" && pinB.dir === "out") {
      get().setStatus("Two outputs cannot be wired directly together — connect each of them to the input they drive instead.");
      return false;
    }
    const dup = circuit.wires.some(
      (w) =>
        (w.from.comp === from.comp && w.from.pin === from.pin && w.to.comp === to.comp && w.to.pin === to.pin) ||
        (w.to.comp === from.comp && w.to.pin === from.pin && w.from.comp === to.comp && w.from.pin === to.pin),
    );
    if (dup) return false;
    get().commit({ ...circuit, wires: [...circuit.wires, { id: uid("w"), from, to }] });
    const wa = pinA.width ?? 1;
    const wb = pinB.width ?? 1;
    get().setStatus(
      wa !== wb
        ? `Connected, but the widths differ (${wa}-bit ↔ ${wb}-bit). See the Checks tab.`
        : `Connected ${defA.name}.${from.pin} to ${defB.name}.${to.pin}.`,
    );
    return true;
  },

  deleteWire: (id) => {
    const { circuit } = get();
    get().commit({ ...circuit, wires: circuit.wires.filter((w) => w.id !== id) });
    set({ selection: NO_SELECTION });
  },

  makeSubcircuit: () => {
    const { circuit, selection } = get();
    const ids = new Set(selection.comps);
    const inner = circuit.components.filter((c) => ids.has(c.id));
    if (!inner.length) return get().setStatus("Select the parts to group first (drag a box around them).");
    const byId = new Map(circuit.components.map((c) => [c.id, c]));
    const pinOf = (ref: PinRef) => {
      const c = byId.get(ref.comp);
      const def = c ? COMPONENTS[c.type] : undefined;
      return c && def ? getPins(def, c.params).find((p) => p.name === ref.pin) : undefined;
    };

    const subId = uid("c");
    const body: CompInstance[] = inner.map((c) => ({ ...c, params: { ...c.params } }));
    const bodyWires: Wire[] = circuit.wires.filter((w) => ids.has(w.from.comp) && ids.has(w.to.comp)).map((w) => ({ ...w }));
    const outerWires: Wire[] = [];
    const inPorts = new Map<string, { id: string; index: number }>();
    const outPorts = new Map<string, { id: string; index: number }>();
    const minX = Math.min(...inner.map((c) => c.x));
    const minY = Math.min(...inner.map((c) => c.y));
    const maxX = Math.max(...inner.map((c) => c.x));

    // Every wire that crosses the selection boundary becomes a port, and the
    // outside end is re-attached to the matching pin of the new block.
    for (const w of circuit.wires) {
      const fromIn = ids.has(w.from.comp);
      const toIn = ids.has(w.to.comp);
      if (fromIn === toIn) continue;
      const inside = fromIn ? w.from : w.to;
      const outside = fromIn ? w.to : w.from;
      const insidePin = pinOf(inside);
      const outsideComp = byId.get(outside.comp);
      if (!insidePin || !outsideComp) continue;
      const width = insidePin.width ?? 1;
      const outsideName = str(outsideComp.params, "label", "");
      if (insidePin.dir === "in") {
        const k = `${outside.comp}.${outside.pin}`;
        let port = inPorts.get(k);
        if (!port) {
          port = { id: uid("p"), index: inPorts.size };
          inPorts.set(k, port);
          const name = outsideName || `IN${port.index}`;
          body.push({ id: port.id, type: "port_in", x: minX - 160, y: minY + port.index * 60, rot: 0, params: { label: name, width } });
          outerWires.push({ id: uid("w"), from: outside, to: { comp: subId, pin: `in_${port.index}` } });
        }
        bodyWires.push({ id: uid("w"), from: { comp: port.id, pin: "q" }, to: inside });
      } else {
        const k = `${inside.comp}.${inside.pin}`;
        let port = outPorts.get(k);
        if (!port) {
          port = { id: uid("p"), index: outPorts.size };
          outPorts.set(k, port);
          const name = outsideName || `OUT${port.index}`;
          body.push({ id: port.id, type: "port_out", x: maxX + 240, y: minY + port.index * 60, rot: 0, params: { label: name, width } });
          bodyWires.push({ id: uid("w"), from: inside, to: { comp: port.id, pin: "in" } });
        }
        outerWires.push({ id: uid("w"), from: { comp: subId, pin: `out_${port.index}` }, to: outside });
      }
    }

    const bodyDoc: Circuit = { version: 1, name: "Subcircuit", components: body, wires: bodyWires };
    const sub: CompInstance = { id: subId, type: "subcircuit", x: minX, y: minY, rot: 0, params: { label: "SUB", body: JSON.stringify(bodyDoc) } };
    get().commit({
      ...circuit,
      components: [...circuit.components.filter((c) => !ids.has(c.id)), sub],
      wires: [...circuit.wires.filter((w) => !ids.has(w.from.comp) && !ids.has(w.to.comp)), ...outerWires],
    });
    set({ selection: { comps: [subId], wires: [] } });
    get().setStatus(`Grouped ${inner.length} part(s) into a subcircuit with ${inPorts.size} input and ${outPorts.size} output port(s).`);
  },

  unpackSubcircuit: (targetId) => {
    const { circuit, selection } = get();
    const id = targetId ?? selection.comps[0];
    const sub = circuit.components.find((c) => c.id === id && c.type === "subcircuit");
    if (!sub) return get().setStatus("Select a subcircuit block first to unpack it.");
    let parsed: Circuit | null = null;
    try {
      parsed = normaliseCircuit(JSON.parse(str(sub.params, "body", "")));
    } catch {
      parsed = null;
    }
    if (!parsed) return get().setStatus("Subcircuit body is empty or invalid.");
    const innerComps = parsed.components.filter((c) => c.type !== "port_in" && c.type !== "port_out");
    if (!innerComps.length) return get().setStatus("Subcircuit has no internal parts to unpack.");
    const minX = Math.min(...innerComps.map((c) => c.x));
    const minY = Math.min(...innerComps.map((c) => c.y));
    const idMap = new Map<string, string>();
    const placed: CompInstance[] = innerComps.map((c) => {
      const nid = uid("c");
      idMap.set(c.id, nid);
      return { ...c, id: nid, x: snap(sub.x + (c.x - minX)), y: snap(sub.y + (c.y - minY)), params: { ...c.params } };
    });
    const internalWires: Wire[] = [];
    for (const w of parsed.wires) {
      const a = idMap.get(w.from.comp);
      const b = idMap.get(w.to.comp);
      if (a && b) internalWires.push({ id: uid("w"), from: { comp: a, pin: w.from.pin }, to: { comp: b, pin: w.to.pin } });
    }
    get().commit({
      ...circuit,
      components: [...circuit.components.filter((c) => c.id !== sub.id), ...placed],
      wires: [...circuit.wires.filter((w) => w.from.comp !== sub.id && w.to.comp !== sub.id), ...internalWires],
    });
    set({ selection: { comps: placed.map((c) => c.id), wires: [] } });
    get().setStatus(`Unpacked ${placed.length} part(s) from subcircuit.`);
  },

  alignSelection: (mode) => {
    const { circuit, selection } = get();
    if (selection.comps.length < 2) return;
    const ids = new Set(selection.comps);
    const chosen = circuit.components.filter((c) => ids.has(c.id));
    const patches = new Map<string, { x: number; y: number }>();

    if (mode === "left") {
      const x = Math.min(...chosen.map((c) => c.x));
      chosen.forEach((c) => patches.set(c.id, { x: snap(x), y: c.y }));
    } else if (mode === "top") {
      const y = Math.min(...chosen.map((c) => c.y));
      chosen.forEach((c) => patches.set(c.id, { x: c.x, y: snap(y) }));
    } else if (mode === "centerX") {
      const avg = chosen.reduce((s, c) => s + c.x, 0) / chosen.length;
      chosen.forEach((c) => patches.set(c.id, { x: snap(avg), y: c.y }));
    } else if (mode === "centerY") {
      const avg = chosen.reduce((s, c) => s + c.y, 0) / chosen.length;
      chosen.forEach((c) => patches.set(c.id, { x: c.x, y: snap(avg) }));
    } else if (mode === "distX" && chosen.length >= 3) {
      const sorted = [...chosen].sort((a, b) => a.x - b.x);
      const lo = sorted[0].x;
      const hi = sorted[sorted.length - 1].x;
      const step = (hi - lo) / (sorted.length - 1);
      sorted.forEach((c, i) => patches.set(c.id, { x: snap(lo + i * step), y: c.y }));
    } else if (mode === "distY" && chosen.length >= 3) {
      const sorted = [...chosen].sort((a, b) => a.y - b.y);
      const lo = sorted[0].y;
      const hi = sorted[sorted.length - 1].y;
      const step = (hi - lo) / (sorted.length - 1);
      sorted.forEach((c, i) => patches.set(c.id, { x: c.x, y: snap(lo + i * step) }));
    }
    if (!patches.size) return;
    get().commit({
      ...circuit,
      components: circuit.components.map((c) => (patches.has(c.id) ? { ...c, ...patches.get(c.id)! } : c)),
    });
    get().setStatus(`Aligned ${chosen.length} parts.`);
  },

  setPendingPin: (pin) => set({ pendingPin: pin }),

  /* ---------------- selection & view ---------------- */

  select: (kind, id, additive) => {
    const cur = get().selection;
    const toggle = (list: string[]) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
    if (kind === "comp") set({ selection: additive ? { comps: toggle(cur.comps), wires: cur.wires } : { comps: [id], wires: [] } });
    else set({ selection: additive ? { comps: cur.comps, wires: toggle(cur.wires) } : { comps: [], wires: [id] } });
  },
  setSelection: (sel) => set({ selection: sel }),
  clearSelection: () => set({ selection: NO_SELECTION }),
  setView: (v) => set((s) => ({ view: { ...s.view, ...v } })),

  zoomBy: (factor) => {
    const { view, canvasSize } = get();
    const zoom = clamp(view.zoom * factor, 0.2, 4);
    const cx = canvasSize.w / 2;
    const cy = canvasSize.h / 2;
    const wx = (cx - view.x) / view.zoom;
    const wy = (cy - view.y) / view.zoom;
    set({ view: { zoom, x: cx - wx * zoom, y: cy - wy * zoom } });
  },

  setCanvasSize: (w, h) => set({ canvasSize: { w, h } }),

  fitView: () => {
    const { circuit, canvasSize } = get();
    const b = circuitBounds(circuit);
    const bw = Math.max(160, b.maxX - b.minX);
    const bh = Math.max(120, b.maxY - b.minY);
    const pad = Math.min(64, canvasSize.w * 0.08);
    const zoom = clamp(Math.min((canvasSize.w - pad * 2) / bw, (canvasSize.h - pad * 2) / bh), 0.25, 1.2);
    set({ view: { zoom, x: (canvasSize.w - bw * zoom) / 2 - b.minX * zoom, y: (canvasSize.h - bh * zoom) / 2 - b.minY * zoom } });
  },

  /* ---------------- simulation ---------------- */

  // Re-solve without advancing time (tick −1 never toggles a clock part).
  evaluate: () => {
    const { circuit, states, sim } = get();
    const next = run(circuit, states, -1, sim?.netValues);
    set({ sim: next, states: next.states });
  },

  // Advance exactly one clock transition.
  step: () => {
    const { circuit, states, tick, probes, waveform, sim } = get();
    const next = run(circuit, states, tick + 1, sim?.netValues);
    set({ tick: tick + 1, sim: next, states: next.states, waveform: sample(waveform, probes, next) });
  },

  toggleRun: () => {
    const running = !get().running;
    set({ running });
    get().setStatus(running ? "Running — Clock parts toggle automatically." : "Paused.");
  },
  setSpeed: (ms) => set({ speedMs: clamp(ms, 60, 2000) }),

  resetSim: () => {
    set({ states: {}, sim: null, tick: 0, waveform: {}, running: false });
    get().evaluate();
    get().setStatus("Simulation reset: flip-flops, memories and latches are back to their initial state.");
  },

  toggleSwitch: (id) => {
    const { states, circuit, probes, waveform } = get();
    const comp = circuit.components.find((c) => c.id === id);
    if (!comp || !COMPONENTS[comp.type]?.interactive) return;
    const cur = (states[id] as { value?: Bit } | undefined)?.value ?? 0;
    const value: Bit = cur === 1 ? 0 : 1;
    set({ states: { ...states, [id]: { ...(states[id] as object), value } } });
    get().evaluate();
    const sim = get().sim;
    if (sim && probes.length) set({ waveform: sample(waveform, probes, sim) }); // record input edges too
  },

  /* ---------------- probes ---------------- */

  toggleProbe: (key) => {
    const { probes, waveform, sim } = get();
    if (probes.includes(key)) {
      const wf = { ...waveform };
      delete wf[key];
      set({ probes: probes.filter((p) => p !== key), waveform: wf });
      get().setStatus("Probe removed.");
      return;
    }
    const next = [...probes, key];
    set({ probes: next, dock: true, waveform: sim ? { ...waveform, ...sample({ [key]: [] }, [key], sim) } : { ...waveform, [key]: [] } });
    get().setStatus("Probe added — toggle an input or press Step to record samples in the analyser.");
  },

  clearWaveform: () => set((s) => ({ waveform: Object.fromEntries(s.probes.map((p) => [p, [] as Bus[]])) })),

  /* ---------------- labs ---------------- */

  startLab: (labId) => {
    const lab = getLab(labId);
    if (!lab) return;
    const s = get();
    // Park the work of the lab we are leaving so it is there when we return.
    const stash = s.activeLabId ? { ...s.labCircuits, [s.activeLabId]: s.circuit } : s.labCircuits;
    const saved = s.activeLabId === labId ? s.circuit : stash[labId];
    set({ labCircuits: stash, activeLabId: labId, activeStep: 0, tab: "guide", view3d: false, track: lab.track });
    get().loadCircuit(
      saved ?? buildScaffold(lab),
      saved ? `Resumed Lab ${lab.index} where you left off.` : `Lab ${lab.index}: inputs and outputs are placed and labelled — build the logic in between.`,
    );
  },

  resetLab: () => {
    const lab = getLab(get().activeLabId ?? "");
    if (lab) get().loadCircuit(buildScaffold(lab), `Lab ${lab.index} scaffold restored.`);
  },

  exitLab: () => {
    const s = get();
    if (!s.activeLabId) return;
    set({ labCircuits: { ...s.labCircuits, [s.activeLabId]: s.circuit }, activeLabId: null });
    get().setStatus("Sandbox mode. Your lab work is saved and will be there when you reopen the lab.");
  },

  openExample: (raw, status) => {
    const s = get();
    if (s.activeLabId) set({ labCircuits: { ...s.labCircuits, [s.activeLabId]: s.circuit }, activeLabId: null });
    return get().loadCircuit(raw, status);
  },

  setStep: (i) => set({ activeStep: i }),

  runCheck: (labId, stepIndex, check) => {
    const lab = getLab(labId);
    const result = grade(get().circuit, check);
    const restricted = lab ? restrictionIssues(lab, get().circuit) : [];
    const final: GradeResult = restricted.length ? { ...result, passed: false, summary: `${restricted[0]}. ${result.summary}` } : result;
    set((s) => ({
      checkResults: { ...s.checkResults, [`${labId}:${stepIndex}`]: final },
      completedSteps: final.passed
        ? { ...s.completedSteps, [labId]: Array.from(new Set([...(s.completedSteps[labId] ?? []), stepIndex])) }
        : s.completedSteps,
    }));
    get().setStatus(final.summary);
    return final;
  },

  answerQuiz: (labId, qIndex, answer) => set((s) => ({ quizAnswers: { ...s.quizAnswers, [`${labId}:${qIndex}`]: answer } })),

  markStep: (labId, stepIndex) =>
    set((s) => ({ completedSteps: { ...s.completedSteps, [labId]: Array.from(new Set([...(s.completedSteps[labId] ?? []), stepIndex])) } })),

  setWorksheetCell: (key, rows, cols, r, c, value) =>
    set((s) => {
      const grid = (s.worksheets[key] ?? Array.from({ length: rows }, () => new Array<number | null>(cols).fill(null))).map((row) => row.slice());
      if (grid[r]) grid[r][c] = value;
      return { worksheets: { ...s.worksheets, [key]: grid } };
    }),

  setExprAnswer: (key, value) => set((s) => ({ exprAnswers: { ...s.exprAnswers, [key]: value.slice(0, 400) } })),

  setTrack: (t) => set({ track: t }),

  toggleTermPlan: (labId) =>
    set((s) => ({ termPlan: s.termPlan.includes(labId) ? s.termPlan.filter((id) => id !== labId) : [...s.termPlan, labId] })),

  setTermPlan: (ids) => set({ termPlan: ids }),

  /* ---------------- ui ---------------- */

  setTab: (t) => set({ tab: t }),
  setDock: (v) => set({ dock: v }),
  setView3d: (v) => set({ view3d: v }),
  setScene3d: (s) => set({ scene3d: s }),
  setTheme: (t) => set({ theme: t }),
  setHighContrast: (v) => set({ highContrast: v }),
  setReducedMotion: (v) => set({ reducedMotion: v }),
  setShowGrid: (v) => set({ showGrid: v }),
  setShowMinimap: (v) => set({ showMinimap: v }),
  setModal: (m) => set({ modal: m }),
  openTools: (tab) => set({ modal: "tools", toolsTab: tab }),
  setStatus: (s) => set({ status: s }),
}));

/* ---------------- persistence ---------------- */

export function serialiseWorkspace(): string {
  const s = useLabStore.getState();
  return JSON.stringify({
    version: 2,
    circuit: s.circuit,
    activeLabId: s.activeLabId,
    activeStep: s.activeStep,
    completedSteps: s.completedSteps,
    quizAnswers: s.quizAnswers,
    labCircuits: s.labCircuits,
    theme: s.theme,
    highContrast: s.highContrast,
    track: s.track,
    termPlan: s.termPlan,
    worksheets: s.worksheets,
    exprAnswers: s.exprAnswers,
    savedAt: new Date().toISOString(),
  });
}

export function saveWorkspace(): boolean {
  return safeStorage.set(STORAGE_KEY, serialiseWorkspace());
}

export function restoreWorkspace(raw: string): boolean {
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const circuit = normaliseCircuit(data.circuit);
    if (!circuit) return false;
    const labCircuits: Record<string, Circuit> = {};
    if (data.labCircuits && typeof data.labCircuits === "object") {
      for (const [k, v] of Object.entries(data.labCircuits as Record<string, unknown>)) {
        const c = normaliseCircuit(v);
        if (c && getLab(k)) labCircuits[k] = pruneWires(c);
      }
    }
    const labId = typeof data.activeLabId === "string" && getLab(data.activeLabId) ? data.activeLabId : null;
    useLabStore.setState({
      circuit: pruneWires(circuit),
      past: [],
      future: [],
      selection: NO_SELECTION,
      activeLabId: labId,
      activeStep: typeof data.activeStep === "number" ? data.activeStep : 0,
      completedSteps: (data.completedSteps as Record<string, number[]>) ?? {},
      quizAnswers: (data.quizAnswers as Record<string, number>) ?? {},
      labCircuits,
      theme: data.theme === "dark" ? "dark" : "light",
      highContrast: data.highContrast === false ? false : true,
      track: data.track === "coa" ? "coa" : labId ? (getLab(labId)?.track ?? "de2026") : "de2026",
      termPlan: Array.isArray(data.termPlan) ? (data.termPlan as unknown[]).filter((id): id is string => typeof id === "string" && Boolean(getLab(id))) : ALL_DE,
      worksheets: data.worksheets && typeof data.worksheets === "object" ? (data.worksheets as Record<string, (number | null)[][]>) : {},
      exprAnswers: data.exprAnswers && typeof data.exprAnswers === "object" ? (data.exprAnswers as Record<string, string>) : {},
      states: {},
      sim: null,
      tick: 0,
      probes: [],
      waveform: {},
    });
    useLabStore.getState().evaluate();
    useLabStore.getState().fitView();
    return true;
  } catch (err) {
    console.warn("[store] could not restore the saved workspace", err);
    return false;
  }
}
