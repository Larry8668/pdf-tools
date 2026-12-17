/// <reference lib="webworker" />
// Background removal, the same pipeline as file_kit/remove_bg.py:
// resize to 1024x1024, segment, upscale the mask, then re-estimate edge colours
// with blur fusion (Forte & Pitié, ICIP 2021) so old backgrounds don't halo.

import * as ort from "onnxruntime-web/webgpu";
import { MODELS, type ModelId } from "./models";
import { MODEL_CACHE, RUNTIME_CACHE, cacheFetches } from "./cache";

cacheFetches(RUNTIME_CACHE, ["cdn.jsdelivr.net"]);

ort.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/";
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
ort.env.logLevel = "error";

const CACHE = MODEL_CACHE;
const post = (m: unknown, t: Transferable[] = []) => (self as DedicatedWorkerGlobalScope).postMessage(m, t);

let session: ort.InferenceSession | null = null;
let sessionModel: ModelId | null = null;
let loading: Promise<void> | null = null;

interface Item { w: number; h: number; rgba: Uint8ClampedArray; mask: Uint8Array; refined: Uint8ClampedArray | null }
const items = new Map<string, Item>();

async function fetchModel(id: ModelId): Promise<ArrayBuffer> {
  const m = MODELS[id];
  const key = new URL(`/model-cache/${id}/${m.sha256}`, self.location.origin).href;
  const cache = await caches.open(CACHE).catch(() => null);
  const hit = await cache?.match(key);
  if (hit) return hit.arrayBuffer();

  const buf = new Uint8Array(m.bytes);
  let done = 0;
  for (const url of m.urls) {
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`Model download failed (HTTP ${res.status}).`);
    const reader = res.body.getReader();
    for (;;) {
      const { done: end, value } = await reader.read();
      if (end) break;
      if (done + value.length > buf.length) throw new Error("Model download was larger than expected.");
      buf.set(value, done);
      done += value.length;
      post({ type: "progress", phase: "download", loaded: done, total: m.bytes });
    }
  }
  if (done !== m.bytes) throw new Error("Model download was cut short. Try again.");
  post({ type: "progress", phase: "verify" });
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
  const hex = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (hex !== m.sha256) throw new Error("The downloaded model failed its checksum; nothing was saved. Try again.");
  await cache?.put(key, new Response(buf, { headers: { "content-type": "application/octet-stream" } })).catch(() => {});
  return buf.buffer;
}

async function load(id: ModelId) {
  if (session && sessionModel === id) return;
  if (loading) await loading.catch(() => {});
  if (session && sessionModel === id) return;
  loading = (async () => {
    await session?.release().catch(() => {});
    session = null;
    const bytes = await fetchModel(id);
    post({ type: "progress", phase: "init" });
    const m = MODELS[id];
    session = await ort.InferenceSession.create(bytes, {
      executionProviders: m.webgpu ? ["webgpu"] : ["wasm"],
      graphOptimizationLevel: "all",
    });
    sessionModel = id;
  })();
  try { await loading; } finally { loading = null; }
}

function canvas(w: number, h: number) {
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return { c, ctx };
}

async function segment(bitmap: ImageBitmap, w: number, h: number): Promise<Uint8Array> {
  const m = MODELS[sessionModel!];
  const S = m.size;
  const { ctx } = canvas(S, S);
  ctx.drawImage(bitmap, 0, 0, S, S);
  const px = ctx.getImageData(0, 0, S, S).data;
  const plane = S * S;
  const x = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) x[c * plane + i] = (px[i * 4 + c] / 255 - m.mean[c]) / m.std[c];
  }
  const feeds = { [session!.inputNames[0]]: new ort.Tensor("float32", x, [1, 3, S, S]) };
  const out = await session!.run(feeds);
  const t = out[session!.outputNames[0]];
  const pred = (await t.getData()) as Float32Array;
  Object.values(out).forEach((v) => v.dispose?.());

  // Probability to an 8-bit image, then bilinear upscale to the photo's size.
  const small = new ImageData(S, S);
  for (let i = 0; i < plane; i++) {
    let p = pred[i];
    if (m.sigmoid) p = 1 / (1 + Math.exp(-p));
    const v = Math.round(Math.min(1, Math.max(0, p)) * 255);
    small.data[i * 4] = small.data[i * 4 + 1] = small.data[i * 4 + 2] = v;
    small.data[i * 4 + 3] = 255;
  }
  const a = canvas(S, S);
  a.ctx.putImageData(small, 0, 0);
  const b = canvas(w, h);
  b.ctx.drawImage(a.c, 0, 0, w, h);
  const big = b.ctx.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = big[i * 4];
  return mask;
}

