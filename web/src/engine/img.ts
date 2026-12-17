// Main-thread client for the image worker.
import type { Format } from "./img.worker";
import * as py from "./py";

export type { Format };
export interface ImgResult { data: ArrayBuffer; w: number; h: number; srcW: number; srcH: number }

let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();

function send(msg: Record<string, unknown>): Promise<ImgResult> {
  if (!worker) {
    worker = new Worker(new URL("./img.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e) => {
      const m = e.data;
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.ok) p.resolve(m); else p.reject(Object.assign(new Error(m.error), { code: m.code }));
    };
  }
  const id = ++seq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker!.postMessage({ ...msg, id });
  });
}

/** Browsers can't decode some formats (TIFF in most). Pillow can. */
export async function toBrowserImage(file: File): Promise<Blob> {
  const key = await py.put(file, file.name);
  try {
    const r = await py.run("to_png", { doc: key });
    return new Blob([py.fileOf(r, "image.png") as BlobPart], { type: "image/png" });
  } finally {
    py.drop(key);
  }
}

async function withFallback(file: File, msg: Record<string, unknown>): Promise<ImgResult> {
  try {
    return await send({ ...msg, file });
  } catch (e) {
    if ((e as { code?: string }).code !== "decode") throw e;
    return send({ ...msg, file: await toBrowserImage(file) });
  }
}

export const compressImage = (file: File, o: { format: Format; quality: number; maxW: number | null; maxH: number | null }) =>
  withFallback(file, { type: "compress", ...o });

export const padImage = (file: File, o: { size: number | null; color: [number, number, number] | null; format: Format }) =>
  withFallback(file, { type: "pad", ...o });

export const MIME: Record<Format, string> = { jpeg: "image/jpeg", webp: "image/webp", png: "image/png", avif: "image/avif" };
export const EXT: Record<Format, string> = { jpeg: "jpg", webp: "webp", png: "png", avif: "avif" };

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
