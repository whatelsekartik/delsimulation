/**
 * render.ts — canvas renderer and hit testing for the schematic editor.
 *
 * Designed for crisp Light + High-Contrast schematic drafting by default,
 * while supporting all four (light/dark × high/normal contrast) combinations.
 * Logic levels are ALWAYS encoded by colour + stroke weight/pattern + text.
 */
import { COMPONENTS, getPins, num, type CompDef } from "@/lib/components";
import {
  bboxSize,
  pinDir,
  pinKey,
  pinWorld,
  rotateVec,
  routeWire,
  sizeOf,
  type Circuit,
  type CompInstance,
  type Point,
  type Wire,
} from "@/lib/circuit";
import { busToString, toNumber, HI, ONE, UNK, ZERO, type Bit, type Bus } from "@/lib/logic";
import type { SimResult } from "@/lib/simulate";

/* ------------------------------------------------------------------ *
 * Themes
 * ------------------------------------------------------------------ */

export interface Theme {
  bg: string;
  dot: string;
  major: string;
  body: string;
  inset: string;
  stroke: string;
  text: string;
  muted: string;
  low: string;
  high: string;
  x: string;
  z: string;
  accent: string;
  danger: string;
  ink: string;
  shadow: string;
  strokeW: number;
}

const LIGHT_HC: Theme = {
  bg: "#fcfdff",
  dot: "#94a3b8",
  major: "#e2e8f0",
  body: "#ffffff",
  inset: "#eef2f7",
  stroke: "#0f172a",
  text: "#090d16",
  muted: "#1e293b",
  low: "#334155",
  high: "#007a3d",
  x: "#b44300",
  z: "#5b21b6",
  accent: "#0052cc",
  danger: "#b91c1c",
  ink: "#ffffff",
  shadow: "rgba(15, 23, 42, 0.10)",
  strokeW: 2,
};

const LIGHT: Theme = {
  bg: "#f8fafc",
  dot: "#cbd5e1",
  major: "#e8eef5",
  body: "#ffffff",
  inset: "#f1f5f9",
  stroke: "#475569",
  text: "#0f172a",
  muted: "#475569",
  low: "#64748b",
  high: "#0d9456",
  x: "#c25100",
  z: "#6d28d9",
  accent: "#026aa7",
  danger: "#dc2626",
  ink: "#ffffff",
  shadow: "rgba(15, 23, 42, 0.06)",
  strokeW: 1.65,
};

const DARK: Theme = {
  bg: "#090e1c",
  dot: "#1f2d4a",
  major: "#111a2e",
  body: "#131d33",
  inset: "#0b1222",
  stroke: "#6c84b2",
  text: "#eef3ff",
  muted: "#94a8cc",
  low: "#5d7196",
  high: "#34d399",
  x: "#fbbf24",
  z: "#c084fc",
  accent: "#38bdf8",
  danger: "#fb7185",
  ink: "#04150e",
  shadow: "rgba(0, 0, 0, 0.38)",
  strokeW: 1.65,
};

const DARK_HC: Theme = {
  bg: "#020409",
  dot: "#334155",
  major: "#111827",
  body: "#090f1d",
  inset: "#020409",
  stroke: "#f8fafc",
  text: "#ffffff",
  muted: "#e2e8f0",
  low: "#94a3b8",
  high: "#00ff9d",
  x: "#ffd000",
  z: "#d8b4fe",
  accent: "#5ce1ff",
  danger: "#ff5c77",
  ink: "#00140a",
  shadow: "rgba(0, 0, 0, 0.6)",
  strokeW: 2,
};

export function themeFor(theme: "dark" | "light", highContrast: boolean): Theme {
  if (theme === "dark") return highContrast ? DARK_HC : DARK;
  return highContrast ? LIGHT_HC : LIGHT;
}

export interface Viewport {
  zoom: number;
  x: number;
  y: number;
}

export function worldFromScreen(p: Point, view: Viewport): Point {
  return { x: (p.x - view.x) / view.zoom, y: (p.y - view.y) / view.zoom };
}

/** Representative bit of a bus: X and Z win over 0/1 so problems stay visible. */
export function busBit(b: Bus | undefined): Bit {
  if (!b || !b.length) return UNK;
  let hasZ = false;
  let hasOne = false;
  for (const bit of b) {
    if (bit === UNK) return UNK;
    if (bit === HI) hasZ = true;
    else if (bit === ONE) hasOne = true;
  }
  return hasZ ? HI : hasOne ? ONE : ZERO;
}

const bitText = (bit: Bit) => (bit === ONE ? "1" : bit === ZERO ? "0" : bit === UNK ? "X" : "Z");
const bitColour = (bit: Bit, t: Theme) => (bit === ONE ? t.high : bit === ZERO ? t.low : bit === UNK ? t.x : t.z);

/* ------------------------------------------------------------------ *
 * Geometry (cached per immutable circuit object)
 * ------------------------------------------------------------------ */

export interface PinGeo {
  comp: string;
  name: string;
  key: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  dir: "in" | "out";
  width: number;
  clock: boolean;
  /** "!" prefix = active low, drawn with an overbar. */
  label: string;
  showLabel: boolean;
}

