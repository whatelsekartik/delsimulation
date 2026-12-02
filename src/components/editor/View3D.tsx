"use client";

/**
 * View3D — theme-aware 3D CAD & computer-architecture explainer.
 *
 * Adapts to Light + High-Contrast (clean drafting studio with ink CAD edges)
 * as well as Dark mode, with four synchronized scenes: live Circuit, CPU
 * Datapath, 3-Stage Pipeline (with RAW hazard stall), and Cache Memory Array.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { COMPONENTS, getPins } from "@/lib/components";
import { compBBox, pinKey, pinWorld, type Circuit } from "@/lib/circuit";
import { HI, ONE, UNK, ZERO } from "@/lib/logic";
import type { SimResult } from "@/lib/simulate";
import { useLabStore } from "@/lib/store";
import type { CpuState } from "@/lib/cpu";
import Icon from "./Icon";
import { busBit } from "./render";

const CATEGORY_COLOR_LIGHT: Record<string, number> = {
  io: 0x0284c7,
  ic: 0x334155,
  gates: 0x6d28d9,
  comb: 0x059669,
  seq: 0xd97706,
  mem: 0xdb2777,
  alu: 0x0891b2,
  sys: 0xe11d48,
};

const CATEGORY_COLOR_DARK: Record<string, number> = {
  io: 0x38bdf8,
  ic: 0x94a3b8,
  gates: 0xa78bfa,
  comb: 0x34d399,
  seq: 0xf59e0b,
  mem: 0xf472b6,
  alu: 0x22d3ee,
  sys: 0xf43f5e,
};

const SCENE_CAPTION = {
  circuit: "Live 3D projection of your 2D schematic — active logic-1 nets emit signal pulses along their routing arcs.",
  datapath: "Single-cycle accumulator CPU stepping through FETCH → DECODE → EXECUTE → WRITEBACK.",
  pipeline: "3-stage instruction pipeline (FETCH / DECODE / EXECUTE) illustrating a data-hazard stall bubble on I4.",
  memory: "Cache line array & tag/data banks synchronized to your circuit's Cache block (or empty cold lines).",
} as const;

interface Palette3D {
  isLight: boolean;
  clear: number;
  gridMajor: number;
  gridMinor: number;
  edge: number;
  sigZero: number;
  sigOne: number;
  sigX: number;
  sigZ: number;
  pulse: number;
  stagePlate: number;
  labelBg: string;
  labelBorder: string;
  labelText: string;
  labelActive: string;
  labelMuted: string;
  labelWarn: string;
}

function palette3dFor(theme: "light" | "dark", highContrast: boolean): Palette3D {
  if (theme === "light") {
    return {
      isLight: true,
      clear: highContrast ? 0xf4f7fb : 0xf1f5f9,
      gridMajor: highContrast ? 0x64748b : 0x94a3b8,
      gridMinor: highContrast ? 0xcbd5e1 : 0xdbe3ee,
      edge: highContrast ? 0x0f172a : 0x334155,
      sigZero: 0x475569,
      sigOne: 0x008744,
      sigX: 0xc2410c,
      sigZ: 0x6d28d9,
      pulse: 0x0052cc,
      stagePlate: 0xdbe4f0,
      labelBg: "#ffffff",
      labelBorder: highContrast ? "#0f172a" : "#475569",
      labelText: "#090d16",
      labelActive: "#007a3d",
      labelMuted: "#475569",
      labelWarn: "#b44300",
    };
  }
  return {
    isLight: false,
    clear: highContrast ? 0x020409 : 0x070c17,
    gridMajor: 0x283a5e,
    gridMinor: 0x141f36,
    edge: highContrast ? 0xf8fafc : 0x94a3b8,
    sigZero: 0x475569,
    sigOne: 0x3ddc97,
    sigX: 0xf5a524,
    sigZ: 0xa78bfa,
    pulse: 0xffffff,
    stagePlate: 0x16223b,
    labelBg: "rgba(9,14,28,0.92)",
    labelBorder: highContrast ? "#f8fafc" : "#64748b",
    labelText: "#f8fafc",
    labelActive: "#3ddc97",
    labelMuted: "#94a3b8",
    labelWarn: "#fbbf24",
  };
}

function makeLabel(text: string, pal: Palette3D, tone: "normal" | "active" | "muted" | "warn" = "normal"): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 76;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = pal.labelBg;
  ctx.fillRect(3, 3, 314, 70);
  ctx.strokeStyle = tone === "active" ? pal.labelActive : tone === "warn" ? pal.labelWarn : pal.labelBorder;
  ctx.lineWidth = tone === "active" ? 5 : 3.5;
  ctx.strokeRect(3, 3, 314, 70);
  ctx.fillStyle =
    tone === "active" ? pal.labelActive : tone === "warn" ? pal.labelWarn : tone === "muted" ? pal.labelMuted : pal.labelText;
  ctx.font = "800 30px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text.slice(0, 20), 160, 40);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 2;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true }));
  sprite.scale.set(32, 7.6, 1);
  return sprite;
}

interface BuildContext {
  group: THREE.Group;
  circuit: Circuit;
  sim: SimResult | null;
  pal: Palette3D;
  pulses: THREE.Mesh[];
  paths: THREE.CatmullRomCurve3[];
}

function cadBox(
  group: THREE.Group,
  pal: Palette3D,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  colour: number,
  hot = false,
) {
  const geom = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(
    geom,
    new THREE.MeshStandardMaterial({
      color: colour,
      emissive: colour,
      emissiveIntensity: hot ? (pal.isLight ? 0.35 : 0.85) : pal.isLight ? 0.04 : 0.14,
      roughness: 0.42,
      metalness: 0.12,
    }),
  );
  mesh.position.set(x, y, z);
  const edges = new THREE.EdgesGeometry(geom);
  const outline = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({ color: hot ? (pal.isLight ? 0x0052cc : 0xffffff) : pal.edge }),
  );
  mesh.add(outline);
  group.add(mesh);
  return mesh;
}

function wire(group: THREE.Group, ctx: BuildContext, a: THREE.Vector3, b: THREE.Vector3, colour: number, animated: boolean) {
  const mid = a.clone().lerp(b, 0.5);
  mid.y += Math.max(6, a.distanceTo(b) * 0.18);
  const curve = new THREE.CatmullRomCurve3([a, mid, b]);
  const tube = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 24, animated ? 0.7 : 0.52, 8, false),
    new THREE.MeshStandardMaterial({
      color: colour,
      emissive: colour,
      emissiveIntensity: animated ? (ctx.pal.isLight ? 0.3 : 0.75) : 0.12,
      roughness: 0.4,
    }),
  );
  group.add(tube);
  if (animated) {
    const pulse = new THREE.Mesh(
      new THREE.SphereGeometry(1.75, 14, 14),
      new THREE.MeshBasicMaterial({ color: ctx.pal.pulse }),
    );
    pulse.userData.offset = Math.random();
    group.add(pulse);
    ctx.pulses.push(pulse);
    ctx.paths.push(curve);
  }
  return tube;
}

function buildCircuitScene(ctx: BuildContext, reducedMotion: boolean) {
  const { circuit, sim, group, pal } = ctx;
  const scale = 0.14;
  const compById = new Map(circuit.components.map((c) => [c.id, c]));
  const catMap = pal.isLight ? CATEGORY_COLOR_LIGHT : CATEGORY_COLOR_DARK;
  const sigMap = { [ZERO]: pal.sigZero, [ONE]: pal.sigOne, [UNK]: pal.sigX, [HI]: pal.sigZ } as Record<number, number>;

  for (const comp of circuit.components) {
    const def = COMPONENTS[comp.type];
    if (!def) continue;
    const bb = compBBox(comp);
    const colour = catMap[def.category] ?? 0x64748b;
    const height = def.category === "sys" || def.category === "mem" ? 16 : 9;
    const cx = (bb.x + bb.w / 2) * scale;
    const cz = (bb.y + bb.h / 2) * scale;
    const selected = useLabStore.getState().selection.comps.includes(comp.id);
    cadBox(group, pal, cx, height / 2, cz, Math.max(4, bb.w * scale - 1.2), height, Math.max(4, bb.h * scale - 1.2), colour, selected);

    const label = String(comp.params.label ?? "") || def.name.replace(/\s*\(.*\)$/, "");
    if (circuit.components.length <= 60) {
      const sprite = makeLabel(label, pal, selected ? "active" : "normal");
      sprite.scale.set(14, 3.4, 1);
      sprite.position.set(cx, height + 4, cz);
      group.add(sprite);
    }
  }

  for (const w of circuit.wires) {
    const a = compById.get(w.from.comp);
    const b = compById.get(w.to.comp);
    if (!a || !b) continue;
    const defA = COMPONENTS[a.type];
    const defB = COMPONENTS[b.type];
    if (!defA || !defB) continue;
    const pinA = getPins(defA, a.params).find((p) => p.name === w.from.pin);
    const pinB = getPins(defB, b.params).find((p) => p.name === w.to.pin);
    if (!pinA || !pinB) continue;
    const pa = pinWorld(a, pinA);
    const pb = pinWorld(b, pinB);
    const net = sim?.netlist.netOfPin.get(pinKey(w.from.comp, w.from.pin));
    const value = net ? sim?.netValues.get(net.id) : undefined;
    const bit = busBit(value);
    const colour = sigMap[bit] ?? pal.sigZero;
    wire(
      group,
      ctx,
      new THREE.Vector3(pa.x * scale, 8, pa.y * scale),
      new THREE.Vector3(pb.x * scale, 8, pb.y * scale),
      colour,
      !reducedMotion && bit === ONE,
    );
  }
}

const DATAPATH_BLOCKS = [
  { id: "pc", label: "PC", x: -72, z: 0, colour: 0x0284c7 },
  { id: "mem", label: "MEMORY", x: -34, z: 0, colour: 0xdb2777 },
  { id: "ir", label: "IR", x: 2, z: -28, colour: 0x7c3aed },
  { id: "ctrl", label: "CONTROL", x: 2, z: 28, colour: 0xd97706 },
  { id: "alu", label: "ALU", x: 40, z: 0, colour: 0x0891b2 },
  { id: "acc", label: "ACC", x: 76, z: 0, colour: 0x059669 },
];

function buildDatapathScene(ctx: BuildContext, phase: number, acc: number, pc: number, mnemonic: string) {
  const { group, pal } = ctx;
  const active = Math.max(0, Math.min(3, phase));
  DATAPATH_BLOCKS.forEach((b) => {
    const hot =
      (active === 0 && (b.id === "pc" || b.id === "mem")) ||
      (active === 1 && (b.id === "ir" || b.id === "ctrl")) ||
      (active === 2 && (b.id === "alu" || b.id === "mem")) ||
      (active === 3 && (b.id === "acc" || b.id === "ctrl"));
    cadBox(group, pal, b.x, 9, b.z, 24, 18, 18, b.colour, hot);
    const sprite = makeLabel(b.label, pal, hot ? "active" : "normal");
    sprite.scale.set(24, 5.8, 1);
    sprite.position.set(b.x, 24, b.z);
    group.add(sprite);
  });

  const links: [string, string][] = [
    ["pc", "mem"],
    ["mem", "ir"],
    ["ir", "ctrl"],
    ["ctrl", "alu"],
    ["mem", "alu"],
    ["alu", "acc"],
    ["acc", "mem"],
  ];
  for (const [aId, bId] of links) {
    const a = DATAPATH_BLOCKS.find((b) => b.id === aId)!;
    const b = DATAPATH_BLOCKS.find((x) => x.id === bId)!;
    wire(group, ctx, new THREE.Vector3(a.x, 9, a.z), new THREE.Vector3(b.x, 9, b.z), pal.sigOne, true);
  }

  const info = makeLabel(`${mnemonic}  PC=${pc} ACC=${acc}`, pal, "active");
  info.position.set(0, 48, -26);
  info.scale.set(56, 12.5, 1);
  group.add(info);

  const phases = ["FETCH", "DECODE", "EXECUTE", "WRITEBACK"];
  phases.forEach((p, i) => {
    const s = makeLabel(i === active ? `▶ ${p}` : p, pal, i === active ? "active" : "muted");
    s.position.set(-69 + i * 46, 5, 56);
    s.scale.set(36, 8.5, 1);
    group.add(s);
  });
}

function buildPipelineScene(ctx: BuildContext, cycle: number) {
  const { group, pal } = ctx;
  const stages = ["FETCH", "DECODE", "EXECUTE"];
  const instructions = 5;
  stages.forEach((s, si) => {
    cadBox(group, pal, -60 + si * 60, 3, 0, 50, 6, 92, pal.stagePlate, false);
    const label = makeLabel(s, pal, "normal");
    label.scale.set(28, 6.8, 1);
    label.position.set(-60 + si * 60, 12, -56);
    group.add(label);
  });
  for (let i = 0; i < instructions; i++) {
    const stage = (cycle % 8) - i;
    if (stage < 0 || stage > 2) continue;
    const stalled = i === 3 && stage === 1 && cycle % 8 >= 4;
    const colour = stalled ? pal.sigX : pal.sigOne;
    cadBox(group, pal, -60 + stage * 60, 12, -30 + i * 16, 34, 8, 12, colour, true);
    const tag = makeLabel(stalled ? `I${i + 1} STALL` : `I${i + 1}`, pal, stalled ? "warn" : "active");
    tag.position.set(-60 + stage * 60, 22, -30 + i * 16);
    tag.scale.set(22, 5.4, 1);
    group.add(tag);
  }
}

function buildMemoryScene(
  ctx: BuildContext,
  lines: { valid: boolean; tag: number; data: number }[],
  hit: boolean,
  hits: number,
  misses: number,
) {
  const { group, pal } = ctx;
  lines.slice(0, 16).forEach((line, i) => {
    const colour = !line.valid ? pal.stagePlate : hit && i === 0 ? pal.sigOne : 0xdb2777;
    cadBox(group, pal, -70 + (i % 8) * 20, 8, i < 8 ? -14 : 14, 15, 15, 15, colour, line.valid);
    const s = makeLabel(line.valid ? `T${line.tag}:${line.data}` : "empty", pal, line.valid ? "normal" : "muted");
    s.position.set(-70 + (i % 8) * 20, 21, i < 8 ? -14 : 14);
    s.scale.set(17, 4.4, 1);
    group.add(s);
  });
  cadBox(group, pal, 92, 12, 0, 26, 24, 26, 0x0284c7, true);
  const label = makeLabel("CPU", pal, "normal");
  label.scale.set(20, 5, 1);
  label.position.set(92, 30, 0);
  group.add(label);
  wire(group, ctx, new THREE.Vector3(62, 10, 0), new THREE.Vector3(79, 10, 0), hit ? pal.sigOne : pal.sigX, true);
  const stats = makeLabel(`HITS ${hits} · MISSES ${misses}`, pal, hit ? "active" : "warn");
  stats.position.set(8, 38, -42);
  stats.scale.set(50, 10.5, 1);
  group.add(stats);
}

export default function View3D() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const gridRef = useRef<THREE.GridHelper | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const ctxRef = useRef<BuildContext | null>(null);
  const frames = useRef<number[]>([]);
  const fpsStamp = useRef(0);
  const lowStreak = useRef(0);
  const framed = useRef<string | null>(null);
  const [phase, setPhase] = useState(0);

  const scene3d = useLabStore((s) => s.scene3d);
  const setScene3d = useLabStore((s) => s.setScene3d);
  const setView3d = useLabStore((s) => s.setView3d);
  const theme = useLabStore((s) => s.theme);
  const highContrast = useLabStore((s) => s.highContrast);
  const reducedMotion = useLabStore((s) => s.reducedMotion);
  const circuit = useLabStore((s) => s.circuit);
  const sim = useLabStore((s) => s.sim);
  const tick = useLabStore((s) => s.tick);

  const [fps, setFps] = useState(60);
  const [degraded, setDegraded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pal = useMemo(() => palette3dFor(theme, highContrast), [theme, highContrast]);

  const cpuState = useMemo(() => {
    if (!sim) return null;
    const cpuComp = circuit.components.find((c) => c.type === "micro_cpu");
    if (!cpuComp) return null;
    return sim.states[cpuComp.id] as CpuState | undefined;
  }, [sim, circuit]);

  const cacheState = useMemo(() => {
    if (!sim) return null;
    const cacheComp = circuit.components.find((c) => c.type === "cache");
    if (!cacheComp) return null;
    return sim.states[cacheComp.id] as
      | { valid: boolean[]; tags: number[]; data: number[]; hits: number; misses: number; hit: boolean }
      | undefined;
  }, [sim, circuit]);

  /* renderer bootstrap */
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
    } catch (err) {
      setError(`WebGL could not start: ${(err as Error).message}`);
      return;
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    renderer.setClearColor(pal.clear);
    mount.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(pal.clear, 240, 680);
    sceneRef.current = scene;
    const camera = new THREE.PerspectiveCamera(48, mount.clientWidth / Math.max(1, mount.clientHeight), 1, 2000);
    camera.position.set(0, 82, 150);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2.05;
    controlsRef.current = controls;

    scene.add(new THREE.AmbientLight(0xffffff, 0.78));
    const dir = new THREE.DirectionalLight(0xffffff, 1.05);
    dir.position.set(90, 180, 100);
    scene.add(dir);

    const grid = new THREE.GridHelper(400, 40, pal.gridMajor, pal.gridMinor);
    scene.add(grid);
    gridRef.current = grid;

    const group = new THREE.Group();
    scene.add(group);
    groupRef.current = group;
    ctxRef.current = { group, circuit, sim, pal, pulses: [], paths: [] };

    const ro = new ResizeObserver(() => {
      if (!mount || !rendererRef.current || !cameraRef.current) return;
      const w = mount.clientWidth;
      const h = mount.clientHeight;
      rendererRef.current.setSize(w, h);
      cameraRef.current.aspect = w / Math.max(1, h);
      cameraRef.current.updateProjectionMatrix();
    });
    ro.observe(mount);

    renderer.setAnimationLoop(() => {
      const now = performance.now();
      frames.current.push(now);
      frames.current = frames.current.filter((t) => now - t < 1000);
      if (frames.current.length > 2 && now - fpsStamp.current > 500) {
        fpsStamp.current = now;
        const value = Math.round((frames.current.length * 1000) / (now - frames.current[0]));
        setFps(value);
        lowStreak.current = value < 18 ? lowStreak.current + 1 : 0;
        setDegraded(lowStreak.current >= 6);
      }
      const ctx = ctxRef.current;
      if (ctx && !useLabStore.getState().reducedMotion) {
        const t = (now % 2400) / 2400;
        ctx.pulses.forEach((pulse, i) => {
          const path = ctx.paths[i];
          if (!path) return;
          const u = (t + (pulse.userData.offset as number)) % 1;
          pulse.position.copy(path.getPointAt(u));
          pulse.visible = true;
        });
      }
      controlsRef.current?.update();
      rendererRef.current?.render(sceneRef.current!, cameraRef.current!);
    });

    return () => {
      renderer.setAnimationLoop(null);
      ro.disconnect();
      controls.dispose();
      group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose?.();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose();
      });
      renderer.dispose();
      if (renderer.domElement.parentElement === mount) mount.removeChild(renderer.domElement);
      rendererRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* update stage background & grid when theme/contrast toggles */
  useEffect(() => {
    const renderer = rendererRef.current;
    const scene = sceneRef.current;
    if (!renderer || !scene) return;
    renderer.setClearColor(pal.clear);
    if (scene.fog instanceof THREE.Fog) scene.fog.color.setHex(pal.clear);
    if (gridRef.current) {
      scene.remove(gridRef.current);
      gridRef.current.geometry.dispose();
    }
    const nextGrid = new THREE.GridHelper(400, 40, pal.gridMajor, pal.gridMinor);
    scene.add(nextGrid);
    gridRef.current = nextGrid;
  }, [pal]);

  useEffect(() => {
    if ((scene3d !== "datapath" && scene3d !== "pipeline") || reducedMotion) return;
    const id = window.setInterval(() => setPhase((p) => p + 1), 900);
    return () => window.clearInterval(id);
  }, [scene3d, reducedMotion]);

  useEffect(() => {
    const group = groupRef.current;
    const ctx = ctxRef.current;
    if (!group || !ctx) return;
    while (group.children.length) {
      const child = group.children[0] as THREE.Mesh;
      group.remove(child);
      child.geometry?.dispose?.();
      const mat = child.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose?.();
    }
    ctx.pulses = [];
    ctx.paths = [];
    ctx.circuit = circuit;
    ctx.sim = sim;
    ctx.pal = pal;

    if (scene3d === "datapath") {
      const s = cpuState;
      buildDatapathScene(ctx, reducedMotion ? 3 : phase % 4, s?.acc ?? 0, s?.pc ?? 0, s?.lastMnemonic ?? "READY");
    } else if (scene3d === "pipeline") {
      buildPipelineScene(ctx, reducedMotion ? tick : phase);
    } else if (scene3d === "memory") {
      const c = cacheState;
      const lines = c
        ? c.valid.map((v, i) => ({ valid: v, tag: c.tags[i], data: c.data[i] }))
        : [0, 1, 2, 3].map(() => ({ valid: false, tag: 0, data: 0 }));
      buildMemoryScene(ctx, lines, Boolean(c?.hit), c?.hits ?? 0, c?.misses ?? 0);
    } else {
      buildCircuitScene(ctx, reducedMotion);
    }

    const cam = cameraRef.current;
    const controls = controlsRef.current;
    if (framed.current !== scene3d && cam && controls) {
      const box = new THREE.Box3().setFromObject(group);
      if (!box.isEmpty()) {
        framed.current = scene3d;
        const sphere = box.getBoundingSphere(new THREE.Sphere());
        const v = THREE.MathUtils.degToRad(cam.fov) / 2;
        const h = Math.atan(Math.tan(v) * cam.aspect);
        const dist = (sphere.radius / Math.sin(Math.min(v, h))) * 1.08;
        cam.position.copy(sphere.center).addScaledVector(new THREE.Vector3(0, 0.52, 0.86).normalize(), dist);
        controls.target.copy(sphere.center);
        cam.far = Math.max(2000, dist * 5);
        cam.updateProjectionMatrix();
        if (sceneRef.current?.fog instanceof THREE.Fog) {
          sceneRef.current.fog.near = dist * 1.5;
          sceneRef.current.fog.far = dist * 4.2;
        }
      }
    }
  }, [scene3d, circuit, sim, tick, cpuState, cacheState, reducedMotion, phase, pal]);

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 bg-[var(--canvas-bg)] p-6 text-center">
        <p className="text-sm font-extrabold text-[var(--warn-text)]">3D Explainer Unavailable</p>
        <p className="max-w-sm text-xs text-[var(--muted)]">{error}</p>
        <button type="button" className="btn btn-sm btn-primary" onClick={() => setView3d(false)}>
          Return to 2D Schematic
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-[var(--canvas-bg)]">
      <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-1.5 xl:flex-nowrap">
        <span className="mr-1 hidden text-[10px] font-extrabold uppercase tracking-[0.14em] text-[var(--muted)] sm:inline">Scene</span>
        {(["circuit", "datapath", "pipeline", "memory"] as const).map((s) => (
          <button
            key={s}
            type="button"
            className={`btn btn-sm ${scene3d === s ? "btn-active" : ""}`}
            onClick={() => setScene3d(s)}
            aria-pressed={scene3d === s}
          >
            {s === "circuit" ? "Circuit" : s === "datapath" ? "Datapath" : s === "pipeline" ? "Pipeline" : "Cache"}
          </button>
        ))}
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => {
            framed.current = null;
            setPhase((p) => p + 1);
          }}
          title="Reset 3D camera framing"
        >
          <Icon name="fit" size={13} /> <span className="hidden md:inline">Frame</span>
        </button>
        <span className="ml-auto font-mono text-[11px] font-bold tabular-nums text-[var(--muted)]">{fps} fps</span>
        <button type="button" className="btn btn-sm" onClick={() => setView3d(false)}>
          <Icon name="close" size={13} /> 2D CAD
        </button>
      </div>

      <div ref={mountRef} className="relative min-h-0 flex-1" />

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-[11px] text-[var(--muted)]">
        <span className="font-medium text-[var(--text)]">{SCENE_CAPTION[scene3d]}</span>
        <span className="font-mono text-[10px]">Drag orbit · Scroll zoom · Right-drag pan</span>
      </div>

      {degraded && (
        <p className="flex items-center justify-between gap-2 border-t border-[var(--warn-border)] bg-[var(--warn-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--warn-text)]">
          <span>Frame rate is low ({fps} fps). 3D is optional — return to 2D CAD for maximum speed.</span>
          <button type="button" className="btn btn-sm" onClick={() => setView3d(false)}>
            Switch to 2D
          </button>
        </p>
      )}
    </div>
  );
}
