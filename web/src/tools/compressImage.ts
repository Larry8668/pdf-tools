import { compressImage, type Format } from "../engine/img";
import { field, formatBytes, h, seg, slider } from "../ui";
import { imageBatch } from "./imageBatch";

export function mount(root: HTMLElement, initial: File[]) {
  let format: Format | "auto" = "auto";
  let quality = 75;
  let maxW: number | null = null;
  let maxH: number | null = null;

  const pick = (f: File): Format => {
    if (format !== "auto") return format;
    if (/png$/.test(f.type)) return "png";
    if (/webp$/.test(f.type)) return "webp";
    if (/avif$/.test(f.type)) return "avif";
    return "jpeg";
  };
  let lastFormat: Format = "jpeg";

  const q = slider(1, 95, quality, 1, (v) => `${v}`, (v) => { quality = v; batch.rerun(); });
  const qField = field("Quality", q.input, "75 is a good default. PNG is lossless, so quality doesn't apply.", q.val);
  const fmtSeg = seg([["auto", "Keep"], ["jpeg", "JPG"], ["webp", "WebP"], ["avif", "AVIF"], ["png", "PNG"]], "auto", (v) => {
    format = v as typeof format;
    batch.rerun();
  });
  const num = (ph: string, set: (v: number | null) => void) => {
    const i = h("input", { type: "number", min: "1", placeholder: ph });
    i.addEventListener("input", () => { set(i.value ? Math.max(1, Math.round(+i.value)) : null); batch.rerun(); });
    return i;
  };

  const batch = imageBatch(root, initial, {
    cli: "file-kit image-compress photo.png --quality 70 --max-width 1600 -o photo.jpg",
    suffix: "compressed",
    controls: [
      field("Format", fmtSeg.el, "AVIF and WebP are much smaller than JPG at the same quality."),
      qField,
      field("Maximum size", h("div", { class: "row" }, num("Width", (v) => { maxW = v; }), h("span", { class: "faint", style: "flex:none" }, "×"), num("Height", (v) => { maxH = v; })),
        "Optional, in pixels. Only shrinks, keeping the aspect ratio."),
    ],
    format: () => lastFormat,
    process: (f) => { lastFormat = pick(f); return compressImage(f, { format: lastFormat, quality, maxW, maxH }); },
    describe: (it) => {
      const r = it.out!.r;
      const pct = Math.round((it.out!.blob.size / it.file.size) * 100);
      const dims = r.w !== r.srcW ? ` · ${r.w}×${r.h}` : "";
      return `${formatBytes(it.file.size)} → ${formatBytes(it.out!.blob.size)} (${pct}%)${dims}`;
    },
  });
  batch.init();
  return batch.cleanup;
}
