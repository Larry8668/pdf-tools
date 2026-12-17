import * as py from "../engine/py";
import { errorMessage, field, h, notice, seg, stem } from "../ui";
import { logNotices, pdfShell, resultRow } from "./pdfCommon";

export function mount(root: HTMLElement, initial: File[]) {
  return pdfShell(root, initial, 'file-kit redact doc.pdf --terms "Jane Doe,12345" -o redacted.pdf', ({ stage, panel, status, doc }) => {
    let mode = "black";
    const terms = h("textarea", { placeholder: "Jane Doe\n4111 1111 1111 1111\njane@example.com", rows: 5 });
    const replacement = h("input", { type: "text", placeholder: "Optional, e.g. [REDACTED]" });
    const modeSeg = seg([["black", "Black box"], ["white", "Blank"]], "black", (v) => { mode = v; });
    const result = h("div", { class: "files" });
    const go = h("button", { class: "btn primary block" }, "Redact");
    go.addEventListener("click", async () => {
      const list = terms.value.split(/\n/).map((t) => t.trim()).filter(Boolean);
      if (!list.length) return status.error("Enter at least one word or phrase.");
      go.disabled = true;
      status.busy("Redacting");
      try {
        const r = await py.run<{ count: number }>("redact", { doc: doc.key, terms: list, mode, replacement: replacement.value.trim() || null });
        result.replaceChildren(
          resultRow(`${stem(doc.file.name)}-redacted.pdf`, py.fileOf(r, "result.pdf"), `${r.result.count} match${r.result.count === 1 ? "" : "es"} removed`),
          ...logNotices(r.log));
        status.ok(`Redacted ${r.result.count} match${r.result.count === 1 ? "" : "es"}`);
      } catch (e) {
        status.error(errorMessage(e));
      } finally {
        go.disabled = false;
      }
    });
    panel.append(
      field("Text to remove", terms, "One per line. Matching is exact; every match on every page is removed."),
      field("Style", modeSeg.el),
      field("Replacement text", replacement, "Written in place of each match. Leave empty for none."),
      go, status.el);
    stage.append(result);
    if (!doc.info.hasText) {
      stage.append(notice("warn", "This PDF seems to have no searchable text (it may be a scan). Use Redact area to black out regions instead."));
    }
  });
}
