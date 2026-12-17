// /downloads: what File Kit has stored on this device, and a way to delete it.
import { MODEL_CACHE, PDF_CACHE, RUNTIME_CACHE, cacheBytes, clearCache } from "./engine/cache";
import { MODELS, type ModelId } from "./engine/models";
import { formatBytes, h } from "./ui";

interface Entry { title: string; text: string; cache: string; prefix?: string }

const ENTRIES: Entry[] = [
  ...(Object.keys(MODELS) as ModelId[]).map((id) => ({
    title: `Background removal: ${MODELS[id].label} model`,
    text: `${MODELS[id].summary.split(".")[0]}. Used by Remove background.`,
    cache: MODEL_CACHE, prefix: `/model-cache/${id}/`,
  })),
  { title: "AI runtime", text: "Runs the background-removal models. Used by Remove background.", cache: RUNTIME_CACHE },
  { title: "PDF engine", text: "Python and PyMuPDF. Used by every PDF tool.", cache: PDF_CACHE },
];

export function downloadsPage(root: HTMLElement) {
  document.title = "Downloads · File Kit";
  const list = h("div", { class: "dl-list" });
  const total = h("p", { class: "dl-total" });
  const clearAll = h("button", { class: "btn", type: "button", disabled: true }, "Delete all");

  async function refresh() {
    const sizes = await Promise.all(ENTRIES.map((e) => cacheBytes(e.cache, e.prefix).catch(() => 0)));
    const stored = ENTRIES.map((e, i) => ({ e, bytes: sizes[i] })).filter((x) => x.bytes > 0);
    const sum = sizes.reduce((a, b) => a + b, 0);
    total.textContent = stored.length
      ? `File Kit is using ${formatBytes(sum)} on this device.`
      : "Nothing is stored. Tools that need an engine or a model ask before downloading it.";
    clearAll.disabled = !stored.length;
    list.replaceChildren(...stored.map(({ e, bytes }) => {
      const del = h("button", { class: "btn", type: "button" }, "Delete");
      del.addEventListener("click", async () => {
        del.disabled = true;
        await clearCache(e.cache, e.prefix);
        refresh();
      });
      return h("div", { class: "dl-item" },
        h("div", { class: "dl-info" }, h("h3", null, e.title), h("p", null, e.text)),
        h("span", { class: "dl-size" }, formatBytes(bytes)),
        del);
    }));
  }

  clearAll.addEventListener("click", async () => {
    clearAll.disabled = true;
    await Promise.all([...new Set(ENTRIES.map((e) => e.cache))].map((c) => clearCache(c)));
    refresh();
  });

  root.replaceChildren(h("div", { class: "dl-page" },
    h("h1", null, "Downloads on this device"),
    h("p", { class: "lead" },
      "Every tool runs in your browser. Some need an engine or an AI model, which is downloaded once and kept here so it never downloads again. Your own files are never uploaded or stored."),
    h("div", { class: "dl-head" }, total, clearAll),
    list,
    h("p", { class: "faint", style: "font-size:13px" },
      "Deleting frees the space now. A tool that's already open keeps working until you reload; next time it will ask before downloading again."),
  ));
  refresh();
}
