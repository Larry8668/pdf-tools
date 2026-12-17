// Main-thread client for the Pyodide worker that runs file_kit.

export interface LogLine { level: string; message: string }
export interface PyFile { name: string; data: Uint8Array }
export interface PyReply<T> { result: T; files: PyFile[]; log: LogLine[] }

type Listener = (state: EngineState) => void;
export type EngineState = { phase: "idle" | "loading" | "ready" | "failed"; text: string; progress?: number };

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
const listeners = new Set<Listener>();
let state: EngineState = { phase: "idle", text: "" };

function setState(s: EngineState) {
  state = s;
  listeners.forEach((l) => l(s));
}

function ensure(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./py.worker.ts", import.meta.url), { type: "module" });
  setState({ phase: "loading", text: "Starting the PDF engine", progress: 0.02 });
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === "status") return setState({ phase: "loading", text: m.text, progress: m.progress });
    if (m.type === "ready") return setState({ phase: "ready", text: "PDF engine ready", progress: 1 });
    if (m.type === "fatal") {
      setState({ phase: "failed", text: m.error });
      pending.forEach((p) => p.reject(new Error(m.error)));
      pending.clear();
      worker?.terminate();
      worker = null;
      return;
    }
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.ok) p.resolve(m);
    else p.reject(Object.assign(new Error(m.error), { log: m.log as LogLine[] }));
  };
  return worker;
}

function send<T>(msg: Record<string, unknown>, transfer: Transferable[] = []): Promise<T> {
  const w = ensure();
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ ...msg, id }, transfer);
  });
}

/** Start loading Python and PyMuPDF early, so the first action feels instant. */
export function warmPdfEngine() { ensure(); }

export const engineState = () => state;

export function onEngine(l: Listener): () => void {
  listeners.add(l);
  l(state);
  return () => listeners.delete(l);
}

/** Copy a file into the engine once; later calls refer to it by key. */
export async function put(file: Blob, name: string): Promise<string> {
  const key = crypto.randomUUID();
  const data = await file.arrayBuffer();
  await send({ type: "put", key, name, data }, [data]);
  return key;
}

export function drop(key: string) {
  if (worker) send({ type: "drop", key }).catch(() => {});
}

export async function run<T = Record<string, unknown>>(op: string, args: Record<string, unknown>): Promise<PyReply<T>> {
  return send<PyReply<T>>({ type: "call", op, args });
}

export function fileOf(reply: PyReply<unknown>, name: string): Uint8Array {
  const f = reply.files.find((x) => x.name === name);
  if (!f) throw new Error(`Missing output ${name}`);
  return f.data;
}
