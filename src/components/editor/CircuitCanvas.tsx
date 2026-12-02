"use client";

/**
 * CircuitCanvas — the primary schematic CAD surface.
 *
 * Supports pointer drag-wiring, two-tap touch wiring, right-click context
 * menus on parts/wires/canvas, floating pin hover callouts, multi-part
 * alignment/distribution, a live interactive minimap, and a screen-reader
 * accessible mirror of every component.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { COMPONENTS } from "@/lib/components";
import { circuitBounds, routeWire, snap, type Circuit, type Point } from "@/lib/circuit";
import { busToString, toNumber } from "@/lib/logic";
import { useLabStore } from "@/lib/store";
import Icon, { IconButton } from "./Icon";
import { drawScene, geometryOf, hitTest, themeFor, worldFromScreen, type HitResult, type PinGeo } from "./render";

type Drag =
  | { mode: "none" }
  | { mode: "pan"; last: Point }
  | { mode: "move"; start: Point; origin: Map<string, Point>; before: Circuit; moved: boolean; compId: string; additive: boolean; wasSelected: boolean }
  | { mode: "wire"; from: PinGeo; start: Point; moved: boolean }
  | { mode: "marquee"; start: Point };

interface ContextMenuState {
  x: number;
  y: number;
  world: Point;
  hit: HitResult;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export default function CircuitCanvas({ onInspect }: { onInspect?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const miniRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const raf = useRef<number | null>(null);
  const drag = useRef<Drag>({ mode: "none" });
  const pointers = useRef(new Map<number, Point>());
  const pinch = useRef<{ dist: number; zoom: number; mid: Point } | null>(null);
  const hover = useRef<HitResult>({ kind: "none" });
  const draft = useRef<{ points: Point[]; valid: boolean } | null>(null);
  const marquee = useRef<{ a: Point; b: Point } | null>(null);
  const space = useRef(false);
  const size = useRef({ w: 900, h: 600 });
  const fitted = useRef(false);

  const circuit = useLabStore((s) => s.circuit);
  const sim = useLabStore((s) => s.sim);
  const view = useLabStore((s) => s.view);
  const selection = useLabStore((s) => s.selection);
  const theme = useLabStore((s) => s.theme);
  const highContrast = useLabStore((s) => s.highContrast);
  const showGrid = useLabStore((s) => s.showGrid);
  const showMinimap = useLabStore((s) => s.showMinimap);
  const pendingPin = useLabStore((s) => s.pendingPin);
  const clipboard = useLabStore((s) => s.clipboard);

  const [cursor, setCursor] = useState("default");
  const [hint, setHint] = useState("");
  const [pinTip, setPinTip] = useState<{ x: number; y: number; title: string; value: string } | null>(null);
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);
  const [busy, setBusy] = useState(false);
  const palette = useMemo(() => themeFor(theme, highContrast), [theme, highContrast]);

  const drawMinimap = useCallback(() => {
    const mini = miniRef.current;
    if (!mini) return;
    const s = useLabStore.getState();
    if (!s.showMinimap || s.circuit.components.length < 4) return;
    const ctx = mini.getContext("2d");
    if (!ctx) return;
    const W = 152;
    const H = 98;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (mini.width !== W * dpr || mini.height !== H * dpr) {
      mini.width = W * dpr;
      mini.height = H * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = palette.body;
    ctx.fillRect(0, 0, W, H);

    const b = circuitBounds(s.circuit);
    const pad = 80;
    const minX = b.minX - pad;
    const minY = b.minY - pad;
    const bw = Math.max(300, b.maxX - b.minX + pad * 2);
    const bh = Math.max(200, b.maxY - b.minY + pad * 2);
    const scale = Math.min((W - 12) / bw, (H - 12) / bh);
    const ox = (W - bw * scale) / 2 - minX * scale;
    const oy = (H - bh * scale) / 2 - minY * scale;

    const geo = geometryOf(s.circuit);
    ctx.strokeStyle = palette.low;
    ctx.lineWidth = 1;
    for (const w of geo.wires) {
      ctx.beginPath();
      w.points.forEach((pt, idx) => {
        const px = pt.x * scale + ox;
        const py = pt.y * scale + oy;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }
    const sel = new Set(s.selection.comps);
    for (const c of geo.comps) {
      ctx.fillStyle = sel.has(c.comp.id) ? palette.accent : palette.stroke;
      ctx.globalAlpha = sel.has(c.comp.id) ? 0.9 : 0.45;
      ctx.fillRect(c.x * scale + ox, c.y * scale + oy, Math.max(3, c.bw * scale), Math.max(3, c.bh * scale));
    }
    ctx.globalAlpha = 1;

    // Viewport rectangle
    const vx0 = (-s.view.x / s.view.zoom) * scale + ox;
    const vy0 = (-s.view.y / s.view.zoom) * scale + oy;
    const vw = (size.current.w / s.view.zoom) * scale;
    const vh = (size.current.h / s.view.zoom) * scale;
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(vx0, vy0, vw, vh);
  }, [palette]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const s = useLabStore.getState();
    const h = hover.current;
    drawScene(ctx, {
      geo: geometryOf(s.circuit),
      sim: s.sim,
      theme: palette,
      view: s.view,
      selection: s.selection,
      showGrid: s.showGrid,
      hoverPin: h.kind === "pin" ? h.pin.key : null,
      hoverWire: h.kind === "wire" ? h.wire.wire.id : null,
      pendingPin: s.pendingPin ? `${s.pendingPin.comp}.${s.pendingPin.pin}` : null,
      draft: draft.current,
      marquee: marquee.current,
      width: size.current.w,
      height: size.current.h,
      dpr: Math.min(3, window.devicePixelRatio || 1),
    });
    drawMinimap();
  }, [palette, drawMinimap]);

  const requestDraw = useCallback(() => {
    if (raf.current !== null) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = null;
      draw();
    });
  }, [draw]);

  useEffect(() => {
    const el = wrapRef.current;
    const canvas = canvasRef.current;
    if (!el || !canvas) return;
    const apply = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(160, Math.floor(rect.width));
      const h = Math.max(160, Math.floor(rect.height));
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      size.current = { w, h };
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      const s = useLabStore.getState();
      s.setCanvasSize(w, h);
      if (!fitted.current) {
        fitted.current = true;
        s.fitView();
      }
      requestDraw();
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, [requestDraw]);

  useEffect(() => {
    requestDraw();
  }, [requestDraw, circuit, sim, view, selection, pendingPin, showGrid, showMinimap]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setCtxMenu(null);
      const s = useLabStore.getState();
      const rect = canvas.getBoundingClientRect();
      const p = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      if (e.shiftKey) {
        s.setView({ x: s.view.x - (e.deltaY || e.deltaX) });
        return;
      }
      const zoom = clamp(s.view.zoom * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), 0.2, 4);
      const w = worldFromScreen(p, s.view);
      s.setView({ zoom, x: p.x - w.x * zoom, y: p.y - w.y * zoom });
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    const typing = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      return !!el?.tagName && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT");
    };
    const down = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCtxMenu(null);
      if (e.code === "Space" && !typing(e.target)) {
        space.current = true;
        setCursor("grab");
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        space.current = false;
        setCursor("default");
      }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  /* ---------------- helpers ---------------- */

  const toScreen = (e: { clientX: number; clientY: number }): Point => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const makeDraft = (from: PinGeo, world: Point, hit: HitResult) => {
    if (hit.kind === "pin" && hit.pin.key !== from.key) {
      const valid = !(from.dir === "out" && hit.pin.dir === "out");
      draft.current = { points: routeWire(from, hit.pin, { x: from.dx, y: from.dy }, { x: hit.pin.dx, y: hit.pin.dy }), valid };
    } else {
      draft.current = { points: routeWire(from, { x: snap(world.x), y: snap(world.y) }, { x: from.dx, y: from.dy }), valid: true };
    }
  };

  const describe = (hit: HitResult): string => {
    const s = useLabStore.getState();
    if (hit.kind === "pin") {
      const v = s.sim ? (s.sim.pinValues.get(hit.pin.key) ?? s.sim.outValues.get(hit.pin.key)) : undefined;
      return `${hit.comp.def.name}${hit.comp.label ? ` “${hit.comp.label}”` : ""} · ${hit.pin.dir === "in" ? "input" : "output"} ${hit.pin.label.replace(/^!/, "~")}${hit.pin.width > 1 ? ` (${hit.pin.width}-bit)` : ""} = ${v ? busToString(v) : "—"} · drag or click to wire`;
    }
    if (hit.kind === "wire") {
      const net = s.sim?.netlist.netOfPin.get(hit.wire.from.key);
      const v = net ? s.sim?.netValues.get(net.id) : undefined;
      return `Net = ${v ? busToString(v) : "—"} · click to select, right-click for options`;
    }
    if (hit.kind === "comp") {
      const interactive = hit.comp.def.interactive;
      return `${hit.comp.def.name}${hit.comp.label ? ` “${hit.comp.label}”` : ""} · ${interactive ? "click to toggle, drag to move" : "drag to move, double-click or right-click for options"}`;
    }
    return "";
  };

  /* ---------------- pointer handling ---------------- */

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (ctxMenu) setCtxMenu(null);
    if (e.button === 2) return; // handled by onContextMenu
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const screen = toScreen(e);
    pointers.current.set(e.pointerId, screen);
    const s = useLabStore.getState();

    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      pinch.current = { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), zoom: s.view.zoom, mid };
      drag.current = { mode: "pan", last: mid };
      draft.current = null;
      marquee.current = null;
      return;
    }

    const world = worldFromScreen(screen, s.view);
    const touch = e.pointerType === "touch";
    if (e.button === 1 || space.current) {
      drag.current = { mode: "pan", last: screen };
      setCursor("grabbing");
      return;
    }
    const hit = hitTest(geometryOf(s.circuit), world, s.view.zoom, touch ? 18 : 9);
    setBusy(true);
    setPinTip(null);

    if (hit.kind === "pin") {
      drag.current = { mode: "wire", from: hit.pin, start: world, moved: false };
      return;
    }
    if (hit.kind === "comp") {
      const additive = e.shiftKey || e.ctrlKey || e.metaKey;
      const id = hit.comp.comp.id;
      const wasSelected = s.selection.comps.includes(id);
      if (!wasSelected) s.select("comp", id, additive);
      const ids = new Set(useLabStore.getState().selection.comps);
      const origin = new Map<string, Point>();
      for (const c of s.circuit.components) if (ids.has(c.id)) origin.set(c.id, { x: c.x, y: c.y });
      drag.current = { mode: "move", start: world, origin, before: s.circuit, moved: false, compId: id, additive, wasSelected };
      setCursor("move");
      return;
    }
    if (hit.kind === "wire") {
      s.select("wire", hit.wire.wire.id, e.shiftKey);
      drag.current = { mode: "none" };
      return;
    }
    if (s.pendingPin) {
      s.setPendingPin(null);
      draft.current = null;
    }
    if (touch) {
      drag.current = { mode: "pan", last: screen };
    } else {
      s.clearSelection();
      drag.current = { mode: "marquee", start: world };
      marquee.current = { a: world, b: world };
    }
    requestDraw();
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const screen = toScreen(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, screen);
    const s = useLabStore.getState();
    const d = drag.current;

    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const zoom = clamp((pinch.current.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.current.dist, 0.2, 4);
      const w = worldFromScreen(pinch.current.mid, s.view);
      s.setView({ zoom, x: mid.x - w.x * zoom, y: mid.y - w.y * zoom });
      pinch.current.mid = mid;
      return;
    }

    const world = worldFromScreen(screen, s.view);
    const geo = geometryOf(s.circuit);

    if (d.mode === "none") {
      const hit = hitTest(geo, world, s.view.zoom, e.pointerType === "touch" ? 18 : 9);
      const prev = hover.current;
      const same =
        prev.kind === hit.kind &&
        (hit.kind === "none" ||
          (hit.kind === "pin" && prev.kind === "pin" && prev.pin.key === hit.pin.key) ||
          (hit.kind === "comp" && prev.kind === "comp" && prev.comp.comp.id === hit.comp.comp.id) ||
          (hit.kind === "wire" && prev.kind === "wire" && prev.wire.wire.id === hit.wire.wire.id));
      if (!same) {
        hover.current = hit;
        setCursor(space.current ? "grab" : hit.kind === "pin" ? "crosshair" : hit.kind === "none" ? "default" : "pointer");
        setHint(describe(hit));
        if (hit.kind === "pin") {
          const val = s.sim ? (s.sim.pinValues.get(hit.pin.key) ?? s.sim.outValues.get(hit.pin.key)) : undefined;
          const dec = val && val.length > 1 ? toNumber(val) : null;
          setPinTip({
            x: hit.pin.x * s.view.zoom + s.view.x,
            y: hit.pin.y * s.view.zoom + s.view.y,
            title: `${hit.comp.label || hit.comp.def.name} · ${hit.pin.label.replace(/^!/, "~")}${hit.pin.width > 1 ? `[${hit.pin.width - 1}:0]` : ""} (${hit.pin.dir})`,
            value: val ? (dec !== null ? `${dec} · 0b${busToString(val)}` : busToString(val)) : "unconnected",
          });
        } else {
          setPinTip(null);
        }
      }
      if (s.pendingPin) {
        const from = geo.byId.get(s.pendingPin.comp)?.pin.get(s.pendingPin.pin);
        if (from) makeDraft(from, world, hit);
      }
      if (!same || s.pendingPin) requestDraw();
      return;
    }

    if (d.mode === "pan") {
      s.setView({ x: s.view.x + screen.x - d.last.x, y: s.view.y + screen.y - d.last.y });
      d.last = screen;
      return;
    }

    if (d.mode === "wire") {
      if (Math.hypot(world.x - d.start.x, world.y - d.start.y) * s.view.zoom > 5) d.moved = true;
      const hit = hitTest(geo, world, s.view.zoom, e.pointerType === "touch" ? 18 : 9);
      hover.current = hit;
      if (d.moved) makeDraft(d.from, world, hit);
      requestDraw();
      return;
    }

    if (d.mode === "move") {
      const dx = snap(world.x - d.start.x);
      const dy = snap(world.y - d.start.y);
      if (!d.moved && Math.hypot(world.x - d.start.x, world.y - d.start.y) * s.view.zoom < 4) return;
      d.moved = true;
      useLabStore.setState({
        circuit: {
          ...d.before,
          components: d.before.components.map((c) => {
            const o = d.origin.get(c.id);
            return o ? { ...c, x: o.x + dx, y: o.y + dy } : c;
          }),
        },
      });
      return;
    }

    if (d.mode === "marquee") {
      marquee.current = { a: d.start, b: world };
      const bx0 = Math.min(d.start.x, world.x);
      const by0 = Math.min(d.start.y, world.y);
      const bx1 = Math.max(d.start.x, world.x);
      const by1 = Math.max(d.start.y, world.y);
      const inside = geo.comps.filter((c) => c.x + c.bw >= bx0 && c.x <= bx1 && c.y + c.bh >= by0 && c.y <= by1).map((c) => c.comp.id);
      s.setSelection({ comps: inside, wires: [] });
      requestDraw();
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (canvas?.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    const s = useLabStore.getState();
    const d = drag.current;
    const world = worldFromScreen(toScreen(e), s.view);

    if (d.mode === "wire") {
      const hit = hitTest(geometryOf(s.circuit), world, s.view.zoom, e.pointerType === "touch" ? 18 : 9);
      const here = { comp: d.from.comp, pin: d.from.name };
      if (d.moved) {
        if (hit.kind === "pin" && hit.pin.key !== d.from.key) s.addWire(here, { comp: hit.pin.comp, pin: hit.pin.name });
        s.setPendingPin(null);
      } else if (s.pendingPin && `${s.pendingPin.comp}.${s.pendingPin.pin}` !== d.from.key) {
        s.addWire(s.pendingPin, here);
        s.setPendingPin(null);
      } else if (s.pendingPin) {
        s.setPendingPin(null);
      } else {
        s.setPendingPin(here);
        s.setStatus("Pin selected — now click the pin to connect it to (Esc cancels).");
      }
      draft.current = null;
    } else if (d.mode === "move") {
      if (d.moved) {
        s.pushHistory(d.before);
      } else if (COMPONENTS[s.circuit.components.find((c) => c.id === d.compId)?.type ?? ""]?.interactive && !d.additive) {
        s.toggleSwitch(d.compId);
      } else if (d.additive && d.wasSelected) {
        s.select("comp", d.compId, true);
      } else if (!d.additive) {
        s.select("comp", d.compId, false);
      }
    }

    marquee.current = null;
    drag.current = { mode: "none" };
    setBusy(false);
    setCursor(space.current ? "grab" : "default");
    requestDraw();
  };

  const onContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const s = useLabStore.getState();
    const screen = toScreen(e);
    const world = worldFromScreen(screen, s.view);
    const hit = hitTest(geometryOf(s.circuit), world, s.view.zoom, 10);
    if (hit.kind === "comp" && !s.selection.comps.includes(hit.comp.comp.id)) {
      s.select("comp", hit.comp.comp.id, false);
    } else if (hit.kind === "wire" && !s.selection.wires.includes(hit.wire.wire.id)) {
      s.select("wire", hit.wire.wire.id, false);
    }
    setPinTip(null);
    setCtxMenu({
      x: Math.min(screen.x, size.current.w - 220),
      y: Math.min(screen.y, size.current.h - 260),
      world,
      hit,
    });
  };

  const onDrop = (e: React.DragEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const type = e.dataTransfer.getData("application/x-logiclab-part");
    const def = COMPONENTS[type];
    if (!def) return;
    const s = useLabStore.getState();
    const world = worldFromScreen(toScreen(e), s.view);
    s.addComponent(type, world.x - def.w / 2, world.y - def.h / 2);
  };

  const onMinimapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const s = useLabStore.getState();
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const W = 152;
    const H = 98;
    const b = circuitBounds(s.circuit);
    const pad = 80;
    const minX = b.minX - pad;
    const minY = b.minY - pad;
    const bw = Math.max(300, b.maxX - b.minX + pad * 2);
    const bh = Math.max(200, b.maxY - b.minY + pad * 2);
    const scale = Math.min((W - 12) / bw, (H - 12) / bh);
    const ox = (W - bw * scale) / 2 - minX * scale;
    const oy = (H - bh * scale) / 2 - minY * scale;
    const wx = (mx - ox) / scale;
    const wy = (my - oy) / scale;
    s.setView({
      x: size.current.w / 2 - wx * s.view.zoom,
      y: size.current.h / 2 - wy * s.view.zoom,
    });
  };

  /* ---------------- overlays ---------------- */

  const store = useLabStore.getState();
  const geo = geometryOf(circuit);
  const single = selection.comps.length === 1 ? geo.byId.get(selection.comps[0]) : undefined;
  const selCount = selection.comps.length;
  const probeTarget = single ? (single.pins.find((p) => p.dir === "out") ?? single.pins[0]) : undefined;

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden" style={{ background: palette.bg }}>
      <canvas
        ref={canvasRef}
        data-schematic
        className="block h-full w-full touch-none select-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]"
        style={{ cursor }}
        role="application"
        aria-label={`Schematic canvas with ${circuit.components.length} parts and ${circuit.wires.length} wires. A text list of the parts follows the canvas.`}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => {
          setPinTip(null);
          if (drag.current.mode === "none" && hover.current.kind !== "none") {
            hover.current = { kind: "none" };
            setHint("");
            requestDraw();
          }
        }}
        onDoubleClick={(e) => {
          const s = useLabStore.getState();
          const hit = hitTest(geometryOf(s.circuit), worldFromScreen(toScreen(e), s.view), s.view.zoom);
          if (hit.kind === "comp" && !hit.comp.def.interactive) {
            s.select("comp", hit.comp.comp.id, false);
            onInspect?.();
          }
        }}
        onDrop={onDrop}
        onDragOver={(e) => e.preventDefault()}
        onContextMenu={onContextMenu}
        onKeyDown={(e) => {
          if ((e.key === "Enter" || e.key === " ") && single?.def.interactive) {
            e.preventDefault();
            store.toggleSwitch(single.comp.id);
          }
        }}
      />

      {/* Floating pin hover callout */}
      {pinTip && !busy && !ctxMenu && (
        <div
          className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-[calc(100%+12px)] rounded-md border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 shadow-lg"
          style={{ left: clamp(pinTip.x, 80, size.current.w - 80), top: Math.max(48, pinTip.y) }}
        >
          <p className="font-mono text-[10px] font-bold text-[var(--muted)]">{pinTip.title}</p>
          <p className="font-mono text-xs font-extrabold text-[var(--accent)]">{pinTip.value}</p>
        </div>
      )}

      {/* Selection floating toolbar */}
      {(selCount > 0 || selection.wires.length > 0) && !busy && (
        <div
          className="absolute left-1/2 top-2.5 z-10 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-1.5 py-1 shadow-lg"
          role="toolbar"
          aria-label="Selection actions"
        >
          <span className="max-w-[9rem] truncate px-1.5 text-xs font-bold text-[var(--text)]">
            {selCount === 1 && single
              ? single.label || single.def.name
              : selCount > 1
                ? `${selCount} parts`
                : `${selection.wires.length} wire${selection.wires.length > 1 ? "s" : ""}`}
          </span>
          {selCount > 0 && (
            <>
              <IconButton icon="rotate" label="Rotate 90° (R)" onClick={store.rotateSelection} />
              <IconButton icon="copy" label="Duplicate (Ctrl+D)" onClick={store.duplicateSelection} />
              {selCount >= 2 && (
                <>
                  <IconButton icon="alignLeft" label="Align left edges" onClick={() => store.alignSelection("left")} />
                  <IconButton icon="alignTop" label="Align top edges" onClick={() => store.alignSelection("top")} />
                  {selCount >= 3 && <IconButton icon="distribute" label="Distribute vertically" onClick={() => store.alignSelection("distY")} />}
                </>
              )}
              {probeTarget && <IconButton icon="probe" label="Probe in the logic analyser (P)" onClick={() => store.toggleProbe(probeTarget.key)} />}
              {single?.comp.type === "subcircuit" ? (
                <IconButton icon="unpack" label="Unpack subcircuit back onto canvas (U)" onClick={() => store.unpackSubcircuit(single.comp.id)} />
              ) : (
                <IconButton icon="group" label="Group into a subcircuit (G)" onClick={store.makeSubcircuit} />
              )}
              {single && onInspect && <IconButton icon="sliders" label="Properties" onClick={onInspect} />}
            </>
          )}
          <IconButton icon="trash" label="Delete (Del)" danger onClick={store.deleteSelection} />
        </div>
      )}

      {/* Live interactive minimap */}
      {showMinimap && circuit.components.length >= 4 && (
        <div className="hidden sm:block absolute right-2.5 top-2.5 z-10 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--panel)] shadow-md">
          <canvas
            ref={miniRef}
            onClick={onMinimapClick}
            title="Minimap — click anywhere to jump the viewport"
            aria-label="Circuit minimap"
            className="block h-[98px] w-[152px] cursor-pointer"
          />
        </div>
      )}

      {/* Right-click context menu */}
      {ctxMenu && (
        <div
          role="menu"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          className="absolute z-30 w-56 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-1 shadow-2xl"
        >
          {ctxMenu.hit.kind === "comp" && (
            <>
              <p className="truncate border-b border-[var(--border-subtle)] px-2.5 py-1 text-[11px] font-bold text-[var(--muted)]">
                {ctxMenu.hit.comp.label || ctxMenu.hit.comp.def.name}
              </p>
              {ctxMenu.hit.comp.def.interactive && (
                <CtxItem icon="play" label="Toggle state" kbd="Click" onClick={() => { store.toggleSwitch(ctxMenu.hit.kind === "comp" ? ctxMenu.hit.comp.comp.id : ""); setCtxMenu(null); }} />
              )}
              {onInspect && (
                <CtxItem icon="sliders" label="Inspect properties" onClick={() => { onInspect(); setCtxMenu(null); }} />
              )}
              <CtxItem icon="rotate" label="Rotate 90°" kbd="R" onClick={() => { store.rotateSelection(); setCtxMenu(null); }} />
              <CtxItem icon="copy" label="Duplicate" kbd="Ctrl+D" onClick={() => { store.duplicateSelection(); setCtxMenu(null); }} />
              {ctxMenu.hit.comp.pins[0] && (
                <CtxItem
                  icon="probe"
                  label="Probe output in analyser"
                  kbd="P"
                  onClick={() => {
                    if (ctxMenu.hit.kind === "comp") {
                      const p = ctxMenu.hit.comp.pins.find((x) => x.dir === "out") ?? ctxMenu.hit.comp.pins[0];
                      if (p) store.toggleProbe(p.key);
                    }
                    setCtxMenu(null);
                  }}
                />
              )}
              {ctxMenu.hit.comp.comp.type === "subcircuit" ? (
                <CtxItem icon="unpack" label="Unpack subcircuit" kbd="U" onClick={() => { if (ctxMenu.hit.kind === "comp") store.unpackSubcircuit(ctxMenu.hit.comp.comp.id); setCtxMenu(null); }} />
              ) : (
                <CtxItem icon="group" label="Group as subcircuit" kbd="G" onClick={() => { store.makeSubcircuit(); setCtxMenu(null); }} />
              )}
              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <CtxItem icon="trash" label="Delete" kbd="Del" danger onClick={() => { store.deleteSelection(); setCtxMenu(null); }} />
            </>
          )}

          {ctxMenu.hit.kind === "wire" && (
            <>
              <p className="border-b border-[var(--border-subtle)] px-2.5 py-1 text-[11px] font-bold text-[var(--muted)]">Wire net</p>
              <CtxItem icon="probe" label="Probe this net" onClick={() => { if (ctxMenu.hit.kind === "wire") store.toggleProbe(ctxMenu.hit.wire.from.key); setCtxMenu(null); }} />
              <CtxItem icon="trash" label="Delete wire" kbd="Del" danger onClick={() => { if (ctxMenu.hit.kind === "wire") store.deleteWire(ctxMenu.hit.wire.wire.id); setCtxMenu(null); }} />
            </>
          )}

          {(ctxMenu.hit.kind === "none" || ctxMenu.hit.kind === "pin") && (
            <>
              <p className="border-b border-[var(--border-subtle)] px-2.5 py-1 text-[11px] font-bold text-[var(--muted)]">Quick place here</p>
              <CtxItem icon="plus" label="Input Switch" onClick={() => { store.addComponent("switch", ctxMenu.world.x - 30, ctxMenu.world.y - 20); setCtxMenu(null); }} />
              <CtxItem icon="plus" label="Output LED" onClick={() => { store.addComponent("led", ctxMenu.world.x - 20, ctxMenu.world.y - 20); setCtxMenu(null); }} />
              <CtxItem icon="plus" label="AND Gate" onClick={() => { store.addComponent("and", ctxMenu.world.x - 40, ctxMenu.world.y - 30); setCtxMenu(null); }} />
              <CtxItem icon="plus" label="XOR Gate" onClick={() => { store.addComponent("xor", ctxMenu.world.x - 40, ctxMenu.world.y - 30); setCtxMenu(null); }} />
              {clipboard?.comps.length ? (
                <CtxItem icon="copy" label="Paste" kbd="Ctrl+V" onClick={() => { store.paste(); setCtxMenu(null); }} />
              ) : null}
              <div className="my-1 border-t border-[var(--border-subtle)]" />
              <CtxItem icon="table" label="Truth Table & K-Map…" onClick={() => { store.openTools("truth"); setCtxMenu(null); }} />
              <CtxItem icon="fit" label="Fit circuit in view" kbd="F" onClick={() => { store.fitView(); setCtxMenu(null); }} />
            </>
          )}
        </div>
      )}

      {/* Bottom-left 4-valued logic key + hover hint */}
      <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-10 flex max-w-[calc(100%-15rem)] items-center gap-2">
        <div className="hidden md:flex items-center gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 text-[11px] font-bold shadow-sm">
          <span className="flex items-center gap-1 text-[var(--wire-high)]"><span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--wire-high)]" />1 High</span>
          <span className="flex items-center gap-1 text-[var(--wire-low)]"><span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--wire-low)]" />0 Low</span>
          <span className="flex items-center gap-1 text-[var(--wire-x)]"><span className="inline-block h-2.5 w-2.5 rounded-sm border border-dashed border-[var(--wire-x)]" />X Unk</span>
          <span className="flex items-center gap-1 text-[var(--wire-z)]"><span className="inline-block h-2.5 w-2.5 rounded-full border border-dotted border-[var(--wire-z)]" />Z Hi-Z</span>
        </div>
        {(pendingPin || hint) && (
          <p className="truncate rounded-md border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 font-mono text-[11px] font-semibold text-[var(--text)] shadow-sm">
            {pendingPin ? "Click target pin to complete wire · Esc cancels" : hint}
          </p>
        )}
      </div>

      {/* Bottom-right viewport & grid controls */}
      <div className="absolute bottom-2.5 right-2.5 z-10 flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-1 shadow-md" role="group" aria-label="Canvas controls">
        <IconButton icon="grid" label={showGrid ? "Hide engineering grid" : "Show engineering grid"} active={showGrid} onClick={() => store.setShowGrid(!showGrid)} />
        <span className="hidden sm:inline-flex">
          <IconButton icon="map" label={showMinimap ? "Hide minimap" : "Show minimap"} active={showMinimap} onClick={() => store.setShowMinimap(!showMinimap)} />
        </span>
        <IconButton icon="minus" label="Zoom out" onClick={() => store.zoomBy(1 / 1.25)} />
        <button type="button" className="btn btn-sm w-14 justify-center font-mono tabular-nums" onClick={() => store.zoomBy(1 / view.zoom)} title="Reset zoom to 100%">
          {Math.round(view.zoom * 100)}%
        </button>
        <IconButton icon="plus" label="Zoom in" onClick={() => store.zoomBy(1.25)} />
        <IconButton icon="fit" label="Fit circuit in view (F)" onClick={store.fitView} />
      </div>

      {circuit.components.length === 0 && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center p-6 text-center">
          <div className="card max-w-sm p-5">
            <p className="text-base font-bold text-[var(--text)]">Blank Schematic Sheet</p>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">
              Drag any component from the left palette, right-click anywhere on the sheet to quick-place gates, or pick a guided experiment from <strong>Labs</strong>.
            </p>
          </div>
        </div>
      )}

      {/* Screen-reader mirror of the canvas */}
      <div className="sr-only">
        <h2>Circuit parts</h2>
        <ul>
          {geo.comps.map((c) => {
            const v = c.pins[0] && sim ? (sim.pinValues.get(c.pins[0].key) ?? sim.outValues.get(c.pins[0].key)) : undefined;
            return (
              <li key={c.comp.id}>
                <button type="button" onClick={() => (c.def.interactive ? store.toggleSwitch(c.comp.id) : store.select("comp", c.comp.id, false))}>
                  {c.label || c.def.name}, {c.def.name}
                  {v ? `, value ${busToString(v)}` : ""}
                  {c.def.interactive ? ", press to toggle" : ", press to select"}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function CtxItem({
  icon,
  label,
  kbd,
  danger,
  onClick,
}: {
  icon: Parameters<typeof Icon>[0]["name"];
  label: string;
  kbd?: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-xs font-semibold transition hover:bg-[var(--hover)] ${danger ? "text-[var(--err-text)]" : "text-[var(--text)]"}`}
    >
      <Icon name={icon} size={14} />
      <span className="flex-1">{label}</span>
      {kbd && <span className="font-mono text-[10px] text-[var(--muted)]">{kbd}</span>}
    </button>
  );
}
