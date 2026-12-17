import * as py from "../engine/py";
import { errorMessage, field, formatBytes, h, seg, slider, stem } from "../ui";
import { logNotices, pdfShell, resultRow } from "./pdfCommon";

export function mount(root: HTMLElement, initial: File[]) {
  return pdfShell(root, initial, "file-kit compress big.pdf --size-percent 30 -o small.pdf", ({ stage, panel, status, doc }) => {
    let mode: "size" | "quality" = "size";
    let percent = 40;
    let quality = 60;
    const results = h("div", { class: "files" });

    const size = slider(5, 95, percent, 5, (v) => `${v}% · about ${formatBytes(doc.file.size * v / 100)}`, (v) => { percent = v; });
    const qual = slider(5, 95, quality, 5, (v) => `${v}`, (v) => { quality = v; });
    const sizeField = field("Target size", size.input, "Picks the highest image quality that fits.", size.val);
    const qualField = field("Image quality", qual.input, "Lower is smaller. Text and vector graphics are never touched.", qual.val);
    qualField.hidden = true;
    const modeSeg = seg([["size", "Target size"], ["quality", "Image quality"]], "size", (v) => {
      mode = v as typeof mode;
      sizeField.hidden = mode !== "size";
      qualField.hidden = mode !== "quality";
    });
    const go = h("button", { class: "btn primary block" }, "Compress PDF");
    go.addEventListener("click", async () => {
      go.disabled = true;
      status.busy(mode === "size" ? "Compressing (trying a few quality levels)" : "Compressing");
      try {
        const r = await py.run<{ before: number; after: number }>("compress",
          mode === "size" ? { doc: doc.key, size_percent: percent } : { doc: doc.key, image_quality: quality });
        const { before, after } = r.result;
        const pct = ((after / before) * 100).toFixed(1);
        results.replaceChildren(
          resultRow(`${stem(doc.file.name)}-compressed.pdf`, py.fileOf(r, "result.pdf"),
            `${formatBytes(before)} → ${formatBytes(after)} (${pct}% of the original)`),
          ...logNotices(r.log));
        if (after >= before) status.info("The images were already well compressed; the PDF didn't get smaller.");
        else status.ok(`Saved ${formatBytes(before - after)}`);
      } catch (e) {
        status.error(errorMessage(e));
      } finally {
        go.disabled = false;
      }
    });
    panel.append(field("Compress by", modeSeg.el), sizeField, qualField, go, status.el);
    stage.append(results);
  });
}
