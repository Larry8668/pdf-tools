// What the site keeps on the device, so each engine and model downloads once.
// Workers and the page both use this; the Cache API is shared between them.

/** Background-removal models, keyed by /model-cache/<id>/<sha256>. */
export const MODEL_CACHE = "file-kit-models-v1";
/** Python, PyMuPDF and friends for the PDF tools. */
export const PDF_CACHE = "file-kit-pdf-engine-v1";
/** The ONNX runtime's WebAssembly, for background removal. */
export const RUNTIME_CACHE = "file-kit-ai-runtime-v1";

/**
 * Route this worker's fetches for `hosts` through a Cache API cache, so large
 * engine files survive the browser's ordinary HTTP-cache eviction and can be
 * listed and deleted. URLs are versioned, so a hit never goes stale.
 */
export function cacheFetches(cacheName: string, hosts: string[]) {
  const realFetch = self.fetch.bind(self);
  let cache: Promise<Cache | null> | null = null;
  const open = () => (cache ??= caches.open(cacheName).catch(() => null));
  self.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    if (req.method !== "GET" || !hosts.includes(new URL(req.url).host)) return realFetch(req);
    const c = await open();
    const hit = await c?.match(req.url);
    if (hit) return hit;
    const res = await realFetch(req);
    if (res.ok && c) await c.put(req.url, res.clone()).catch(() => {});
    return res;
  };
}

/** Bytes stored in a cache, or 0 if it doesn't exist. */
export async function cacheBytes(cacheName: string, prefix = ""): Promise<number> {
  if (!(await caches.has(cacheName))) return 0;
  const c = await caches.open(cacheName);
  let total = 0;
  for (const req of await c.keys()) {
    if (prefix && !new URL(req.url).pathname.startsWith(prefix)) continue;
    const res = await c.match(req);
    if (res) total += (await res.blob()).size;
  }
  return total;
}

/** Delete a whole cache, or only the entries whose path starts with `prefix`. */
export async function clearCache(cacheName: string, prefix = "") {
  if (!prefix) { await caches.delete(cacheName); return; }
  if (!(await caches.has(cacheName))) return;
  const c = await caches.open(cacheName);
  for (const req of await c.keys()) if (new URL(req.url).pathname.startsWith(prefix)) await c.delete(req);
}

/** Ask the browser not to evict our downloads under storage pressure. */
export function persistStorage() {
  navigator.storage?.persist?.().catch(() => {});
}