export interface CompGeo {
  comp: CompInstance;
  def: CompDef;
  w: number;
  h: number;
  x: number;
  y: number;
  bw: number;
  bh: number;
  pins: PinGeo[];
  pin: Map<string, PinGeo>;
  label: string;
}

export interface WireGeo {
  wire: Wire;
  from: PinGeo;
  to: PinGeo;
  points: Point[];
}

export interface JunctionGeo {
  x: number;
  y: number;
  pinKey: string;
}

export interface Geometry {
  comps: CompGeo[];
  byId: Map<string, CompGeo>;
  wires: WireGeo[];
  junctions: JunctionGeo[];
}

const GEO_CACHE = new WeakMap<Circuit, Geometry>();

function pointOnSeg(p: Point, a: Point, b: Point): boolean {
  if (a.x === b.x && p.x === a.x) {
    const lo = Math.min(a.y, b.y);
    const hi = Math.max(a.y, b.y);
    return p.y >= lo && p.y <= hi;
  }
  if (a.y === b.y && p.y === a.y) {
    const lo = Math.min(a.x, b.x);
    const hi = Math.max(a.x, b.x);
    return p.x >= lo && p.x <= hi;
  }
  return false;
}

/** Orthogonal intersection of one horizontal and one vertical segment, if any. */
function segCross(a1: Point, a2: Point, b1: Point, b2: Point): Point | null {
  const aHoriz = a1.y === a2.y;
  const bHoriz = b1.y === b2.y;
  if (aHoriz === bHoriz) {
    // Check shared corner / T-touch on collinear segments
    if (aHoriz && a1.y === b1.y) {
      for (const p of [a1, a2]) if ((p.x !== b1.x || p.y !== b1.y) && (p.x !== b2.x || p.y !== b2.y) && pointOnSeg(p, b1, b2)) return p;
      for (const p of [b1, b2]) if ((p.x !== a1.x || p.y !== a1.y) && (p.x !== a2.x || p.y !== a2.y) && pointOnSeg(p, a1, a2)) return p;
    }
    if (!aHoriz && a1.x === b1.x) {
      for (const p of [a1, a2]) if ((p.x !== b1.x || p.y !== b1.y) && (p.x !== b2.x || p.y !== b2.y) && pointOnSeg(p, b1, b2)) return p;
      for (const p of [b1, b2]) if ((p.x !== a1.x || p.y !== a1.y) && (p.x !== a2.x || p.y !== a2.y) && pointOnSeg(p, a1, a2)) return p;
    }
    return null;
  }
  const h1 = aHoriz ? a1 : b1;
  const h2 = aHoriz ? a2 : b2;
  const v1 = aHoriz ? b1 : a1;
  const v2 = aHoriz ? b2 : a2;
  const x = v1.x;
  const y = h1.y;
  const inH = x >= Math.min(h1.x, h2.x) && x <= Math.max(h1.x, h2.x);
  const inV = y >= Math.min(v1.y, v2.y) && y <= Math.max(v1.y, v2.y);
  if (!inH || !inV) return null;
  // T-junction (endpoint of one segment lies strictly inside the other)
  const endH = (x === h1.x || x === h2.x) && y > Math.min(v1.y, v2.y) && y < Math.max(v1.y, v2.y);
  const endV = (y === v1.y || y === v2.y) && x > Math.min(h1.x, h2.x) && x < Math.max(h1.x, h2.x);
  return endH || endV ? { x, y } : null;
}

