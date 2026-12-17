// Shared frame for the batch image tools: drop images, tweak options, and
// every image is re-processed (debounced) as options change.
import { EXT, MIME, type Format, type ImgResult } from "../engine/img";
import { Status, cliHint, download, downloadZip, dropzone, errorMessage, formatBytes, h, onPaste, stem } from "../ui";

export interface BatchItem { file: File; url: string; out?: { blob: Blob; url: string; r: ImgResult; name: string }; error?: string; card: HTMLElement }

export function imageBatch(root: HTMLElement, initial: File[], o: {
  cli: string;
  suffix: string;
  controls: HTMLElement[];
  format: () => Format;
  process: (f: File) => Promise<ImgResult>;
  describe: (it: BatchItem) => string;
}) {
  const items: BatchItem[] = [];
  const status = new Status();
  const grid = h("div", { class: "results" });
  const dlAll = h("button", { class: "btn primary block", hidden: true }, "Download all (.zip)");
  const summary = h("div", { class: "faint", style: "font-size:13px" });
  const start = dropzone({ accept: "image/*,.tif,.tiff", multiple: true, title: "Drop images here", button: "Choose images", hint: "One or many at once · JPG, PNG, WebP, AVIF, TIFF · or paste with ⌘V", onFiles: add });
  const more = dropzone({ accept: "image/*,.tif,.tiff", multiple: true, compact: true, title: "Add more images", onFiles: add });
  const panel = h("aside", { class: "panel" }, ...o.controls, summary, dlAll, status.el);
  const layout = h("div", { class: "layout", hidden: true }, h("div", { class: "stage" }, grid, more), panel);
  root.append(start, layout, cliHint(o.cli));
  const offPaste = onPaste("image/*", add);

  dlAll.addEventListener("click", () => {
    downloadZip(items.filter((i) => i.out).map((i) => ({ name: i.out!.name, data: i.out!.blob })), `images-${o.suffix}.zip`);
  });

  function add(files: File[]) {
    start.hidden = true;
    layout.hidden = false;
    for (const file of files) {
      const it: BatchItem = { file, url: URL.createObjectURL(file), card: h("div", { class: "result" }) };
      items.push(it);
      grid.append(it.card);
      draw(it, true);
    }
    rerun();
  }

  function draw(it: BatchItem, busy: boolean) {
    const view = h("div", { class: "view" }, h("img", { src: it.out?.url ?? it.url, alt: "" }));
    if (busy) view.append(h("div", { class: "overlay" }, h("span", { class: "spinner" })));
    const foot = h("div", { class: "foot" });
    if (it.error) {
      foot.append(h("div", { class: "sub", style: "color:var(--danger)" }, it.error));
    } else {
      const btn = h("button", { class: "btn sm", disabled: !it.out || busy }, "Download");
      btn.addEventListener("click", () => it.out && download(it.out.blob, it.out.name));
      foot.append(h("div", { style: "min-width:0" },
        h("div", { class: "name" }, it.file.name),
        h("div", { class: "sub" }, it.out ? o.describe(it) : formatBytes(it.file.size))), btn);
    }
    it.card.replaceChildren(view, foot);
  }

  let running = false, again = false;
  async function rerun() {
    if (running) { again = true; return; }
    running = true;
    try {
      do {
        again = false;
        for (const it of items) {
          if (again) break;
          draw(it, true);
          status.busy(items.length > 1 ? `Working (${items.indexOf(it) + 1} of ${items.length})` : "Working");
          try {
            const r = await o.process(it.file);
            const fmt = o.format();
            const blob = new Blob([r.data], { type: MIME[fmt] });
            if (it.out) URL.revokeObjectURL(it.out.url);
            it.out = { blob, url: URL.createObjectURL(blob), r, name: `${stem(it.file.name)}-${o.suffix}.${EXT[fmt]}` };
            it.error = undefined;
          } catch (e) {
            it.error = errorMessage(e);
          }
          draw(it, false);
        }
      } while (again);
      const done = items.filter((i) => i.out);
      const before = done.reduce((s, i) => s + i.file.size, 0);
      const after = done.reduce((s, i) => s + i.out!.blob.size, 0);
      summary.textContent = done.length ? `${done.length} image${done.length > 1 ? "s" : ""}: ${formatBytes(before)} → ${formatBytes(after)}` : "";
      dlAll.hidden = done.length < 2;
      const failed = items.length - done.length;
      if (failed) status.error(`${failed} image${failed > 1 ? "s" : ""} failed`); else status.ok("Done");
    } finally {
      running = false;
    }
  }

  let timer = 0;
  return {
    rerun: () => { clearTimeout(timer); timer = window.setTimeout(rerun, 250); },
    add,
    cleanup: () => { offPaste(); items.forEach((i) => { URL.revokeObjectURL(i.url); if (i.out) URL.revokeObjectURL(i.out.url); }); },
    init: () => { if (initial.length) add(initial); },
  };
}
