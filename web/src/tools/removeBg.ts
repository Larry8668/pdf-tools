import * as bg from "../engine/bg";
import { MODELS, type ModelId } from "../engine/models";
import { hexToRgb } from "../engine/img";
import { RUNTIME_CACHE, persistStorage } from "../engine/cache";
import {
  Status, cliHint, download, downloadZip, dropzone, errorMessage, field, formatBytes, h, icons,
  notice, onPaste, progressBar, seg, stem, svg, toggle,
} from "../ui";

type Fmt = "png" | "webp" | "jpeg";
const MIME: Record<Fmt, ExportType> = { png: "image/png", webp: "image/webp", jpeg: "image/jpeg" };
type ExportType = bg.ExportOpts["type"];
const EXT: Record<Fmt, string> = { png: "png", webp: "webp", jpeg: "jpg" };

interface Item {
  key: string;
  file: File;
  srcUrl: string;
  state: "queued" | "working" | "done" | "error";
  error?: string;
  outUrl?: string;
  outBlob?: Blob;
  cropped?: boolean;
  ms?: number;
  thumb: HTMLButtonElement;
}

export function mount(root: HTMLElement, initial: File[]) {
  const items: Item[] = [];
  let selected: Item | null = null;
  let model: ModelId = "isnet";
  let webgpu = false;
  let probed = false;
  // Models on this device, and models the person agreed to download this visit.
  const cached = new Set<ModelId>();
  const allowed = new Set<ModelId>();
  let runtimeCached = false;
  let consentNote = "";
  const RUNTIME_BYTES = 29_520_971;
  const opts = { bgMode: "transparent" as "transparent" | "color", color: "#ffffff", crop: false, refine: true, maskOnly: false, fmt: "png" as Fmt };

  const status = new Status();
  const bar = progressBar();
  bar.el.hidden = true;

  // ---- stage
  const view = h("div", { class: "stage" });
  const thumbs = h("div", { class: "thumbs" });
  const addMore = dropzone({ accept: "image/*,.tif,.tiff", multiple: true, compact: true, title: "Add more images", onFiles: add });

  // ---- panel
  const modelHelp = h("p", { class: "help" });
  const modelSeg = seg<ModelId>([["ben2", "Best quality"], ["isnet", "Fast"]], model, (v) => setModel(v, true));
  const colorInput = h("input", { type: "color", value: opts.color });
  const swatches = h("div", { class: "row", style: "gap:6px;flex:none" },
    ...["#ffffff", "#000000", "#f2f2f2", "#1e90ff"].map((c) => {
      const b = h("button", { type: "button", class: "icon-btn", title: c, style: `width:26px;height:26px;border-radius:7px;border:1px solid var(--border-strong);background:${c}` });
      b.addEventListener("click", () => { colorInput.value = c; opts.color = c; reexport(); });
      return b;
    }));
  const colorRow = h("div", { class: "row", hidden: true }, colorInput, swatches);
  colorInput.addEventListener("input", () => { opts.color = colorInput.value; reexportSoon(); });
  const bgSeg = seg([["transparent", "Transparent"], ["color", "Colour"]], "transparent", (v) => {
    opts.bgMode = v as typeof opts.bgMode;
    colorRow.hidden = v !== "color";
    reexport();
  });
  const fmtSeg = seg<Fmt>([["png", "PNG"], ["webp", "WebP"], ["jpeg", "JPG"]], "png", (v) => {
    opts.fmt = v;
    fmtHelp.textContent = v === "jpeg" && opts.bgMode === "transparent"
      ? "JPG has no transparency, so the background becomes white unless you pick a colour." : "";
    reexport();
  });
  const fmtHelp = h("p", { class: "help" });
  const dlBtn = h("button", { class: "btn primary block", disabled: true }, svg(icons.down), "Download");
  const dlAll = h("button", { class: "btn block", hidden: true }, "Download all (.zip)");
  const resultInfo = h("div", { class: "faint", style: "font-size:12.5px;text-align:center" });
  const upgradeBtn = h("button", { class: "btn block", type: "button" }, "Try Best quality");
  const upgrade = h("div", { class: "upgrade", hidden: true },
    h("p", null, h("strong", null, "Hair or fur look rough?"), " Best quality gives cleaner edges. It's a one-time ",
      h("span", { class: "up-size" }), " download, kept on this device."),
    upgradeBtn);
  upgradeBtn.addEventListener("click", () => { allowed.add("ben2"); setModel("ben2", true); });

  dlBtn.addEventListener("click", () => {
    if (selected?.outBlob) download(selected.outBlob, outName(selected));
  });
  dlAll.addEventListener("click", () => {
    const done = items.filter((i) => i.outBlob);
    downloadZip(done.map((i) => ({ name: outName(i), data: i.outBlob! })), "no-bg.zip");
  });

  const panel = h("aside", { class: "panel" },
    field("Model", modelSeg.el, undefined),
    modelHelp,
    field("Background", h("div", { style: "display:flex;flex-direction:column;gap:8px" }, bgSeg.el, colorRow)),
    toggle("Crop to subject", false, (v) => { opts.crop = v; reexport(); }, "Trim to the subject with a small margin"),
    toggle("Refine edges", true, (v) => { opts.refine = v; reexport(); }, "Cleans up halos around hair and fur"),
    toggle("Mask only", false, (v) => { opts.maskOnly = v; reexport(); }, "Black-and-white mask instead of the cutout"),
    field("Format", fmtSeg.el),
    fmtHelp,
    h("div", { style: "display:flex;flex-direction:column;gap:8px" }, dlBtn, dlAll, resultInfo),
    upgrade,
    bar.el,
    status.el,
  );

  const start = dropzone({
    accept: "image/*,.tif,.tiff", multiple: true,
    title: "Drop a photo here", button: "Upload images",
    hint: "JPG, PNG, WebP and more · or paste with ⌘V · several at once is fine",
    onFiles: add,
  });
  const layout = h("div", { class: "layout", hidden: true }, h("div", { class: "stage" }, view, thumbs, addMore), panel);
  root.append(start, layout, cliHint("file-kit image-remove-bg photo.jpg -o photo.png"));

  const offProgress = bg.onBgProgress((p) => {
    if (p.phase === "download") {
      bar.el.hidden = false;
      bar.set(p.loaded / p.total);
      status.busy(`Downloading the ${MODELS[model].label} model (one time): ${formatBytes(p.loaded)} of ${formatBytes(p.total)}`);
    } else if (p.phase === "verify") {
      status.busy("Checking the model");
    } else if (p.phase === "init") {
      bar.el.hidden = true;
      status.busy(model === "ben2" ? "Starting the model on your GPU" : "Starting the model");
    }
  });
  const offPaste = onPaste("image/*", add);

  // Start with Fast unless Best quality is already on this device. Nothing
  // downloads until the person agrees to the size shown.
  bg.probe().then(async (r) => {
    webgpu = r.webgpu;
    r.cached.forEach((id) => cached.add(id));
    runtimeCached = await caches.has(RUNTIME_CACHE).catch(() => false);
    setModel(webgpu && cached.has("ben2") ? "ben2" : "isnet", false);
    if (!webgpu) {
      modelSeg.el.querySelector("button")!.disabled = true;
      modelSeg.el.querySelector("button")!.title = "Needs WebGPU, which this browser doesn't offer";
    }
  }).catch(() => setModel("isnet", false)).finally(() => { probed = true; pump(); });

  const ready = (id: ModelId) => cached.has(id) || allowed.has(id);
  const firstBytes = (id: ModelId) => MODELS[id].bytes + (runtimeCached ? 0 : RUNTIME_BYTES);

  function consentCard() {
    const m = MODELS[model];
    const go = h("button", { class: "btn primary", type: "button" }, svg(icons.down), `Download ${formatBytes(firstBytes(model))} and continue`);
    go.addEventListener("click", () => { allowed.add(model); consentNote = ""; persistStorage(); pump(); });
    const other: ModelId = model === "ben2" ? "isnet" : "ben2";
    const alt = other === "ben2" && !webgpu ? null : h("button", { class: "btn ghost", type: "button" },
      `Use ${MODELS[other].label} instead (${formatBytes(firstBytes(other))})`);
    alt?.addEventListener("click", () => setModel(other, true));
    return h("div", { class: "consent" },
      consentNote ? notice("warn", consentNote) : null,
      h("div", { class: "consent-ico" }, svg(icons.down)),
      h("h3", null, "One-time download"),
      h("p", null, `Background removal runs on your device, so your photos are never uploaded. It needs the ${m.label} AI model`,
        runtimeCached ? "" : " and its runtime", `: ${formatBytes(firstBytes(model))}, downloaded once and kept on this device. After that it works instantly, even offline.`),
      h("div", { class: "consent-actions" }, go, alt),
      h("p", { class: "faint", style: "font-size:12.5px" }, "You can delete it any time from ",
        h("a", { href: "/downloads", "data-link": true }, "Downloads on this device"), "."));
  }

  function setModel(id: ModelId, rerun: boolean) {
    if (id === "ben2" && !webgpu) {
      modelHelp.textContent = "Best quality needs WebGPU, which this browser doesn't offer. Try a recent Chrome, Edge or Safari.";
      return;
    }
    model = id;
    const buttons = modelSeg.el.querySelectorAll("button");
    buttons.forEach((b, n) => b.classList.toggle("on", (n === 0) === (id === "ben2")));
    updateUpgrade();
    if (rerun) {
      items.forEach((i) => { if (i.state !== "working") i.state = "queued"; });
      pump();
    }
  }

  function add(files: File[]) {
    for (const file of files) {
      const thumb = h("button", { type: "button", title: file.name });
      const it: Item = { key: crypto.randomUUID(), file, srcUrl: URL.createObjectURL(file), state: "queued", thumb };
      thumb.append(h("img", { src: it.srcUrl, alt: "" }));
      thumb.addEventListener("click", () => select(it));
      thumbs.append(thumb);
      items.push(it);
    }
    start.hidden = true;
    layout.hidden = false;
    if (!selected && items.length) select(items[items.length - files.length]);
    thumbs.hidden = items.length < 2;
    pump();
  }

  function select(it: Item) {
    selected = it;
    items.forEach((i) => i.thumb.classList.toggle("on", i === it));
    render();
  }

  function outName(it: Item) {
    return `${stem(it.file.name)}-${opts.maskOnly ? "mask" : "no-bg"}.${EXT[opts.fmt]}`;
  }

  function updateUpgrade() {
    const m = MODELS[model];
    modelHelp.textContent = `${m.summary} ${formatBytes(m.bytes)}, ${cached.has(model) ? "already on this device." : "downloaded once when you first use it."}`;
    upgrade.hidden = !(webgpu && model === "isnet" && !ready("ben2") && items.some((i) => i.state === "done"));
    upgrade.querySelector(".up-size")!.textContent = formatBytes(MODELS.ben2.bytes);
  }

  function render() {
    updateUpgrade();
    const it = selected;
    for (const i of items) {
      i.thumb.querySelector(".spinner")?.remove();
      if (i.state === "working" || i.state === "queued") i.thumb.append(h("span", { class: "spinner" }));
      const img = i.thumb.querySelector("img")!;
      if (i.outUrl && img.src !== i.outUrl) img.src = i.outUrl;
    }
    dlAll.hidden = items.filter((i) => i.outBlob).length < 2;
    if (!it) return;
    dlBtn.disabled = !it.outBlob;
    resultInfo.textContent = it.outBlob ? `${outName(it)} · ${formatBytes(it.outBlob.size)}${it.ms ? ` · ${(it.ms / 1000).toFixed(1)} s` : ""}` : "";
    if (it.state === "error") {
      view.replaceChildren(notice("error", it.error ?? "Failed."), h("img", { src: it.srcUrl, style: "max-height:50vh;margin:auto;border-radius:12px" }));
      return;
    }
    if (!it.outUrl && !ready(model) && it.state === "queued") {
      view.replaceChildren(consentCard());
      return;
    }
    if (!it.outUrl) {
      view.replaceChildren(h("div", { class: "compare" },
        h("img", { src: it.srcUrl, alt: "", style: "opacity:.55;filter:saturate(.6)" }),
        h("div", { class: "result" }, h("div", { class: "overlay" }, h("div", null, h("span", { class: "spinner", style: "width:26px;height:26px;border-width:3px" }), it.state === "working" ? "Removing background" : "Waiting")))));
      return;
    }
    view.replaceChildren(it.cropped ? h("div", { class: "compare" }, h("img", { src: it.outUrl, alt: "Result" })) : compare(it.srcUrl, it.outUrl));
  }

  let running = false;
  async function pump() {
    if (running || !probed) return;
    running = true;
    try {
      for (let it = items.find((i) => i.state === "queued"); it; it = items.find((i) => i.state === "queued")) {
        if (!ready(model)) {
          status.info("Waiting for you to allow the one-time download");
          render();
          return;
        }
        it.state = "working";
        render();
        try {
          status.busy(`Removing background${items.length > 1 ? ` (${items.indexOf(it) + 1} of ${items.length})` : ""}`);
          const used = model;
          const r = await bg.segment(it.key, it.file, used).catch((e) => {
            if (used !== "ben2") throw e;
            console.warn("Best-quality model failed; falling back to Fast:", e);
            // WebGPU can fail on older GPUs or when memory is short; the light model still works.
            bg.resetWorker();
            return null;
          });
          if (r) { cached.add(used); runtimeCached = true; }
          if (!r) {
            setModel("isnet", false);
            consentNote = "Best quality didn't run on this device, so this uses Fast instead.";
            status.info("Best quality didn't run on this device; switched to Fast.");
            it.state = "queued";
            continue;
          }
          it.ms = r.ms;
          await exportOne(it);
          it.state = "done";
        } catch (e) {
          it.state = "error";
          it.error = errorMessage(e);
        }
        render();
      }
      const failed = items.filter((i) => i.state === "error").length;
      if (failed) status.error(`${failed} image${failed > 1 ? "s" : ""} failed.`);
      else status.ok(items.length > 1 ? `Done: ${items.length} images` : "Done");
      bar.el.hidden = true;
    } finally {
      running = false;
    }
  }

  async function exportOne(it: Item) {
    const r = await bg.exportImage(it.key, {
      refine: opts.refine, maskOnly: opts.maskOnly, crop: opts.crop,
      bg: opts.bgMode === "color" ? hexToRgb(opts.color) : null,
      type: MIME[opts.fmt],
    });
    if (it.outUrl) URL.revokeObjectURL(it.outUrl);
    it.outBlob = r.blob;
    it.outUrl = URL.createObjectURL(r.blob);
    it.cropped = r.cropped;
  }

  let reexporting: Promise<void> | null = null;
  let again = false;
  async function reexport() {
    if (reexporting) { again = true; return; }
    reexporting = (async () => {
      do {
        again = false;
        // The selected image first, so the preview updates right away.
        const done = items.filter((i) => i.state === "done").sort((a) => (a === selected ? -1 : 1));
        if (done.length) status.busy("Updating");
        for (const it of done) {
          try { await exportOne(it); } catch (e) { it.state = "error"; it.error = errorMessage(e); }
          if (it === selected) render();
        }
      } while (again);
      render();
      if (!running) status.ok("Done");
    })();
    await reexporting;
    reexporting = null;
  }
  let timer = 0;
  function reexportSoon() { clearTimeout(timer); timer = window.setTimeout(reexport, 120); }

  if (initial.length) add(initial);

  return () => {
    offProgress();
    offPaste();
    items.forEach((i) => { bg.forget(i.key); URL.revokeObjectURL(i.srcUrl); if (i.outUrl) URL.revokeObjectURL(i.outUrl); });
  };
}

/** Before/after slider. */
function compare(before: string, after: string): HTMLElement {
  const beforeBox = h("div", { class: "before" }, h("img", { src: before, alt: "Original" }));
  const handle = h("div", { class: "handle" });
  const el = h("div", { class: "compare" },
    h("img", { src: after, alt: "Background removed" }),
    beforeBox, handle,
    h("span", { class: "lbl", style: "left:10px" }, "Before"),
    h("span", { class: "lbl", style: "right:10px" }, "After"),
  );
  const set = (x: number) => {
    const r = el.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (x - r.left) / r.width)) * 100;
    beforeBox.style.clipPath = `inset(0 ${100 - p}% 0 0)`;
    handle.style.left = `${p}%`;
  };
  // Start mostly on the result; drag left or right to compare.
  beforeBox.style.clipPath = "inset(0 85% 0 0)";
  handle.style.left = "15%";
  let drag = false;
  el.addEventListener("pointerdown", (e) => { drag = true; el.setPointerCapture(e.pointerId); set(e.clientX); });
  el.addEventListener("pointermove", (e) => { if (drag) set(e.clientX); });
  el.addEventListener("pointerup", () => { drag = false; });
  return el;
}