export function geometryOf(circuit: Circuit): Geometry {
  const hit = GEO_CACHE.get(circuit);
  if (hit) return hit;
  const comps: CompGeo[] = [];
  const byId = new Map<string, CompGeo>();
  for (const comp of circuit.components) {
    const def = COMPONENTS[comp.type];
    if (!def) continue;
    const { w, h } = sizeOf(def, comp.params);
    const bb = bboxSize(def, comp.params, comp.rot);
    const pins: PinGeo[] = [];
    const pin = new Map<string, PinGeo>();
    for (const p of getPins(def, comp.params)) {
      const pos = pinWorld(comp, p);
      const d = pinDir(comp, p);
      const g: PinGeo = {
        comp: comp.id,
        name: p.name,
        key: pinKey(comp.id, p.name),
        x: pos.x,
        y: pos.y,
        dx: d.x,
        dy: d.y,
        dir: p.dir,
        width: p.width ?? 1,
        clock: Boolean(p.clock),
        label: (p.label ?? p.name).toUpperCase(),
        showLabel: Boolean(p.label) || !p.clock,
      };
      pins.push(g);
      pin.set(p.name, g);
    }
    const g: CompGeo = { comp, def, w, h, x: comp.x, y: comp.y, bw: bb.w, bh: bb.h, pins, pin, label: String(comp.params.label ?? comp.label ?? "") };
    comps.push(g);
    byId.set(comp.id, g);
  }
  const wires: WireGeo[] = [];
  for (const wire of circuit.wires) {
    const a = byId.get(wire.from.comp)?.pin.get(wire.from.pin);
    const b = byId.get(wire.to.comp)?.pin.get(wire.to.pin);
    if (!a || !b) continue;
    wires.push({ wire, from: a, to: b, points: routeWire(a, b, { x: a.dx, y: a.dy }, { x: b.dx, y: b.dy }) });
  }

  // Compute solder junction dots where wires belonging to the same net branch
  const junctions: JunctionGeo[] = [];
  if (wires.length > 1 && wires.length <= 250) {
    const netlist = buildNetlistSafe(circuit);
    const wiresByNet = new Map<string, WireGeo[]>();
    for (const w of wires) {
      const nid = netlist.get(w.from.key);
      if (!nid) continue;
      const list = wiresByNet.get(nid) ?? [];
      list.push(w);
      wiresByNet.set(nid, list);
    }
    const seen = new Set<string>();
    const pinPositions = new Set<string>();
    for (const c of comps) for (const p of c.pins) pinPositions.add(`${p.x},${p.y}`);
    for (const list of wiresByNet.values()) {
      if (list.length < 2) continue;
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const wa = list[i].points;
          const wb = list[j].points;
          // Find first divergence point if they share a prefix from the same pin
          for (let ka = 1; ka < wa.length; ka++) {
            for (let kb = 1; kb < wb.length; kb++) {
              const pt = segCross(wa[ka - 1], wa[ka], wb[kb - 1], wb[kb]);
              if (pt) {
                const k = `${pt.x},${pt.y}`;
                if (!seen.has(k) && !pinPositions.has(k)) {
                  seen.add(k);
                  junctions.push({ x: pt.x, y: pt.y, pinKey: list[0].from.key });
                }
              }
            }
          }
          // Also check where two shared-prefix paths diverge at a bend
          for (let ka = 0; ka < wa.length; ka++) {
            for (let kb = 0; kb < wb.length; kb++) {
              if (wa[ka].x === wb[kb].x && wa[ka].y === wb[kb].y) {
                const k = `${wa[ka].x},${wa[ka].y}`;
                if (seen.has(k) || pinPositions.has(k)) continue;
                const dirs = new Set<string>();
                const addDir = (pts: Point[], idx: number) => {
                  if (idx > 0) dirs.add(`${Math.sign(pts[idx - 1].x - pts[idx].x)},${Math.sign(pts[idx - 1].y - pts[idx].y)}`);
                  if (idx + 1 < pts.length) dirs.add(`${Math.sign(pts[idx + 1].x - pts[idx].x)},${Math.sign(pts[idx + 1].y - pts[idx].y)}`);
                };
                addDir(wa, ka);
                addDir(wb, kb);
                if (dirs.size >= 3) {
                  seen.add(k);
                  junctions.push({ x: wa[ka].x, y: wa[ka].y, pinKey: list[0].from.key });
                }
              }
            }
          }
        }
      }
    }
  }

  const geo = { comps, byId, wires, junctions };
  GEO_CACHE.set(circuit, geo);
  return geo;
}

function buildNetlistSafe(circuit: Circuit): Map<string, string> {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    if (!parent.has(x)) parent.set(x, x);
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    return r;
  };
  for (const w of circuit.wires) {
    const a = pinKey(w.from.comp, w.from.pin);
    const b = pinKey(w.to.comp, w.to.pin);
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  }
  const out = new Map<string, string>();
  for (const k of parent.keys()) out.set(k, find(k));
  return out;
}

/* ------------------------------------------------------------------ *
 * Drawing helpers
 * ------------------------------------------------------------------ */

const TAU = Math.PI * 2;
const SANS = "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

const SHORT: Record<string, string> = {
  and: "AND", or: "OR", nand: "NAND", nor: "NOR", xor: "XOR", xnor: "XNOR",
  halfadder: "HA", fulladder: "FA", adder: "ADD", mux: "MUX", demux: "DEMUX", comparator: "CMP",
  dlatch: "D LATCH", srlatch: "SR", dff: "D FF", tff: "T FF", jkff: "JK FF", register: "REG",
  counter: "CTR", shiftreg: "SHIFT", ram: "RAM", rom: "ROM", cache: "CACHE", alu: "ALU", alu1: "ALU", micro_cpu: "CPU",
  splitter_in: "JOIN", splitter_out: "SPLIT",
  ic74151: "74151", ic74153: "74153", ic74138: "74138", ic74148: "74148", ic7476: "7476", ic7490: "7490",
};

const IC_SUB: Record<string, string> = {
  ic74151: "8:1 MUX",
  ic74153: "DUAL 4:1",
  ic74138: "3:8 DEC",
  ic74148: "8:3 ENC",
  ic7476: "MS-JK ↓",
  ic7490: "DECADE",
};

/** Segment sets for hex digits 0–F. */
const SEGMENTS: Record<number, string> = {
  0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgedc", 7: "abc",
  8: "abcdefg", 9: "abcdfg", 10: "abcefg", 11: "fedcg", 12: "afed", 13: "bcdeg", 14: "afedg", 15: "afeg",
};

