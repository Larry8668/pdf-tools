/// <reference lib="webworker" />
// Pyodide worker: loads Python, PyMuPDF and the file_kit package once, then
// runs bridge.py ops one at a time.

import bridgeSource from "./bridge.py?raw";
import { PDF_CACHE, cacheFetches } from "./cache";

// Python, its packages and pypdf's wheel are kept on the device after the first visit.
cacheFetches(PDF_CACHE, ["cdn.jsdelivr.net", "pypi.org", "files.pythonhosted.org"]);

const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v0.29.3/full/";
const PYPDF = "pypdf==6.9.2";

// The CLI's own modules. cli_* (argparse front ends) aren't needed here.
const sources = import.meta.glob(["../../../file_kit/*.py", "!../../../file_kit/cli*.py"], {
  query: "?raw", import: "default", eager: true,
}) as Record<string, string>;

interface PyodideApi {
  FS: {
    mkdirTree(p: string): void;
    writeFile(p: string, d: Uint8Array | string): void;
    readFile(p: string): Uint8Array;
    readdir(p: string): string[];
    rmdir(p: string): void;
    unlink(p: string): void;
    analyzePath(p: string): { exists: boolean };
  };
  loadPackage(names: string[], opts?: object): Promise<void>;
  runPythonAsync(code: string): Promise<unknown>;
  globals: { get(name: string): unknown };
}

const post = (m: unknown, transfer: Transferable[] = []) => (self as DedicatedWorkerGlobalScope).postMessage(m, transfer);

let py: PyodideApi | null = null;
let call: ((op: string, args: string) => string) | null = null;

async function boot() {
  post({ type: "status", text: "Downloading Python (one time)", progress: 0.05 });
  const { loadPyodide } = await import(/* @vite-ignore */ `${PYODIDE}pyodide.mjs`);
  py = (await loadPyodide({ indexURL: PYODIDE })) as PyodideApi;
  post({ type: "status", text: "Downloading PyMuPDF", progress: 0.35 });
  await py.loadPackage(["pymupdf", "numpy", "pillow", "micropip"], { messageCallback: () => {} });
  post({ type: "status", text: "Installing pypdf", progress: 0.8 });
  await py.runPythonAsync(`import micropip\nawait micropip.install("${PYPDF}")`);
  post({ type: "status", text: "Starting up", progress: 0.92 });
  py.FS.mkdirTree("/lib/file_kit");
  for (const [path, text] of Object.entries(sources)) {
    py.FS.writeFile(`/lib/file_kit/${path.split("/").pop()}`, text);
  }
  py.FS.writeFile("/lib/bridge.py", bridgeSource);
  py.FS.mkdirTree("/docs");
  await py.runPythonAsync(`import sys\nsys.path.insert(0, "/lib")\nimport bridge`);
  const bridge = py.globals.get("bridge") as { call: (op: string, args: string) => string };
  call = (op, args) => bridge.call(op, args);
  post({ type: "ready" });
}

const booting = boot().catch((e) => {
  post({ type: "fatal", error: `The PDF engine failed to load: ${e?.message ?? e}` });
  throw e;
});

type Msg =
  | { id: number; type: "put"; key: string; name: string; data: ArrayBuffer }
  | { id: number; type: "drop"; key: string }
  | { id: number; type: "call"; op: string; args: Record<string, unknown> };

// One job at a time: Python is single-threaded and ops share /out.
let queue: Promise<unknown> = Promise.resolve();

self.onmessage = (e: MessageEvent<Msg>) => {
  const msg = e.data;
  queue = queue.then(() => handle(msg)).catch(() => {});
};

function safeName(name: string) {
  return name.replace(/[^\w.\- ]+/g, "_").slice(-120) || "file";
}

async function handle(msg: Msg) {
  try {
    await booting;
    const fs = py!.FS;
    if (msg.type === "put") {
      const dir = `/docs/${msg.key}`;
      fs.mkdirTree(dir);
      fs.writeFile(`${dir}/${safeName(msg.name)}`, new Uint8Array(msg.data));
      post({ id: msg.id, ok: true });
    } else if (msg.type === "drop") {
      const dir = `/docs/${msg.key}`;
      if (fs.analyzePath(dir).exists) {
        for (const f of fs.readdir(dir)) if (f !== "." && f !== "..") fs.unlink(`${dir}/${f}`);
        fs.rmdir(dir);
      }
      post({ id: msg.id, ok: true });
    } else {
      const reply = JSON.parse(call!(msg.op, JSON.stringify(msg.args)));
      const files: { name: string; data: Uint8Array }[] = [];
      if (reply.ok) {
        for (const name of fs.readdir("/out")) {
          if (name === "." || name === "..") continue;
          files.push({ name, data: fs.readFile(`/out/${name}`) });
        }
      }
      if (reply.trace) console.error(reply.trace);
      post({ id: msg.id, ...reply, files }, files.map((f) => f.data.buffer as ArrayBuffer));
    }
  } catch (err) {
    post({ id: msg.id, ok: false, error: (err as Error)?.message ?? String(err) });
  }
}
