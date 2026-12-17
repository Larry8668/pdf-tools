// Main-thread client for the background-removal worker.
import type { ModelId } from "./models";

export type BgProgress =
  | { phase: "download"; loaded: number; total: number }
  | { phase: "verify" | "init" }
  | { phase: "segment"; key: string };

export interface ExportOpts {
  refine: boolean; maskOnly: boolean; crop: boolean;
  bg: [number, number, number] | null; type: "image/png" | "image/webp" | "image/jpeg";
}

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
const progress = new Set<(p: BgProgress) => void>();

function ensure() {
  if (worker) return worker;
  worker = new Worker(new URL("./bg.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === "progress") { progress.forEach((l) => l(m)); return; }
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.ok) p.resolve(m); else p.reject(new Error(m.error));
  };
  worker.onerror = (e) => {
    pending.forEach((p) => p.reject(new Error(e.message || "The background-removal worker crashed.")));
    pending.clear();
    worker = null;
  };
  return worker;
}

function send<T>(msg: Record<string, unknown>): Promise<T> {
  const w = ensure();
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ ...msg, id });
  });
}

export function onBgProgress(l: (p: BgProgress) => void) {
  progress.add(l);
  return () => progress.delete(l);
}

export const probe = () => send<{ webgpu: boolean; cached: ModelId[] }>({ type: "probe" });
export const loadModel = (model: ModelId) => send<void>({ type: "load", model });
export const segment = (key: string, file: Blob, model: ModelId) =>
  send<{ w: number; h: number; ms: number }>({ type: "run", key, file, model });
export const exportImage = (key: string, opts: ExportOpts) =>
  send<{ blob: Blob; w: number; h: number; cropped: boolean }>({ type: "export", key, opts });
export const forget = (key: string) => { if (worker) send({ type: "forget", key }).catch(() => {}); };

/** Restart the worker, e.g. after WebGPU fails, so the next model starts clean. */
export function resetWorker() {
  worker?.terminate();
  worker = null;
  pending.forEach((p) => p.reject(new Error("Cancelled")));
  pending.clear();
}