/** Draw a pin / label text; a leading "!" means active low and adds an overbar. */
function drawLabelText(ctx: CanvasRenderingContext2D, raw: string, x: number, y: number) {
  const bar = raw.startsWith("!");
  const text = bar ? raw.slice(1) : raw;
  ctx.fillText(text, x, y);
  if (!bar) return;
  const w = ctx.measureText(text).width;
  const x0 = ctx.textAlign === "left" ? x : ctx.textAlign === "right" ? x - w : x - w / 2;
  const top = ctx.textBaseline === "top" ? y - 1 : ctx.textBaseline === "bottom" ? y - 10 : y - 6;
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle as string;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(x0, top);
  ctx.lineTo(x0 + w, top);
  ctx.stroke();
  ctx.restore();
}

const LEAD: Record<string, number> = { gate: 24, alu: 30, led: 9 };

function subtitle(g: CompGeo): string {
  const p = g.comp.params;
  if (IC_SUB[g.def.type]) return IC_SUB[g.def.type];
  switch (g.def.type) {
    case "ram":
    case "rom":
      return `${1 << num(p, "addrWidth", 3)}×${num(p, "dataWidth", 4)}`;
    case "cache":
      return `${num(p, "lines", 4)}L`;
    case "micro_cpu":
      return `${num(p, "width", 8)}-bit`;
    case "mux":
      return `${1 << num(p, "selects", 2)}:1`;
    case "demux":
      return `1:${1 << num(p, "selects", 2)}`;
    case "alu1":
      return "1-bit";
    default: {
      const w = num(p, "width", 0);
      return w > 1 ? `${w}-bit` : "";
    }
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const k = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}

function trace(ctx: CanvasRenderingContext2D, pts: Point[]) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
}

function wireStyle(bit: Bit, bus: boolean, t: Theme): { colour: string; width: number; dash: number[] } {
  const extra = bus ? 1.8 : 0;
  if (bit === ONE) return { colour: t.high, width: 2.9 + extra, dash: [] };
  if (bit === ZERO) return { colour: t.low, width: 2.0 + extra, dash: [] };
  if (bit === UNK) return { colour: t.x, width: 2.4 + extra, dash: [6, 4] };
  return { colour: t.z, width: 2.1 + extra, dash: [2, 5] };
}

/** Body outline in unrotated local space (origin = top-left of the part). */
function drawBody(ctx: CanvasRenderingContext2D, g: CompGeo, t: Theme, value: Bus | undefined) {
  const { w, h, def } = g;
  const stroke = () => {
    ctx.fill();
    ctx.stroke();
  };
  switch (def.shape) {
    case "gate": {
      const sym = def.symbol ?? "and";
      const L = 12;
      const R = w - 12;
      const top = sym === "not" || sym === "buf" || sym === "tristate" ? 6 : 8;
      const bot = h - top;
      const cy = h / 2;
      const bubble = sym === "nand" || sym === "nor" || sym === "xnor" || sym === "not";
      const tip = bubble ? R - 10 : R;
      ctx.beginPath();
      if (sym === "and" || sym === "nand") {
        const r = (bot - top) / 2;
        ctx.moveTo(L, top);
        ctx.lineTo(tip - r, top);
        ctx.arc(tip - r, cy, r, -Math.PI / 2, Math.PI / 2);
        ctx.lineTo(L, bot);
        ctx.closePath();
      } else if (sym === "not" || sym === "buf" || sym === "tristate") {
        ctx.moveTo(L, top);
        ctx.lineTo(L, bot);
        ctx.lineTo(tip, cy);
        ctx.closePath();
      } else {
        ctx.moveTo(L, top);
        ctx.quadraticCurveTo(L + (tip - L) * 0.62, top, tip, cy);
        ctx.quadraticCurveTo(L + (tip - L) * 0.62, bot, L, bot);
        ctx.quadraticCurveTo(L + 16, cy, L, top);
        ctx.closePath();
      }
      stroke();
      if (sym === "xor" || sym === "xnor") {
        ctx.save();
        ctx.shadowColor = "transparent";
        ctx.beginPath();
        ctx.moveTo(L - 7, top);
        ctx.quadraticCurveTo(L + 9, cy, L - 7, bot);
        ctx.stroke();
        ctx.restore();
      }
      if (bubble) {
        ctx.beginPath();
        ctx.arc(tip + 5, cy, 5, 0, TAU);
        stroke();
      }
      break;
    }
    case "alu": {
      const cut = Math.min(26, h / 5);
      ctx.beginPath();
      ctx.moveTo(14, 6);
      ctx.lineTo(w - 14, 6 + cut);
      ctx.lineTo(w - 14, h - 6 - cut);
      ctx.lineTo(14, h - 8 - cut / 2);
      ctx.lineTo(22, h / 2);
      ctx.lineTo(14, 8 + cut / 2);
      ctx.closePath();
      stroke();
      break;
    }
    case "chip": {
      roundRect(ctx, 6, 6, w - 12, h - 12, 6);
      stroke();
      ctx.save();
      ctx.shadowColor = "transparent";
      ctx.beginPath();
      ctx.arc(20, 6, 5, 0, Math.PI);
      ctx.stroke();
      ctx.restore();
      break;
    }
    case "led": {
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, Math.min(w, h) / 2 - 6, 0, TAU);
      stroke();
      break;
    }
    case "seg7": {
      roundRect(ctx, 6, 6, w - 12, h - 12, 7);
      stroke();
      ctx.save();
      ctx.shadowColor = "transparent";
      ctx.fillStyle = "#0b0f19";
      roundRect(ctx, 22, 12, w - 34, h - 24, 5);
      ctx.fill();
      ctx.restore();
      break;
    }
    case "port": {
      ctx.beginPath();
      ctx.moveTo(6, 8);
      ctx.lineTo(w - 18, 8);
      ctx.lineTo(w - 6, h / 2);
      ctx.lineTo(w - 18, h - 8);
      ctx.lineTo(6, h - 8);
      ctx.closePath();
      stroke();
      break;
    }
    case "probe": {
      roundRect(ctx, 6, 6, w - 12, h - 12, 6);
      stroke();
      ctx.save();
      ctx.shadowColor = "transparent";
      ctx.fillStyle = t.inset;
      roundRect(ctx, 10, 10, w - 20, h - 20, 3.5);
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = t.dot;
      ctx.stroke();
      ctx.restore();
      break;
    }
    case "clock": {
      roundRect(ctx, 6, 6, w - 12, h - 12, 8);
      stroke();
      ctx.save();
      ctx.shadowColor = "transparent";
      ctx.strokeStyle = bitColour(busBit(value), t);
      ctx.lineWidth = 2.2;
      const y0 = h / 2 + 5;
      const y1 = h / 2 - 5;
      ctx.beginPath();
      ctx.moveTo(14, y0);
      ctx.lineTo(21, y0);
      ctx.lineTo(21, y1);
      ctx.lineTo(29, y1);
      ctx.lineTo(29, y0);
      ctx.lineTo(37, y0);
      ctx.lineTo(37, y1);
      ctx.lineTo(45, y1);
      ctx.stroke();
      ctx.restore();
      break;
    }
    default: {
      roundRect(ctx, 6, 6, w - 12, h - 12, def.shape === "switch" ? 9 : 6);
      stroke();
    }
  }
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, size: number, weight = "700"): void {
  let s = size;
  ctx.font = `${weight} ${s}px ${MONO}`;
  while (s > 7 && ctx.measureText(text).width > maxWidth) {
    s -= 1;
    ctx.font = `${weight} ${s}px ${MONO}`;
  }
}

