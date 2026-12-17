import * as py from "../engine/py";
import { download, downloadZip, errorMessage, field, formatBytes, h, parseRanges, seg, stem } from "../ui";
import { pdfShell } from "./pdfCommon";

export function mount(root: HTMLElement, initial: File[]) {
  return pdfShell(root, initial, "file-kit render-page doc.pdf --page 1 --grid-size 100 -o page1.png", ({ stage, panel, status, doc }) => {
    const count = doc.info.pages.length;
    let scale = 2;
    const pages = h("input", { type: "text", placeholder: count > 1 ? `All ${count} pages` : "1", value: count > 1 ? "" : "1" });
    const grid = h("input", { type: "number", min: "10", step: "10", placeholder: "No grid" });
    const scaleSeg = seg([["1", "1× · 72 dpi"], ["2", "2× · 144 dpi"], ["4", "4× · 288 dpi"]], "2", (v) => { scale = +v; });
    const out = h("div", { class: "results" });
    const urls: string[] = [];
    const go = h("button", { class: "btn primary block" }, "Make images");
    go.addEventListener("click", async () => {
      let list: number[];
      try {
        list = pages.value.trim() ? parseRanges(pages.value, count) : Array.from({ length: count }, (_, i) => i + 1);
      } catch (e) { return status.error(errorMessage(e)); }
      const gridSize = grid.value ? Math.max(10, +grid.value) : null;
      go.disabled = true;
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.length = 0;
      out.replaceChildren();
      const files: { name: string; data: Uint8Array }[] = [];
      try {
        for (let i = 0; i < list.length; i += 4) {
          const batch = list.slice(i, i + 4);
          status.busy(`Rendering page ${batch[0]}${list.length > 1 ? ` (${Math.min(i + 4, list.length)} of ${list.length})` : ""}`);
          const r = await py.run("render", { doc: doc.key, pages: batch, scale, grid_size: gridSize });
          for (const n of batch) {
            const f = py.fileOf(r, `page-${n}.png`);
            const name = `${stem(doc.file.name)}-page-${n}.png`;
            files.push({ name, data: f });
            const url = URL.createObjectURL(new Blob([f as BlobPart], { type: "image/png" }));
            urls.push(url);
            const btn = h("button", { class: "btn sm" }, "Download");
            btn.addEventListener("click", () => download(f, name, "image/png"));
            out.append(h("div", { class: "result" },
              h("div", { class: "view", style: "background:var(--bg-sunk)" }, h("img", { src: url, alt: `Page ${n}` })),
              h("div", { class: "foot" }, h("div", null, h("div", { class: "name" }, `Page ${n}`), h("div", { class: "sub" }, formatBytes(f.length))), btn)));
          }
        }
        if (files.length > 1) {
          const all = h("button", { class: "btn primary sm" }, `Download all ${files.length} (.zip)`);
          all.addEventListener("click", () => downloadZip(files, `${stem(doc.file.name)}-pages.zip`));
          out.prepend(h("div", { style: "grid-column:1/-1" }, all));
        }
        status.ok(`${files.length} image${files.length > 1 ? "s" : ""} ready`);
      } catch (e) {
        status.error(errorMessage(e));
      } finally {
        go.disabled = false;
      }
    });
    panel.append(
      field("Pages", pages, 'All pages, or ranges like "1,3-4".'),
      field("Resolution", scaleSeg.el),
      field("Pixel grid", grid, "Optional. Draws a labelled grid every N pixels, handy for measuring."),
      go, status.el);
    stage.append(out);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  });
}
