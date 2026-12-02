"use client";

/**
 * hooks.ts — workspace-level behaviour: keyboard shortcuts, the run loop,
 * autosave / restore, reduced-motion detection, share-link loading and
 * progress sync.
 */
import { useEffect, useRef } from "react";
import { COMPONENTS, getPins } from "./components";
import { getExample } from "./examples";
import { getLab } from "./labs";
import { restoreWorkspace, safeStorage, saveWorkspace, STORAGE_KEY, useLabStore } from "./store";

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
}

/** Global editor shortcuts. Ignored while the user is typing in a field. */
export function useKeyboardShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useLabStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && key === "k") {
        e.preventDefault();
        s.setModal(s.modal === "command" ? null : "command");
        return;
      }
      if (mod && key === "s") {
        e.preventDefault();
        s.setStatus(saveWorkspace() ? "Workspace saved in this browser." : "This browser blocks local storage — use File → Export instead.");
        return;
      }
      if (e.key === "Escape" && s.modal) {
        e.preventDefault();
        s.setModal(null);
        return;
      }
      if (isTyping(e.target) || s.modal) return;

      if (mod) {
        if (key === "z" && !e.shiftKey) s.undo();
        else if (key === "y" || (key === "z" && e.shiftKey)) s.redo();
        else if (key === "d") s.duplicateSelection();
        else if (key === "c") s.copySelection();
        else if (key === "v") s.paste();
        else if (key === "a") s.selectAll();
        else return;
        e.preventDefault();
        return;
      }

      switch (e.key) {
        case "Delete":
        case "Backspace":
          if (s.selection.comps.length || s.selection.wires.length) {
            e.preventDefault();
            s.deleteSelection();
          }
          break;
        case "r":
        case "R":
          s.rotateSelection();
          break;
        case "p":
        case "P": {
          const comp = s.circuit.components.find((c) => c.id === s.selection.comps[0]);
          const def = comp ? COMPONENTS[comp.type] : undefined;
          if (comp && def) {
            const pins = getPins(def, comp.params);
            const pin = pins.find((p) => p.dir === "out") ?? pins[0];
            if (pin) s.toggleProbe(`${comp.id}.${pin.name}`);
          } else {
            s.setStatus("Select a part first, then press P to probe it.");
          }
          break;
        }
        case "g":
        case "G":
          s.makeSubcircuit();
          break;
        case "u":
        case "U":
          s.unpackSubcircuit();
          break;
        case "f":
        case "F":
          s.fitView();
          break;
        case "?":
          e.preventDefault();
          s.setModal("shortcuts");
          break;
        case "Escape":
          if (s.pendingPin) s.setPendingPin(null);
          else s.clearSelection();
          break;
        case "F5":
          e.preventDefault();
          s.toggleRun();
          break;
        case "F6":
          e.preventDefault();
          s.step();
          break;
        case "ArrowLeft":
        case "ArrowRight":
        case "ArrowUp":
        case "ArrowDown": {
          if (!s.selection.comps.length) break;
          e.preventDefault();
          const d = e.shiftKey ? 50 : 10;
          s.nudge(e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0, e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0);
          break;
        }
        default:
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** Advances the clock while the transport is in Run mode. */
export function useRunLoop() {
  const running = useLabStore((s) => s.running);
  const speedMs = useLabStore((s) => s.speedMs);
  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => useLabStore.getState().step(), speedMs);
    return () => window.clearInterval(id);
  }, [running, speedMs]);
}

/** Honours the OS reduced-motion preference. */
export function useReducedMotion() {
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => useLabStore.getState().setReducedMotion(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);
}

/** Debounced autosave of the circuit, lab work and progress to this browser. */
export function useAutosave() {
  const timer = useRef<number | null>(null);
  useEffect(() => {
    const unsubscribe = useLabStore.subscribe((state, prev) => {
      if (
        state.circuit === prev.circuit &&
        state.activeLabId === prev.activeLabId &&
        state.completedSteps === prev.completedSteps &&
        state.quizAnswers === prev.quizAnswers &&
        state.theme === prev.theme &&
        state.highContrast === prev.highContrast
      ) {
        return;
      }
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(saveWorkspace, 500);
    });
    return () => {
      unsubscribe();
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);
}

/**
 * Boot: restore the local session, then honour ?lab=, ?example= and ?project=
 * (share link) query parameters.
 */
export function useWorkspaceBoot() {
  useEffect(() => {
    const raw = safeStorage.get(STORAGE_KEY);
    if (raw) restoreWorkspace(raw);
    const s = useLabStore.getState();
    const params = new URLSearchParams(window.location.search);
    const labId = params.get("lab");
    const example = params.get("example");
    const project = params.get("project");

    if (labId && getLab(labId)) {
      if (useLabStore.getState().activeLabId !== labId) s.startLab(labId);
      return;
    }
    if (example) {
      const c = getExample(example);
      if (c) s.openExample(c);
      return;
    }
    if (project) {
      s.setStatus("Loading the shared circuit…");
      fetch(`/api/projects/${encodeURIComponent(project)}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status === 404 ? "link not found" : `server error ${r.status}`))))
        .then((json: { project: { name: string; data: unknown } }) => {
          if (!s.openExample(json.project.data, `Opened shared circuit "${json.project.name}".`)) throw new Error("the stored circuit is invalid");
        })
        .catch((err: Error) => s.setStatus(`Could not open the shared circuit: ${err.message}.`));
    }
  }, []);
}

/** Merges checkpoint progress previously synced for this device. */
export function useProgressSync() {
  useEffect(() => {
    const { deviceKey } = useLabStore.getState();
    fetch(`/api/progress?deviceKey=${encodeURIComponent(deviceKey)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { progress?: { labId: string; stepIndex: number; passed: boolean }[] } | null) => {
        if (!json?.progress?.length) return;
        useLabStore.setState((state) => {
          const completed = { ...state.completedSteps };
          for (const row of json.progress ?? []) {
            if (!row.passed || !getLab(row.labId)) continue;
            completed[row.labId] = Array.from(new Set([...(completed[row.labId] ?? []), row.stepIndex]));
          }
          return { completedSteps: completed };
        });
      })
      .catch(() => undefined); // offline is fine: local progress still works
  }, []);
}