function probeText(value: Bus | undefined): string {
  if (!value || !value.length) return "—";
  const n = toNumber(value);
  if (n === null) return busToString(value);
  if (value.length <= 4) return `${n} · ${busToString(value)}`;
  return `${n} · 0x${n.toString(16).toUpperCase()}`;
}

/** Text and value read-outs, drawn unrotated so they stay legible at any rotation. */
function drawFace(
  ctx: CanvasRenderingContext2D,
  g: CompGeo,
  t: Theme,
  value: Bus | undefined,
  selected: boolean,
  zoom: number,
  pinVal: (key: string) => Bus | undefined,
) {
  const cx = g.x + g.bw / 2;
  const cy = g.y + g.bh / 2;
  const bit = busBit(value);
  const shape = g.def.shape;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  if (shape === "switch") {
    const along = rotateVec({ x: 1, y: 0 }, g.comp.rot);
    const on = bit === ONE;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((g.comp.rot * Math.PI) / 180);
    roundRect(ctx, -18, -9, 36, 18, 9);
    ctx.fillStyle = on ? t.high : t.inset;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = on ? t.high : t.stroke;
    ctx.stroke();
    ctx.restore();
    const k = on ? 9 : -9;
    ctx.beginPath();
    ctx.arc(cx + along.x * k, cy + along.y * k, 9, 0, TAU);
    ctx.fillStyle = on ? "#ffffff" : t.stroke;
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = on ? t.stroke : t.body;
    ctx.stroke();
    ctx.fillStyle = on ? "#090d16" : t.body;
    ctx.font = `800 11px ${MONO}`;
    ctx.fillText(bitText(bit), cx + along.x * k, cy + along.y * k + 0.5);
  } else if (shape === "led") {
    const r = Math.min(g.bw, g.bh) / 2 - 9;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.fillStyle = bit === ONE ? t.high : t.inset;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = bit === ZERO ? t.stroke : bitColour(bit, t);
    ctx.setLineDash(bit === UNK ? [3, 3] : []);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = bit === ONE ? t.ink : bit === ZERO ? t.text : bitColour(bit, t);
    ctx.font = `800 12px ${MONO}`;
    ctx.fillText(bitText(bit), cx, cy + 0.5);
  } else if (shape === "probe") {
    const text = probeText(value);
    ctx.fillStyle = bit === ZERO || bit === ONE ? t.text : bitColour(bit, t);
    fitText(ctx, text, Math.max(g.bw, g.bh) - 24, 12, "800");
    ctx.fillText(text, cx, cy + 0.5);
  } else if (shape === "const") {
    ctx.fillStyle = t.text;
    const n = value ? toNumber(value) : null;
    fitText(ctx, n === null ? "?" : String(n), g.bw - 20, 13, "800");
    ctx.fillText(n === null ? "?" : String(n), cx, cy + 0.5);
  } else if (shape === "port") {
    ctx.fillStyle = t.text;
    ctx.font = `800 10px ${SANS}`;
    ctx.fillText((g.label || "PORT").slice(0, 7), cx - 4, cy + 0.5);
  } else if (shape === "seg7") {
    const bits = ["d", "c", "b", "a"].map((n) => {
      const p = g.pin.get(n);
      return p ? busBit(pinVal(p.key)) : UNK;
    });
    const known = bits.every((b) => b === ONE || b === ZERO);
    const v = known ? bits.reduce<number>((acc, b) => acc * 2 + (b === ONE ? 1 : 0), 0) : -1;
    const on = SEGMENTS[v] ?? "";
    const dx = g.x + 22 + (g.bw - 34) / 2;
    const dy = cy;
    const hw = 13;
    const hh = 24;
    const segs: Record<string, [number, number, number, number]> = {
      a: [-hw + 3, -hh, hw - 3, -hh],
      b: [hw, -hh + 3, hw, -3],
      c: [hw, 3, hw, hh - 3],
      d: [-hw + 3, hh, hw - 3, hh],
      e: [-hw, 3, -hw, hh - 3],
      f: [-hw, -hh + 3, -hw, -3],
      g: [-hw + 3, 0, hw - 3, 0],
    };
    ctx.lineCap = "round";
    ctx.lineWidth = 4.5;
    for (const [name, [x1, y1, x2, y2]] of Object.entries(segs)) {
      const lit = on.includes(name);
      ctx.strokeStyle = lit ? "#ff2d55" : "rgba(255,45,85,0.12)";
      if (!known && name === "g") {
        ctx.strokeStyle = t.x;
        ctx.setLineDash([3, 3]);
      }
      ctx.beginPath();
      ctx.moveTo(dx + x1, dy + y1);
      ctx.lineTo(dx + x2, dy + y2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (zoom > 0.5) {
      ctx.font = `700 8.5px ${MONO}`;
      ctx.fillStyle = t.muted;
      ctx.textAlign = "left";
      for (const p of g.pins) ctx.fillText(p.label, p.x + 8, p.y + 0.5);
    }
  } else if (shape !== "clock") {
    const isGate = shape === "gate";
    const title = g.def.type === "subcircuit" ? (g.label || "SUB").slice(0, 10) : (SHORT[g.def.type] ?? "");
    const sub = isGate ? "" : subtitle(g);
    if (title) {
      ctx.fillStyle = t.text;
      ctx.font = `800 ${isGate ? 10 : 11}px ${SANS}`;
      ctx.fillText(title, cx - (isGate ? 2 : 0), cy - (sub ? 6 : 0) + 0.5);
    }
    if (sub && zoom > 0.5) {
      ctx.fillStyle = t.muted;
      ctx.font = `700 9px ${MONO}`;
      ctx.fillText(sub, cx, cy + (title ? 7 : 0) + 0.5);
    }
    if (!isGate && zoom > 0.5) {
      const inset = shape === "alu" ? 21 : 10;
      ctx.font = `700 8.5px ${MONO}`;
      ctx.fillStyle = t.muted;
      for (const p of g.pins) {
        if (!p.showLabel) continue;
        if ((g.def.type === "splitter_in" || g.def.type === "splitter_out") && p.name === "bus") continue;
        const pinInset = p.clock ? 16 : inset;
        ctx.textAlign = p.dx > 0 ? "right" : p.dx < 0 ? "left" : "center";
        ctx.textBaseline = p.dy < 0 ? "top" : p.dy > 0 ? "bottom" : "middle";
        drawLabelText(ctx, p.label.slice(0, 8), p.x - p.dx * pinInset, p.y - p.dy * (shape === "alu" ? 24 : pinInset));
      }
    }
  }

  const hideLabel = shape === "port" || shape === "const" || g.def.type === "subcircuit" || g.label === (SHORT[g.def.type] ?? "");
  if (g.label && !hideLabel && zoom > 0.4) {
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.font = `700 11px ${SANS}`;
    ctx.fillStyle = selected ? t.accent : t.text;
    ctx.fillText(g.label.slice(0, 16), cx, g.y + g.bh + 3);
  }
}

/* ------------------------------------------------------------------ *
 * Scene
 * ------------------------------------------------------------------ */

export interface RenderOptions {
  geo: Geometry;
  sim: SimResult | null;
  theme: Theme;
  view: Viewport;
  selection: { comps: string[]; wires: string[] };
  showGrid?: boolean;
  hoverPin?: string | null;
  hoverWire?: string | null;
  pendingPin?: string | null;
  draft?: { points: Point[]; valid: boolean } | null;
  marquee?: { a: Point; b: Point } | null;
  width: number;
  height: number;
  dpr: number;
}

export function drawScene(ctx: CanvasRenderingContext2D, o: RenderOptions) {
  const { geo, sim, theme: t, view } = o;
  ctx.setTransform(o.dpr, 0, 0, o.dpr, 0, 0);
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, o.width, o.height);

  // Two-tier engineering grid (major 100px lines + minor 20px dots)
  if (o.showGrid !== false) {
    const major = 100 * view.zoom;
    if (major >= 36) {
      ctx.strokeStyle = t.major;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = ((view.x % major) + major) % major; x < o.width; x += major) {
        const px = Math.round(x) + 0.5;
        ctx.moveTo(px, 0);
        ctx.lineTo(px, o.height);
      }
      for (let y = ((view.y % major) + major) % major; y < o.height; y += major) {
        const py = Math.round(y) + 0.5;
        ctx.moveTo(0, py);
        ctx.lineTo(o.width, py);
      }
      ctx.stroke();
    }
    const step = 20 * view.zoom;
    if (step >= 9) {
      ctx.fillStyle = t.dot;
      const s = Math.max(1.2, Math.min(2.2, view.zoom * 1.5));
      for (let x = ((view.x % step) + step) % step; x < o.width; x += step) {
        for (let y = ((view.y % step) + step) % step; y < o.height; y += step) {
          ctx.fillRect(x - s / 2, y - s / 2, s, s);
        }
      }
    }
  }

  ctx.save();
  ctx.translate(view.x, view.y);
  ctx.scale(view.zoom, view.zoom);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  const x0 = -view.x / view.zoom - 80;
  const y0 = -view.y / view.zoom - 80;
  const x1 = (o.width - view.x) / view.zoom + 80;
  const y1 = (o.height - view.y) / view.zoom + 80;
  const selComps = new Set(o.selection.comps);
  const selWires = new Set(o.selection.wires);
  const errorComps = new Set<string>();
  const warnPins = new Set<string>();
  for (const issue of sim?.issues ?? []) {
    if (issue.severity === "error" && issue.compId) errorComps.add(issue.compId);
    if (issue.pinKey) warnPins.add(issue.pinKey);
  }
  const valueOf = (key: string) => (sim ? (sim.pinValues.get(key) ?? sim.outValues.get(key)) : undefined);
  const netValue = (key: string) => {
    const net = sim?.netlist.netOfPin.get(key);
    return net ? sim?.netValues.get(net.id) : undefined;
  };
  const connected = (key: string) => (sim?.netlist.netOfPin.get(key)?.pins.length ?? 1) > 1;

  /* wires (under the parts) */
  for (const w of geo.wires) {
    const value = netValue(w.from.key);
    const bit = busBit(value);
    const bus = Math.max(w.from.width, w.to.width) > 1;
    const st = wireStyle(bit, bus, t);
    const selected = selWires.has(w.wire.id);
    if (selected || o.hoverWire === w.wire.id) {
      ctx.setLineDash([]);
      ctx.globalAlpha = selected ? 0.35 : 0.2;
      ctx.strokeStyle = t.accent;
      ctx.lineWidth = st.width + 7;
      trace(ctx, w.points);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // Thin background halo around each wire creates clean CAD bridge gaps where
    // unrelated nets cross orthogonally, while connected nets get a solder dot on top.
    ctx.setLineDash([]);
    ctx.strokeStyle = t.bg;
    ctx.lineWidth = st.width + 3.2;
    trace(ctx, w.points);
    ctx.stroke();

    ctx.setLineDash(st.dash);
    ctx.strokeStyle = st.colour;
    ctx.lineWidth = st.width;
    trace(ctx, w.points);
    ctx.stroke();
    ctx.setLineDash([]);

    if ((bus || bit === UNK || bit === HI) && view.zoom > 0.5) {
      let best = 0;
      let len = -1;
      for (let i = 1; i < w.points.length; i++) {
        const l = Math.abs(w.points[i].x - w.points[i - 1].x) + Math.abs(w.points[i].y - w.points[i - 1].y);
        if (l > len) {
          len = l;
          best = i;
        }
      }
      const a = w.points[best - 1];
      const b = w.points[best];
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      if (bus) {
        ctx.strokeStyle = st.colour;
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        ctx.moveTo(mx - 4, my + 6);
        ctx.lineTo(mx + 4, my - 6);
        ctx.stroke();
      }
      if (len > 28) {
        const n = bus && value ? toNumber(value) : null;
        const label = bus ? (n === null ? busToString(value ?? []) : String(n)) : bitText(bit);
        ctx.font = `800 9.5px ${MONO}`;
        const tw = ctx.measureText(label).width + 8;
        const horizontal = a.y === b.y;
        const lx = horizontal ? mx : mx + tw / 2 + 6;
        const ly = horizontal ? my - 10 : my;
        roundRect(ctx, lx - tw / 2, ly - 6.5, tw, 13, 3.5);
        ctx.fillStyle = t.body;
        ctx.fill();
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = st.colour;
        ctx.stroke();
        ctx.fillStyle = st.colour;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, lx, ly + 0.5);
      }
    }
  }

  /* solder junction dots at T-branches */
  for (const j of geo.junctions) {
    const bit = busBit(netValue(j.pinKey));
    ctx.beginPath();
    ctx.arc(j.x, j.y, 4, 0, TAU);
    ctx.fillStyle = bitColour(bit, t);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = t.body;
    ctx.stroke();
  }

  /* wire being drawn */
  if (o.draft && o.draft.points.length > 1) {
    ctx.strokeStyle = o.draft.valid ? t.accent : t.danger;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([6, 4]);
    trace(ctx, o.draft.points);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  /* parts */
  for (const g of geo.comps) {
    if (g.x > x1 || g.x + g.bw < x0 || g.y > y1 || g.y + g.bh < y0) continue;
    const selected = selComps.has(g.comp.id);
    const value = g.pins[0] ? valueOf(g.pins[0].key) : undefined;
    const lead = LEAD[g.def.shape] ?? 7;

    // pin leads first — the body fill hides whatever runs underneath it
    ctx.strokeStyle = t.stroke;
    ctx.lineWidth = t.strokeW;
    ctx.beginPath();
    for (const p of g.pins) {
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.dx * lead, p.y - p.dy * lead);
    }
    ctx.stroke();

    ctx.save();
    ctx.translate(g.x + g.bw / 2, g.y + g.bh / 2);
    ctx.rotate((g.comp.rot * Math.PI) / 180);
    ctx.translate(-g.w / 2, -g.h / 2);
    if (selected) {
      ctx.shadowColor = t.accent;
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 0;
    } else {
      ctx.shadowColor = t.shadow;
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
    }
    ctx.lineWidth = selected ? t.strokeW + 0.6 : t.strokeW;
    ctx.strokeStyle = errorComps.has(g.comp.id) ? t.danger : selected ? t.accent : t.stroke;
    ctx.fillStyle = t.body;
    drawBody(ctx, g, t, value);
    ctx.restore();

    drawFace(ctx, g, t, value, selected, view.zoom, valueOf);

    if (view.zoom <= 0.35) continue;
    for (const p of g.pins) {
      if (p.clock) {
        const bx = p.x - p.dx * 6;
        const by = p.y - p.dy * 6;
        ctx.strokeStyle = t.stroke;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(bx - p.dy * 4.5, by + p.dx * 4.5);
        ctx.lineTo(bx - p.dx * 7.5, by - p.dy * 7.5);
        ctx.lineTo(bx + p.dy * 4.5, by - p.dx * 4.5);
        ctx.stroke();
      }
      const hot = o.hoverPin === p.key || o.pendingPin === p.key;
      const r = (p.width > 1 ? 4.2 : 3.5) + (hot ? 1.6 : 0);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, TAU);
      if (connected(p.key)) {
        ctx.fillStyle = bitColour(busBit(valueOf(p.key)), t);
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = t.body;
        ctx.stroke();
      } else {
        ctx.fillStyle = t.body;
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = p.dir === "in" && warnPins.has(p.key) ? t.x : t.stroke;
        ctx.stroke();
      }
      if (hot) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 5, 0, TAU);
        ctx.lineWidth = 2;
        ctx.strokeStyle = t.accent;
        ctx.stroke();
      }
    }
  }

  if (o.marquee) {
    const x = Math.min(o.marquee.a.x, o.marquee.b.x);
    const y = Math.min(o.marquee.a.y, o.marquee.b.y);
    const w = Math.abs(o.marquee.b.x - o.marquee.a.x);
    const h = Math.abs(o.marquee.b.y - o.marquee.a.y);
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = t.accent;
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = t.accent;
    ctx.lineWidth = 1.5 / view.zoom;
    ctx.setLineDash([5 / view.zoom, 4 / view.zoom]);
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ *
 * Hit testing
 * ------------------------------------------------------------------ */

export type HitResult =
  | { kind: "none" }
  | { kind: "pin"; pin: PinGeo; comp: CompGeo }
  | { kind: "comp"; comp: CompGeo }
  | { kind: "wire"; wire: WireGeo };

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + u * dx), p.y - (a.y + u * dy));
}

