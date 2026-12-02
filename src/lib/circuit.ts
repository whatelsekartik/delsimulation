/**
 * circuit.ts — circuit document, geometry, wire routing, netlist extraction,
 * design-rule checks and validation of untrusted circuit JSON.
 */
import { COMPONENTS, getPins, pinWidth, type CompDef, type Params, type PinDef, type Side } from "./components";

export const GRID = 10;
export const CIRCUIT_VERSION = 1;
export const MAX_PARTS = 2000;
const MAX_TEXT = 20000;

export interface Point {
  x: number;
  y: number;
}

export interface CompInstance {
  id: string;
  type: string;
  x: number;
  y: number;
  rot: 0 | 90 | 180 | 270;
  params: Params;
  label?: string;
}

export interface PinRef {
  comp: string;
  pin: string;
}

export interface Wire {
  id: string;
  from: PinRef;
  to: PinRef;
}

export interface Circuit {
  version: number;
  name: string;
  components: CompInstance[];
  wires: Wire[];
  description?: string;
}

export type Severity = "error" | "warning" | "info";

export interface Issue {
  code: string;
  severity: Severity;
  message: string;
  compId?: string;
  pinKey?: string;
  hint?: string;
}

export const pinKey = (comp: string, pin: string) => `${comp}.${pin}`;

