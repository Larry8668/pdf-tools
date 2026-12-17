/// <reference lib="webworker" />
// Image compression and square padding, in the spirit of
// file_kit/compress_image.py and file_kit/image_pad.py.

import resize from "@jsquash/resize";

export type Format = "jpeg" | "webp" | "png" | "avif";

const post = (m: unknown, t: Transferable[] = []) => (self as DedicatedWorkerGlobalScope).postMessage(m, t);

async function decode(file: Blob): Promise<ImageData> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
  } catch {
    throw Object.assign(new Error("This browser can't read that image."), { code: "decode" });
  }
  const c = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return ctx.getImageData(0, 0, c.width, c.height);
}

/** Shrink (never enlarge) to fit within the given box, with Lanczos. */
async function fitWithin(img: ImageData, maxW: number | null, maxH: number | null): Promise<ImageData> {
  let scale = 1;
  if (maxW) scale = Math.min(scale, maxW / img.width);
  if (maxH) scale = Math.min(scale, maxH / img.height);
  if (scale >= 1) return img;
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  return resize(img, { width, height, method: "lanczos3", fitMethod: "stretch" });
}

function flatten(img: ImageData, [r, g, b]: [number, number, number]): ImageData {
  const d = new Uint8ClampedArray(img.data);
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] / 255;
    if (a === 1) continue;
    d[i] = d[i] * a + r * (1 - a);
    d[i + 1] = d[i + 1] * a + g * (1 - a);
    d[i + 2] = d[i + 2] * a + b * (1 - a);
    d[i + 3] = 255;
  }
  return new ImageData(d, img.width, img.height);
}

async function encode(img: ImageData, format: Format, quality: number): Promise<ArrayBuffer> {
  switch (format) {
    case "jpeg": {
      const { default: enc } = await import("@jsquash/jpeg/encode");
      return enc(flatten(img, [255, 255, 255]), { quality, progressive: true });
    }
    case "webp": {
      const { default: enc } = await import("@jsquash/webp/encode");
      return enc(img, { quality, method: 4 });
    }
    case "avif": {
      const { default: enc } = await import("@jsquash/avif/encode");
      return enc(img, { quality, speed: 6 });
    }
    case "png": {
      const { default: optimise } = await import("@jsquash/oxipng/optimise");
      return optimise(img, { level: 2, interlace: false, optimiseAlpha: true });
    }
  }
}

type Msg =
  | { id: number; type: "compress"; file: Blob; format: Format; quality: number; maxW: number | null; maxH: number | null }
  | { id: number; type: "pad"; file: Blob; size: number | null; color: [number, number, number] | null; format: Format };

let queue: Promise<unknown> = Promise.resolve();
self.onmessage = (e: MessageEvent<Msg>) => {
  const msg = e.data;
  queue = queue.then(() => handle(msg)).catch(() => {});
};

async function handle(msg: Msg) {
  try {
    const src = await decode(msg.file);
    if (msg.type === "compress") {
      const img = await fitWithin(src, msg.maxW, msg.maxH);
      const data = await encode(img, msg.format, msg.quality);
      post({ id: msg.id, ok: true, data, w: img.width, h: img.height, srcW: src.width, srcH: src.height }, [data]);
    } else {
      const square = msg.size ?? Math.max(src.width, src.height);
      const fitted = msg.size ? await fitWithin(src, msg.size, msg.size) : src;
      const c = new OffscreenCanvas(square, square);
      const ctx = c.getContext("2d")!;
      if (msg.color) {
        ctx.fillStyle = `rgb(${msg.color.join(",")})`;
        ctx.fillRect(0, 0, square, square);
      }
      const tmp = new OffscreenCanvas(fitted.width, fitted.height);
      tmp.getContext("2d")!.putImageData(fitted, 0, 0);
      ctx.drawImage(tmp, Math.floor((square - fitted.width) / 2), Math.floor((square - fitted.height) / 2));
      const type = `image/${msg.format}`;
      const blob = await c.convertToBlob({ type, quality: 0.92 });
      const data = await blob.arrayBuffer();
      post({ id: msg.id, ok: true, data, w: square, h: square, srcW: src.width, srcH: src.height }, [data]);
    }
  } catch (err) {
    const e = err as Error & { code?: string };
    post({ id: msg.id, ok: false, error: e?.message ?? String(err), code: e?.code });
  }
}
