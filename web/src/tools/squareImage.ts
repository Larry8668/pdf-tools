import { hexToRgb, padImage, type Format } from "../engine/img";
import { field, formatBytes, h, seg } from "../ui";
import { imageBatch } from "./imageBatch";

export function mount(root: HTMLElement, initial: File[]) {
  let size: number | null = null;
  let color = "#000000";
  let transparent = false;
  let format: Format = "png";

  const sizeIn = h("input", { type: "number", min: "1", placeholder: "Keep (longest side)" });
  sizeIn.addEventListener("input", () => { size = sizeIn.value ? Math.max(1, Math.round(+sizeIn.value)) : null; batch.rerun(); });
  const presets = h("div", { class: "row", style: "gap:6px" }, ...[512, 1024, 2048].map((n) => {
    const b = h("button", { class: "btn sm", type: "button" }, String(n));
    b.addEventListener("click", () => { sizeIn.value = String(n); size = n; batch.rerun(); });
    return b;
  }));
  const colorIn = h("input", { type: "color", value: color });
  colorIn.addEventListener("input", () => { color = colorIn.value; batch.rerun(); });
  const fillSeg = seg([["color", "Colour"], ["transparent", "Transparent"]], "color", (v) => {
    transparent = v === "transparent";
    colorIn.disabled = transparent;
    if (transparent && format === "jpeg") { format = "png"; fmtSeg.el.querySelectorAll("button").forEach((b, i) => b.classList.toggle("on", i === 0)); }
    batch.rerun();
  });
  const fmtSeg = seg([["png", "PNG"], ["jpeg", "JPG"], ["webp", "WebP"]], "png", (v) => { format = v as Format; batch.rerun(); });

  const batch = imageBatch(root, initial, {
    cli: "file-kit image-pad-square photo.png --size 1024 -o square.png",
    suffix: "square",
    controls: [
      field("Size", h("div", { style: "display:flex;flex-direction:column;gap:8px" }, sizeIn, presets), "Square side in pixels. Larger images are scaled down to fit; smaller ones are not enlarged."),
      field("Padding", h("div", { class: "row" }, fillSeg.el, colorIn)),
      field("Format", fmtSeg.el),
    ],
    format: () => format,
    process: (f) => padImage(f, { size, color: transparent && format !== "jpeg" ? null : hexToRgb(color), format }),
    describe: (it) => `${it.out!.r.srcW}×${it.out!.r.srcH} → ${it.out!.r.w}×${it.out!.r.h} · ${formatBytes(it.out!.blob.size)}`,
  });
  batch.init();
  return batch.cleanup;
}
