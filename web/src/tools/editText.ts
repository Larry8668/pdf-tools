import * as py from "../engine/py";
import { errorMessage, field, h, icons, notice, parseRanges, stem, svg, toggle } from "../ui";
import { Thumbs, logNotices, pdfBlob, pdfShell, resultRow } from "./pdfCommon";

interface Edit { page: number; old: string; new: string; font: string; fallback_reason: string | null; fit: string; term: string }
interface Report { edits: Edit[]; not_found: string[]; warnings: string[] }

// Same wording as the CLI (file_kit/cli_edit_text.py).
const FIT_NOTES: Record<string, string> = {
  shifted: "rest of the line moved to fit",
  centred: "line re-centred",
  shrunk: "slightly smaller to fit",
  overflow: "too long to fit; check it",
  "kept rest of line": "rest of the line left as is",
  "form field": "form field value",
};
const PLACE = new Set(["form field", "property"]);

export function mount(root: HTMLElement, initial: File[]) {
  return pdfShell(root, initial, 'file-kit edit-text offer.pdf --find "Jon Smith" --replace "John Smith" -o fixed.pdf', ({ stage, panel, status, doc }) => {
    let ignoreCase = false;
    let preview: { key: string; thumbs: Thumbs } | null = null;
    const pairs = h("div", { class: "pairs" });
    const addPair = (find = "", repl = "") => {
      const f = h("input", { type: "text", placeholder: "Find", value: find });
      const r = h("input", { type: "text", placeholder: "Replace with", value: repl });
      const del = h("button", { class: "icon-btn", type: "button", title: "Remove" }, svg(icons.x));
      const row = h("div", { class: "pair" }, f, h("span", { class: "arrow" }, "→"), r, del);
      del.addEventListener("click", () => { if (pairs.children.length > 1) row.remove(); else { f.value = ""; r.value = ""; } });
      pairs.append(row);
      f.focus();
    };
    addPair();
    const more = h("button", { class: "btn sm ghost", type: "button", style: "align-self:flex-start" }, svg(icons.plus), "Another change");
    more.addEventListener("click", () => addPair());
    const pages = h("input", { type: "text", placeholder: "All pages" });
    const report = h("div", { class: "stage" });
    const previewBtn = h("button", { class: "btn block" }, "Preview changes");
    const applyBtn = h("button", { class: "btn primary block" }, "Apply and download");

    function read(): [string, string][] {
      return [...pairs.querySelectorAll(".pair")].map((row) => {
        const [f, r] = row.querySelectorAll("input");
        return [f.value, r.value] as [string, string];
      }).filter(([f]) => f.length > 0);
    }

    async function exec(dryRun: boolean) {
      const replacements = read();
      if (!replacements.length) return status.error("Type the text to find.");
      try {
        if (pages.value.trim()) parseRanges(pages.value, doc.info.pages.length);
      } catch (e) { return status.error(errorMessage(e)); }
      previewBtn.disabled = applyBtn.disabled = true;
      status.busy(dryRun ? "Looking for matches" : "Editing");
      try {
        const r = await py.run<Report>("edit_text", {
          doc: doc.key, replacements, pages: pages.value.trim() || null, ignore_case: ignoreCase, dry_run: dryRun,
        });
        await show(r.result, dryRun, r);
        const n = r.result.edits.length;
        if (!n) status.error("No matches; nothing changed.");
        else status.ok(dryRun ? `Would change ${n} place${n > 1 ? "s" : ""}` : `Changed ${n} place${n > 1 ? "s" : ""}`);
      } catch (e) {
        status.error(errorMessage(e));
      } finally {
        previewBtn.disabled = applyBtn.disabled = false;
      }
    }

    async function show(rep: Report, dryRun: boolean, r: py.PyReply<Report>) {
      const items = rep.edits.map((e) => {
        const details = [PLACE.has(e.fit) ? null : e.font, FIT_NOTES[e.fit]];
        if (e.fallback_reason) details.push(`used instead because ${e.fallback_reason}`);
        const where = e.page ? `Page ${e.page}` : e.font.charAt(0).toUpperCase() + e.font.slice(1);
        return h("li", null,
          h("div", { class: "k" }, where),
          h("code", null, e.old), " → ", h("code", null, e.new || "(deleted)"),
          details.filter(Boolean).length ? h("div", { class: "k", style: "margin-top:3px" }, details.filter(Boolean).join("; ")) : null);
      });
      const out: HTMLElement[] = [];
      if (!dryRun && rep.edits.length) {
        const data = py.fileOf(r, "result.pdf");
        out.push(resultRow(`${stem(doc.file.name)}-edited.pdf`, data, `${rep.edits.length} change${rep.edits.length > 1 ? "s" : ""}`));
        const page = rep.edits.find((e) => e.page)?.page;
        if (page) out.push(await pagePreview(data, page));
      }
      if (rep.warnings.length) out.push(notice("warn", h("b", null, "Check these"), h("ul", null, rep.warnings.map((w) => h("li", null, w)))));
      if (rep.not_found.length) {
        out.push(notice("warn", `No match for ${rep.not_found.map((t) => `"${t}"`).join(", ")}. Copy the text exactly as it appears; text that wraps onto the next line can only be matched one line at a time.`));
      }
      if (items.length) out.push(h("div", { class: "box" }, h("ul", { class: "report" }, items)));
      out.push(...logNotices(r.log));
      report.replaceChildren(...out);
    }

    async function pagePreview(data: Uint8Array, page: number) {
      if (preview) { preview.thumbs.dispose(); py.drop(preview.key); }
      const key = await py.put(pdfBlob(data), "edited.pdf");
      preview = { key, thumbs: new Thumbs(key) };
      const url = await preview.thumbs.get(page, 1000);
      return h("div", { class: "box" },
        h("div", { class: "faint", style: "font-size:12.5px;margin-bottom:8px" }, `Page ${page} after the edit`),
        h("img", { src: url, alt: `Edited page ${page}`, style: "border-radius:4px;box-shadow:0 1px 6px #0003;background:#fff;max-height:75vh;margin:0 auto" }));
    }

    previewBtn.addEventListener("click", () => exec(true));
    applyBtn.addEventListener("click", () => exec(false));

    panel.append(
      field("Changes", h("div", { style: "display:flex;flex-direction:column;gap:8px" }, pairs, more),
        "Leave the replacement empty to delete. Every match is changed."),
      field("Pages", pages, 'Only these pages, e.g. "1,3-4".'),
      toggle("Ignore case", false, (v) => { ignoreCase = v; }),
      previewBtn, applyBtn, status.el);
    stage.append(report);
    if (!doc.info.hasText) stage.append(notice("warn", "This PDF seems to have no text to edit; it may be a scan (a picture of text)."));
    return () => { if (preview) { preview.thumbs.dispose(); py.drop(preview.key); } };
  });
}
