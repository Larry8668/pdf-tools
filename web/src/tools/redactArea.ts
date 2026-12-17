import * as py from "../engine/py";
import { errorMessage, field, h, seg, stem } from "../ui";
import { pdfShell, resultRow } from "./pdfCommon";

type Area = { page: number; x0: number; y0: number; x1: number; y1: number };

export function mount(root: HTMLElement, initial: File[]) {
  return pdfShell(root, initial, 'file-kit redact-area doc.pdf --area "1:100,150,300,210" -o redacted.pdf', ({ stage, panel, status, doc }) => {
    const count = doc.info.pages.length;
    const areas: Area[] = [];
    let page = 1;
    let mode = "black";
    const img = h("img", { alt: "" });
    const view = h("div", { class: "pageview" }, img);
    const label = h("span");
    const prev = h("button", { class: "btn sm" }, "‹ Prev");
    const next = h("button", { class: "btn sm" }, "Next ›");
    const pager = h("div", { class: "pager" }, prev, label, next);
    const list = h("p", { class: "help" });
    const result = h("div", { class: "files" });

    const size = () => doc.info.pages[page - 1];

    async function show() {
      label.textContent = `Page ${page} of ${count}`;
      prev.disabled = page === 1;
      next.disabled = page === count;
      pager.hidden = count === 1;
      const { w, h: ph } = size();
      view.style.aspectRatio = `${w} / ${ph}`;
      img.removeAttribute("src");
      const px = Math.min(2000, Math.round(Math.min(900, stage.clientWidth || 900) * (devicePixelRatio || 1)));
      img.src = await doc.thumbs.get(page, px);
      drawRects();
    }

    function drawRects() {
      view.querySelectorAll(".rect").forEach((r) => r.remove());
      const { w, h: ph } = size();
      areas.forEach((a, idx) => {
        if (a.page !== page) return;
        const del = h("button", { type: "button", title: "Remove" }, "✕");
        del.addEventListener("pointerdown", (e) => e.stopPropagation());
        del.addEventListener("click", () => { areas.splice(idx, 1); drawRects(); });
        view.append(h("div", {
          class: `rect ${mode}`,
          style: `left:${(a.x0 / w) * 100}%;top:${(a.y0 / ph) * 100}%;width:${((a.x1 - a.x0) / w) * 100}%;height:${((a.y1 - a.y0) / ph) * 100}%`,
        }, del));
      });
      const n = areas.length;
      const pages = new Set(areas.map((a) => a.page)).size;
      list.textContent = n ? `${n} area${n > 1 ? "s" : ""} on ${pages} page${pages > 1 ? "s" : ""}` : "Drag on the page to mark an area.";
      go.disabled = !n;
    }

    // Drawing: drag on the page, in page points.
    let startPt: { x: number; y: number } | null = null;
    let ghost: HTMLElement | null = null;
    const toPt = (e: PointerEvent) => {
      const r = view.getBoundingClientRect();
      const { w, h: ph } = size();
      return {
        x: Math.max(0, Math.min(w, ((e.clientX - r.left) / r.width) * w)),
        y: Math.max(0, Math.min(ph, ((e.clientY - r.top) / r.height) * ph)),
      };
    };
    view.addEventListener("pointerdown", (e) => {
      startPt = toPt(e);
      view.setPointerCapture(e.pointerId);
      ghost = h("div", { class: `rect ${mode}` });
      view.append(ghost);
    });
    view.addEventListener("pointermove", (e) => {
      if (!startPt || !ghost) return;
      const p = toPt(e);
      const { w, h: ph } = size();
      ghost.style.cssText = `left:${(Math.min(p.x, startPt.x) / w) * 100}%;top:${(Math.min(p.y, startPt.y) / ph) * 100}%;width:${(Math.abs(p.x - startPt.x) / w) * 100}%;height:${(Math.abs(p.y - startPt.y) / ph) * 100}%`;
    });
    view.addEventListener("pointerup", (e) => {
      if (!startPt) return;
      const p = toPt(e);
      const a = { page, x0: Math.min(p.x, startPt.x), y0: Math.min(p.y, startPt.y), x1: Math.max(p.x, startPt.x), y1: Math.max(p.y, startPt.y) };
      startPt = null;
      ghost?.remove();
      if (a.x1 - a.x0 > 2 && a.y1 - a.y0 > 2) areas.push(a);
      drawRects();
    });

    prev.addEventListener("click", () => { page--; show(); });
    next.addEventListener("click", () => { page++; show(); });

    const modeSeg = seg([["black", "Black box"], ["white", "Blank"]], "black", (v) => { mode = v; drawRects(); });
    const clear = h("button", { class: "btn sm ghost" }, "Clear all");
    clear.addEventListener("click", () => { areas.length = 0; drawRects(); });
    const go = h("button", { class: "btn primary block", disabled: true }, "Redact");
    go.addEventListener("click", async () => {
      go.disabled = true;
      status.busy("Redacting");
      try {
        const r = await py.run<{ count: number }>("redact_area", {
          doc: doc.key, mode, areas: areas.map((a) => [a.page, a.x0, a.y0, a.x1, a.y1]),
        });
        result.replaceChildren(resultRow(`${stem(doc.file.name)}-redacted.pdf`, py.fileOf(r, "result.pdf"), `${r.result.count} area${r.result.count > 1 ? "s" : ""} removed`));
        status.ok("Done. Everything under the boxes was removed from the file.");
      } catch (e) {
        status.error(errorMessage(e));
      } finally {
        go.disabled = false;
      }
    });

    panel.append(field("Style", modeSeg.el), list, h("div", { class: "row" }, clear), go, status.el);
    stage.append(result, h("div", { class: "box", style: "text-align:center" }, view, pager));
    show();
  });
}
