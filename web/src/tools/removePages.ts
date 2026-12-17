import * as py from "../engine/py";
import { errorMessage, field, formatRanges, h, parseRanges, stem } from "../ui";
import { lazyThumb, pdfShell, resultRow } from "./pdfCommon";

export function mount(root: HTMLElement, initial: File[]) {
  return pdfShell(root, initial, 'file-kit remove-pages doc.pdf --pages "1,3,5-7" -o trimmed.pdf', ({ stage, panel, status, doc }) => {
    const count = doc.info.pages.length;
    const off = new Set<number>();
    const tiles: HTMLElement[] = [];
    const ranges = h("input", { type: "text", placeholder: "e.g. 1,3,5-7" });
    const summary = h("p", { class: "help" });
    const result = h("div", { class: "files" });

    const sync = () => {
      tiles.forEach((t, i) => t.classList.toggle("off", off.has(i + 1)));
      ranges.value = formatRanges([...off].sort((a, b) => a - b));
      summary.textContent = off.size ? `${off.size} page${off.size > 1 ? "s" : ""} removed, ${count - off.size} kept` : "Click pages to remove them.";
    };
    const grid = h("div", { class: "pages" });
    for (let p = 1; p <= count; p++) {
      const tile = h("div", { class: "page", title: `Page ${p}` }, lazyThumb(doc.thumbs, p), h("div", { class: "num" }, p));
      tile.addEventListener("click", () => { if (off.has(p)) off.delete(p); else off.add(p); sync(); });
      tiles.push(tile);
      grid.append(tile);
    }
    ranges.addEventListener("change", () => {
      try {
        const pages = ranges.value.trim() ? parseRanges(ranges.value, count) : [];
        off.clear();
        pages.forEach((p) => off.add(p));
        status.clear();
      } catch (e) {
        status.error(errorMessage(e));
      }
      sync();
    });
    const go = h("button", { class: "btn primary block" }, "Remove pages");
    go.addEventListener("click", async () => {
      if (!off.size) return status.error("Pick at least one page to remove.");
      go.disabled = true;
      status.busy("Removing pages");
      try {
        const r = await py.run<{ pages: number }>("remove_pages", { doc: doc.key, pages: ranges.value });
        result.replaceChildren(resultRow(`${stem(doc.file.name)}-trimmed.pdf`, py.fileOf(r, "result.pdf"), `${r.result.pages} pages`));
        status.ok("Done");
      } catch (e) {
        status.error(errorMessage(e));
      } finally {
        go.disabled = false;
      }
    });
    panel.append(field("Pages to remove", ranges, "Ranges like 1,3,5-7. Pages start at 1."), summary, go, status.el);
    stage.append(result, h("div", { class: "box" }, grid));
    sync();
  });
}