// ---- edge refinement (port of estimate_foreground / _blur_fusion / _box_blur)

const COARSE = 90, FINE = 6, REACH = COARSE + FINE, STRIP = 512;

/** Mean over a (2r+1) square window with clamped edges; `ch` interleaved channels. */
function boxBlur(src: Float32Array, w: number, h: number, ch: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  // rows (axis 0 in numpy), then columns
  const ky = Math.min(r, h - 1), kx = Math.min(r, w - 1);
  const ny = 2 * ky + 1, nx = 2 * kx + 1;
  for (let x = 0; x < w; x++) {
    for (let c = 0; c < ch; c++) {
      const at = (y: number) => src[(Math.min(h - 1, Math.max(0, y)) * w + x) * ch + c];
      let s = 0;
      for (let y = -ky; y <= ky; y++) s += at(y);
      for (let y = 0; y < h; y++) {
        tmp[(y * w + x) * ch + c] = s / ny;
        s += at(y + ky + 1) - at(y - ky);
      }
    }
  }
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let c = 0; c < ch; c++) {
      const at = (x: number) => tmp[(row + Math.min(w - 1, Math.max(0, x))) * ch + c];
      let s = 0;
      for (let x = -kx; x <= kx; x++) s += at(x);
      for (let x = 0; x < w; x++) {
        out[(row + x) * ch + c] = s / nx;
        s += at(x + kx + 1) - at(x - kx);
      }
    }
  }
  return out;
}

function blurFusion(img: Float32Array, fg: Float32Array, bg: Float32Array, a: Float32Array,
  w: number, h: number, r: number): [Float32Array, Float32Array] {
  const n = w * h, eps = 1e-5;
  const ba = boxBlur(a, w, h, 1, r);
  const fa = new Float32Array(n * 3), bb = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      fa[i * 3 + c] = fg[i * 3 + c] * a[i];
      bb[i * 3 + c] = bg[i * 3 + c] * (1 - a[i]);
    }
  }
  const bfg = boxBlur(fa, w, h, 3, r);
  const bbg = boxBlur(bb, w, h, 3, r);
  const outFg = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const ai = a[i];
    for (let c = 0; c < 3; c++) {
      const k = i * 3 + c;
      const F = bfg[k] / (ba[i] + eps);
      const B = bbg[k] / (1 - ba[i] + eps);
      bbg[k] = B;
      const v = F + ai * (img[k] - ai * F - (1 - ai) * B);
      outFg[k] = v < 0 ? 0 : v > 1 ? 1 : v;
    }
  }
  return [outFg, bbg];
}

function refine(rgba: Uint8ClampedArray, mask: Uint8Array, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length);
  for (let top = 0; top < h; top += STRIP) {
    const bottom = Math.min(h, top + STRIP);
    const lo = Math.max(0, top - REACH), hi = Math.min(h, bottom + REACH);
    const sh = hi - lo, n = sh * w;
    const img = new Float32Array(n * 3), a = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = (lo * w + i);
      img[i * 3] = rgba[p * 4] / 255;
      img[i * 3 + 1] = rgba[p * 4 + 1] / 255;
      img[i * 3 + 2] = rgba[p * 4 + 2] / 255;
      a[i] = mask[p] / 255;
    }
    const [fg1, bg1] = blurFusion(img, img, img, a, w, sh, COARSE);
    const [fg] = blurFusion(img, fg1, bg1, a, w, sh, FINE);
    for (let y = top; y < bottom; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x, q = (y - lo) * w + x;
        out[p * 4] = Math.round(fg[q * 3] * 255);
        out[p * 4 + 1] = Math.round(fg[q * 3 + 1] * 255);
        out[p * 4 + 2] = Math.round(fg[q * 3 + 2] * 255);
        out[p * 4 + 3] = mask[p];
      }
    }
  }
  return out;
}

// ---- export

interface ExportOpts {
  refine: boolean; maskOnly: boolean; crop: boolean;
  bg: [number, number, number] | null; type: "image/png" | "image/webp" | "image/jpeg";
}

function cropBox(mask: Uint8Array, w: number, h: number) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x] > 16) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  x1++; y1++; // exclusive, like PIL getbbox
  const pad = Math.round(0.02 * Math.max(x1 - x0, y1 - y0));
  return { x: Math.max(0, x0 - pad), y: Math.max(0, y0 - pad), r: Math.min(w, x1 + pad), b: Math.min(h, y1 + pad) };
}