export function hitTest(geo: Geometry, world: Point, zoom: number, pinPx = 9): HitResult {
  const z = Math.max(0.3, zoom);
  let best: { pin: PinGeo; comp: CompGeo; d: number } | null = null;
  const radius = pinPx / z;
  for (const comp of geo.comps) {
    if (world.x < comp.x - radius || world.x > comp.x + comp.bw + radius || world.y < comp.y - radius || world.y > comp.y + comp.bh + radius) continue;
    for (const pin of comp.pins) {
      const d = Math.hypot(pin.x - world.x, pin.y - world.y);
      if (d <= radius && (!best || d < best.d)) best = { pin, comp, d };
    }
  }
  if (best) return { kind: "pin", pin: best.pin, comp: best.comp };
  for (let i = geo.comps.length - 1; i >= 0; i--) {
    const c = geo.comps[i];
    if (world.x >= c.x && world.x <= c.x + c.bw && world.y >= c.y && world.y <= c.y + c.bh) return { kind: "comp", comp: c };
  }
  const tol = 6 / z;
  for (let i = geo.wires.length - 1; i >= 0; i--) {
    const w = geo.wires[i];
    for (let k = 1; k < w.points.length; k++) {
      if (distToSegment(world, w.points[k - 1], w.points[k]) <= tol) return { kind: "wire", wire: w };
    }
  }
  return { kind: "none" };
}