export function uid(prefix = "c"): string {
  const rnd =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${rnd}`;
}

export function emptyCircuit(name = "Untitled circuit"): Circuit {
  return { version: CIRCUIT_VERSION, name, components: [], wires: [] };
}

export function cloneCircuit(c: Circuit): Circuit {
  return JSON.parse(JSON.stringify(c)) as Circuit;
}

export function snap(v: number, grid = GRID): number {
  return Math.round(v / grid) * grid;
}

/* ------------------------------------------------------------------ *
 * Geometry
 * ------------------------------------------------------------------ */

const SIDE_VEC: Record<Side, Point> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};

export function rotateVec(v: Point, rot: number): Point {
  switch (rot) {
    case 90:
      return { x: -v.y, y: v.x };
    case 180:
      return { x: -v.x, y: -v.y };
    case 270:
      return { x: v.y, y: -v.x };
    default:
      return v;
  }
}

/** Unrotated body size; grows to fit parameterised pin counts. */
export function sizeOf(def: CompDef, params: Params): { w: number; h: number } {
  let h = def.h;
  let w = def.w;
  for (const p of getPins(def, params)) {
    if (p.side === "left" || p.side === "right") h = Math.max(h, p.at + 20);
    else w = Math.max(w, p.at + 20);
  }
  return { w, h };
}

export function bboxSize(def: CompDef, params: Params, rot: number) {
  const { w, h } = sizeOf(def, params);
  return rot % 180 === 0 ? { w, h } : { w: h, h: w };
}

function pinLocal(def: CompDef, params: Params, pin: PinDef): Point {
  const { w, h } = sizeOf(def, params);
  switch (pin.side) {
    case "left":
      return { x: 0, y: pin.at };
    case "right":
      return { x: w, y: pin.at };
    case "top":
      return { x: pin.at, y: 0 };
    default:
      return { x: pin.at, y: h };
  }
}

/** World position of a pin of a placed (possibly rotated) component. */
export function pinWorld(comp: CompInstance, pin: PinDef): Point {
  const def = COMPONENTS[comp.type];
  if (!def) return { x: comp.x, y: comp.y };
  const { w, h } = sizeOf(def, comp.params);
  const bb = bboxSize(def, comp.params, comp.rot);
  const local = pinLocal(def, comp.params, pin);
  const d = rotateVec({ x: local.x - w / 2, y: local.y - h / 2 }, comp.rot);
  return { x: comp.x + bb.w / 2 + d.x, y: comp.y + bb.h / 2 + d.y };
}

/** Unit vector pointing away from the body at a pin (used by the router). */
export function pinDir(comp: CompInstance, pin: PinDef): Point {
  return rotateVec(SIDE_VEC[pin.side], comp.rot);
}

export function compBBox(comp: CompInstance): { x: number; y: number; w: number; h: number } {
  const def = COMPONENTS[comp.type];
  if (!def) return { x: comp.x, y: comp.y, w: 40, h: 40 };
  const bb = bboxSize(def, comp.params, comp.rot);
  return { x: comp.x, y: comp.y, w: bb.w, h: bb.h };
}

export function circuitBounds(circuit: Circuit): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of circuit.components) {
    const b = compBBox(c);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h + 18); // room for the label under the part
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 480, maxY: 320 };
  return { minX, minY, maxX, maxY };
}

/* ------------------------------------------------------------------ *
 * Orthogonal wire routing
 * ------------------------------------------------------------------ */

const STUB = 20;

function tidy(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && last.x === p.x && last.y === p.y) continue;
    const prev = out[out.length - 2];
    if (prev && last && ((prev.x === last.x && last.x === p.x) || (prev.y === last.y && last.y === p.y))) {
      out[out.length - 1] = p; // collinear: extend the previous segment
    } else {
      out.push(p);
    }
  }
  return out;
}

/**
 * Manhattan route between two pins. Each end leaves its part along the pin's
 * outward direction first, so wires never start by cutting through a body, and
 * feedback connections loop around instead of running backwards through it.
 */
export function routeWire(a: Point, b: Point, da?: Point, db?: Point): Point[] {
  const d1 = da ?? { x: 1, y: 0 };
  const d2 = db ?? { x: -d1.x, y: -d1.y };
  const a1 = { x: a.x + d1.x * STUB, y: a.y + d1.y * STUB };
  const b1 = { x: b.x + d2.x * STUB, y: b.y + d2.y * STUB };
  const pts: Point[] = [{ x: a.x, y: a.y }, a1];
  const h1 = d1.x !== 0;
  const h2 = d2.x !== 0;

  if (h1 && h2) {
    const facing = d1.x === -d2.x && (b1.x - a1.x) * d1.x >= 0;
    if (facing) {
      // Spread parallel wires over a few lanes so separate nets rarely overlap.
      // Lanes are ordered so neighbours fanning out the same way do not cross:
      // of two wires heading down, the lower source turns first (and vice versa).
      const lane = (((Math.round(a.y / 20) % 5) + 5) % 5) - 2;
      const order = (b1.y >= a1.y ? -1 : 1) * d1.x;
      const lo = Math.min(a1.x, b1.x);
      const hi = Math.max(a1.x, b1.x);
      const mx = Math.min(hi, Math.max(lo, snap((a1.x + b1.x) / 2) + order * lane * 10));
      pts.push({ x: mx, y: a1.y }, { x: mx, y: b1.y });
    } else {
      const my = Math.abs(a1.y - b1.y) >= 60 ? snap((a1.y + b1.y) / 2) : Math.min(a1.y, b1.y) - 50;
      pts.push({ x: a1.x, y: my }, { x: b1.x, y: my });
    }
  } else if (!h1 && !h2) {
    const facing = d1.y === -d2.y && (b1.y - a1.y) * d1.y >= 0;
    if (facing) {
      const my = snap((a1.y + b1.y) / 2);
      pts.push({ x: a1.x, y: my }, { x: b1.x, y: my });
    } else {
      const mx = Math.abs(a1.x - b1.x) >= 60 ? snap((a1.x + b1.x) / 2) : Math.min(a1.x, b1.x) - 50;
      pts.push({ x: mx, y: a1.y }, { x: mx, y: b1.y });
    }
  } else if (h1) {
    // horizontal start, vertical end: approach the target from its open side
    if ((a1.y - b1.y) * d2.y >= 0) pts.push({ x: b1.x, y: a1.y });
    else pts.push({ x: a1.x, y: b1.y });
  } else {
    if ((a1.x - b1.x) * d2.x >= 0) pts.push({ x: a1.x, y: b1.y });
    else pts.push({ x: b1.x, y: a1.y });
  }

  pts.push(b1, { x: b.x, y: b.y });
  return tidy(pts);
}

/* ------------------------------------------------------------------ *
 * Netlist
 * ------------------------------------------------------------------ */

export interface NetPin {
  comp: string;
  pin: string;
  dir: "in" | "out";
  width: number;
}

export interface Net {
  id: string;
  pins: NetPin[];
  wires: string[];
}

export interface Netlist {
  nets: Net[];
  netOfPin: Map<string, Net>;
  issues: Issue[];
}

class DSU {
  private parent = new Map<string, string>();
  find(x: string): string {
    if (!this.parent.has(x)) this.parent.set(x, x);
    let root = x;
    while (this.parent.get(root) !== root) root = this.parent.get(root)!;
    let cur = x;
    while (this.parent.get(cur) !== root) {
      const next = this.parent.get(cur)!;
      this.parent.set(cur, root);
      cur = next;
    }
    return root;
  }
  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

export function buildNetlist(circuit: Circuit): Netlist {
  const issues: Issue[] = [];
  const dsu = new DSU();
  const pinInfo = new Map<string, NetPin>();

  for (const comp of circuit.components) {
    const def = COMPONENTS[comp.type];
    if (!def) {
      issues.push({ code: "unknown-part", severity: "error", message: `Unknown component type "${comp.type}".`, compId: comp.id });
      continue;
    }
    for (const pin of getPins(def, comp.params)) {
      const key = pinKey(comp.id, pin.name);
      dsu.find(key);
      pinInfo.set(key, { comp: comp.id, pin: pin.name, dir: pin.dir, width: pinWidth(pin, comp.params) });
    }
  }

  for (const wire of circuit.wires) {
    const a = pinKey(wire.from.comp, wire.from.pin);
    const b = pinKey(wire.to.comp, wire.to.pin);
    if (!pinInfo.has(a) || !pinInfo.has(b)) {
      issues.push({
        code: "dangling-wire",
        severity: "error",
        message: "A wire is attached to a pin that no longer exists — delete it and re-route.",
        compId: pinInfo.has(a) ? wire.from.comp : wire.to.comp,
      });
      continue;
    }
    dsu.union(a, b);
  }

  const groups = new Map<string, Net>();
  for (const [key, info] of pinInfo) {
    const root = dsu.find(key);
    let net = groups.get(root);
    if (!net) {
      net = { id: root, pins: [], wires: [] };
      groups.set(root, net);
    }
    net.pins.push(info);
  }
  for (const wire of circuit.wires) {
    const a = pinKey(wire.from.comp, wire.from.pin);
    if (!pinInfo.has(a)) continue;
    groups.get(dsu.find(a))?.wires.push(wire.id);
  }

  const netOfPin = new Map<string, Net>();
  for (const net of groups.values()) for (const p of net.pins) netOfPin.set(pinKey(p.comp, p.pin), net);
  return { nets: [...groups.values()], netOfPin, issues };
}

/** Depth-first search for a cycle in the combinational dependency graph. */
function findCycle(graph: Map<string, Set<string>>): string[] {
  const colour = new Map<string, number>(); // 0 new, 1 on stack, 2 finished
  const stack: string[] = [];
  let found: string[] | null = null;
  const dfs = (node: string) => {
    if (found) return;
    colour.set(node, 1);
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      const c = colour.get(next) ?? 0;
      if (c === 1) {
        found = stack.slice(Math.max(0, stack.indexOf(next)));
        return;
      }
      if (c === 0) dfs(next);
      if (found) return;
    }
    stack.pop();
    colour.set(node, 2);
  };
  for (const node of graph.keys()) {
    if ((colour.get(node) ?? 0) === 0) dfs(node);
    if (found) break;
  }
  return found ?? [];
}

/** Static design-rule checks that do not need a simulation run. */
export function analyseCircuit(circuit: Circuit, netlist: Netlist): Issue[] {
  const issues: Issue[] = [...netlist.issues];
  const compById = new Map(circuit.components.map((c) => [c.id, c]));
  const nameOf = (id: string) => {
    const c = compById.get(id);
    if (!c) return id;
    const label = String(c.params.label ?? c.label ?? "");
    return label ? `${COMPONENTS[c.type]?.name ?? c.type} "${label}"` : (COMPONENTS[c.type]?.name ?? c.type);
  };

  for (const net of netlist.nets) {
    const drivers = net.pins.filter((p) => p.dir === "out");
    const readers = net.pins.filter((p) => p.dir === "in");
    if (drivers.length > 1) {
      issues.push({
        code: "multi-driver",
        severity: "warning",
        message: `${drivers.length} outputs share this net (${drivers.map((d) => nameOf(d.comp)).join(", ")}). It resolves to X unless exactly one drives at a time.`,
        compId: drivers[0].comp,
        hint: "Use tri-state buffers with mutually exclusive enables when several sources must share a wire.",
      });
    }
    if (net.pins.length > 1 && new Set(net.pins.map((p) => p.width)).size > 1) {
      issues.push({
        code: "width-mismatch",
        severity: "warning",
        message: `Bit-width mismatch on a net (${net.pins.map((p) => `${nameOf(p.comp)}.${p.pin}:${p.width}`).join(" ↔ ")}). The narrower side is zero-extended or truncated.`,
        compId: net.pins[0]?.comp,
        hint: "Give both parts the same width, or insert a Bus Splitter / Joiner.",
      });
    }
    if (readers.length > 0 && drivers.length === 0) {
      const single = net.pins.length === 1;
      issues.push({
        code: single ? "unconnected-input" : "floating-input",
        severity: "warning",
        message: single
          ? `${nameOf(readers[0].comp)}: input "${readers[0].pin}" is not connected — it reads X.`
          : `${readers.length} inputs are wired together but nothing drives them — they read X.`,
        compId: readers[0].comp,
        pinKey: pinKey(readers[0].comp, readers[0].pin),
        hint: "Connect it to a switch, a Constant (0/1) or the output of another part.",
      });
    }
  }

  // Structural feedback detection. Sequential parts break a loop because their
  // outputs depend on stored state, not directly on their inputs.
  const combinational = new Set(circuit.components.filter((c) => COMPONENTS[c.type] && !COMPONENTS[c.type].stateful).map((c) => c.id));
  const graph = new Map<string, Set<string>>();
  for (const net of netlist.nets) {
    for (const d of net.pins) {
      if (d.dir !== "out" || !combinational.has(d.comp)) continue;
      for (const r of net.pins) {
        if (r.dir !== "in" || r.comp === d.comp || !combinational.has(r.comp)) continue;
        if (!graph.has(d.comp)) graph.set(d.comp, new Set());
        graph.get(d.comp)!.add(r.comp);
      }
    }
  }
  const cycle = findCycle(graph);
  if (cycle.length) {
    issues.push({
      code: "feedback-loop",
      severity: "info",
      message: `Gate-level feedback: ${cycle.map((id) => COMPONENTS[compById.get(id)?.type ?? ""]?.name ?? id).join(" → ")} → back to start.`,
      compId: cycle[0],
      hint: "Cross-coupled gates are how latches are built, so this is fine if intended. Any other feedback path needs a flip-flop to break it.",
    });
  }
  return issues;
}

/* ------------------------------------------------------------------ *
 * Validation of untrusted documents (file import, share links, storage)
 * ------------------------------------------------------------------ */

const clampCoord = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(-100000, Math.min(100000, Math.round(n))) : 0;
};
const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/**
 * Turn arbitrary JSON into a well-formed Circuit, or null. Only primitive
 * parameter values survive, ids are de-duplicated and sizes are bounded, so a
 * hostile document can at worst produce an odd-looking circuit.
 */
export function normaliseCircuit(raw: unknown): Circuit | null {
  if (!raw || typeof raw !== "object") return null;
  const doc = raw as Record<string, unknown>;
  if (!Array.isArray(doc.components) || !Array.isArray(doc.wires)) return null;
  if (doc.components.length > MAX_PARTS || doc.wires.length > MAX_PARTS * 4) return null;

  const components: CompInstance[] = [];
  const seen = new Set<string>();
  for (const item of doc.components) {
    if (!item || typeof item !== "object") continue;
    const c = item as Record<string, unknown>;
    const id = text(c.id, 64);
    const type = text(c.type, 40);
    if (!id || !type || seen.has(id)) continue;
    seen.add(id);
    const params: Params = {};
    if (c.params && typeof c.params === "object" && !Array.isArray(c.params)) {
      for (const [k, v] of Object.entries(c.params as Record<string, unknown>).slice(0, 40)) {
        const key = k.slice(0, 40);
        if (typeof v === "number" && Number.isFinite(v)) params[key] = v;
        else if (typeof v === "boolean") params[key] = v;
        else if (typeof v === "string") params[key] = v.slice(0, MAX_TEXT);
      }
    }
    const rot = Number(c.rot);
    components.push({
      id,
      type,
      x: clampCoord(c.x),
      y: clampCoord(c.y),
      rot: rot === 90 || rot === 180 || rot === 270 ? rot : 0,
      params,
      label: typeof c.label === "string" ? c.label.slice(0, 60) : undefined,
    });
  }

  const wires: Wire[] = [];
  const wireIds = new Set<string>();
  for (const item of doc.wires) {
    if (!item || typeof item !== "object") continue;
    const w = item as Record<string, unknown>;
    const from = (w.from ?? {}) as Record<string, unknown>;
    const to = (w.to ?? {}) as Record<string, unknown>;
    const a = { comp: text(from.comp, 64), pin: text(from.pin, 40) };
    const b = { comp: text(to.comp, 64), pin: text(to.pin, 40) };
    if (!seen.has(a.comp) || !seen.has(b.comp) || !a.pin || !b.pin) continue;
    let id = text(w.id, 64) || uid("w");
    if (wireIds.has(id)) id = uid("w");
    wireIds.add(id);
    wires.push({ id, from: a, to: b });
  }

  return {
    version: CIRCUIT_VERSION,
    name: text(doc.name, 160) || "Untitled circuit",
    description: text(doc.description, 600) || undefined,
    components,
    wires,
  };
}

/** Drop wires whose pins no longer exist (e.g. after reducing a gate's fan-in). */
export function pruneWires(circuit: Circuit): Circuit {
  const pins = new Set<string>();
  for (const c of circuit.components) {
    const def = COMPONENTS[c.type];
    if (!def) continue;
    for (const p of getPins(def, c.params)) pins.add(pinKey(c.id, p.name));
  }
  const wires = circuit.wires.filter((w) => pins.has(pinKey(w.from.comp, w.from.pin)) && pins.has(pinKey(w.to.comp, w.to.pin)));
  return wires.length === circuit.wires.length ? circuit : { ...circuit, wires };
}