async function exportItem(it: Item, o: ExportOpts): Promise<{ blob: Blob; w: number; h: number; cropped: boolean }> {
  const { w, h, mask } = it;
  const n = w * h;
  const px = new Uint8ClampedArray(n * 4);
  const flat = o.bg ?? (o.type === "image/jpeg" ? [255, 255, 255] : null);
  if (o.maskOnly) {
    for (let i = 0; i < n; i++) {
      px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = mask[i];
      px[i * 4 + 3] = 255;
    }
  } else {
    if (o.refine && !it.refined) it.refined = refine(it.rgba, mask, w, h);
    const src = o.refine ? it.refined! : it.rgba;
    for (let i = 0; i < n; i++) {
      const a = mask[i];
      if (flat) {
        const f = a / 255;
        px[i * 4] = Math.round(src[i * 4] * f + flat[0] * (1 - f));
        px[i * 4 + 1] = Math.round(src[i * 4 + 1] * f + flat[1] * (1 - f));
        px[i * 4 + 2] = Math.round(src[i * 4 + 2] * f + flat[2] * (1 - f));
        px[i * 4 + 3] = 255;
      } else {
        px[i * 4] = src[i * 4];
        px[i * 4 + 1] = src[i * 4 + 1];
        px[i * 4 + 2] = src[i * 4 + 2];
        px[i * 4 + 3] = a;
      }
    }
  }
  let box = { x: 0, y: 0, r: w, b: h };
  let cropped = false;
  if (o.crop) {
    const b = cropBox(mask, w, h);
    if (b) { box = b; cropped = true; }
  }
  const { c, ctx } = canvas(box.r - box.x, box.b - box.y);
  ctx.putImageData(new ImageData(px, w, h), -box.x, -box.y);
  const blob = await c.convertToBlob({ type: o.type, quality: o.type === "image/jpeg" ? 0.92 : 1 });
  return { blob, w: c.width, h: c.height, cropped };
}

// ---- messages

type Msg =
  | { id: number; type: "probe" }
  | { id: number; type: "load"; model: ModelId }
  | { id: number; type: "run"; key: string; file: Blob; model: ModelId }
  | { id: number; type: "export"; key: string; opts: ExportOpts }
  | { id: number; type: "forget"; key: string };

let queue: Promise<unknown> = Promise.resolve();
self.onmessage = (e: MessageEvent<Msg>) => {
  const msg = e.data;
  // Exports are cheap and independent of the model, but keep order simple.
  queue = queue.then(() => handle(msg)).catch(() => {});
};

async function handle(msg: Msg) {
  try {
    if (msg.type === "probe") {
      let webgpu = false;
      try {
        const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
        webgpu = !!(gpu && (await gpu.requestAdapter()));
      } catch { /* no WebGPU */ }
      const cached: ModelId[] = [];
      const cache = await caches.open(CACHE).catch(() => null);
      for (const id of Object.keys(MODELS) as ModelId[]) {
        if (await cache?.match(new URL(`/model-cache/${id}/${MODELS[id].sha256}`, self.location.origin).href)) cached.push(id);
      }
      post({ id: msg.id, ok: true, webgpu, cached });
    } else if (msg.type === "load") {
      await load(msg.model);
      post({ id: msg.id, ok: true });
    } else if (msg.type === "run") {
      await load(msg.model);
      const t0 = performance.now();
      const bitmap = await createImageBitmap(msg.file, { imageOrientation: "from-image" } as ImageBitmapOptions);
      const w = bitmap.width, h = bitmap.height;
      const { ctx } = canvas(w, h);
      ctx.drawImage(bitmap, 0, 0);
      const rgba = ctx.getImageData(0, 0, w, h).data;
      post({ type: "progress", phase: "segment", key: msg.key });
      const mask = await segment(bitmap, w, h);
      bitmap.close();
      // Whatever was already transparent stays transparent.
      for (let i = 0; i < mask.length; i++) {
        const a0 = rgba[i * 4 + 3];
        if (a0 < 255) mask[i] = Math.round((mask[i] * a0) / 255);
      }
      items.set(msg.key, { w, h, rgba, mask, refined: null });
      post({ id: msg.id, ok: true, w, h, ms: performance.now() - t0 });
    } else if (msg.type === "export") {
      const it = items.get(msg.key);
      if (!it) throw new Error("That image is no longer loaded.");
      const r = await exportItem(it, msg.opts);
      post({ id: msg.id, ok: true, ...r });
    } else if (msg.type === "forget") {
      items.delete(msg.key);
      post({ id: msg.id, ok: true });
    }
  } catch (err) {
    post({ id: msg.id, ok: false, error: (err as Error)?.message ?? String(err) });
  }
}
