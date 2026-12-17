import * as py from "../engine/py";
import { isPdf } from "../registry";
import { Status, cliHint, download, dropzone, errorMessage, formatBytes, h, icons, svg } from "../ui";
import { closePdf, engineLine, openPdf, pdfBlob, type OpenPdf } from "./pdfCommon";

interface Entry { id: string; file: File; key?: string; pdf?: OpenPdf; url?: string; pages?: number; error?: string; row: HTMLElement }

const ACCEPT = "application/pdf,.pdf,image/*,.tif,.tiff";

export function mount(root: HTMLElement, initial: File[]) {
  const engine = engineLine();
  const entries: Entry[] = [];
  const status = new Status();
  const list = h("div", { class: "files" });
  const total = h("div", { class: "faint", style: "font-size:13px" });
  const name = h("input", { type: "text", value: "merged.pdf" });
  const go = h("button", { class: "btn primary block", disabled: true }, "Merge and download");
  const start = dropzone({ accept: ACCEPT, multiple: true, title: "Drop PDFs and images here", button: "Choose files", hint: "Add as many as you like, then drag them into order", onFiles: add });
  const more = dropzone({ accept: ACCEPT, multiple: true, compact: true, title: "Add more files", onFiles: add });
  const panel = h("aside", { class: "panel" },
    h("div", { class: "field" }, h("div", { class: "label" }, "File name"), name),
    total, go, status.el);
  const layout = h("div", { class: "layout", hidden: true }, h("div", { class: "stage" }, list, more), panel);
  root.append(engine.el, start, layout, cliHint("file-kit merge a.pdf photo.png b.pdf -o merged.pdf"));

  function add(files: File[]) {
    start.hidden = true;
    layout.hidden = false;
    for (const file of files) {
      const e: Entry = { id: crypto.randomUUID(), file, row: h("div") };
      entries.push(e);
      if (isPdf(file)) {
        openPdf(file).then((pdf) => { e.pdf = pdf; e.key = pdf.key; e.pages = pdf.info.pages.length; draw(); })
          .catch((err) => { e.error = errorMessage(err); draw(); });
      } else {
        e.url = URL.createObjectURL(file);
        e.pages = 1;
        py.put(file, file.name).then((k) => { e.key = k; draw(); }).catch((err) => { e.error = errorMessage(err); draw(); });
      }
    }
    draw();
  }

  function move(e: Entry, to: number) {
    const from = entries.indexOf(e);
    entries.splice(from, 1);
    entries.splice(Math.max(0, Math.min(entries.length, to)), 0, e);
    draw();
  }

  function remove(e: Entry) {
    entries.splice(entries.indexOf(e), 1);
    if (e.pdf) closePdf(e.pdf); else if (e.key) py.drop(e.key);
    if (e.url) URL.revokeObjectURL(e.url);
    draw();
  }

  let dragged: Entry | null = null;
  function draw() {
    list.replaceChildren(...entries.map((e, idx) => {
      const thumb = h("div", { class: "thumb" });
      if (e.url) thumb.append(h("img", { src: e.url, alt: "" }));
      else if (e.pdf) e.pdf.thumbs.get(1).then((u) => thumb.replaceChildren(h("img", { src: u, alt: "" }))).catch(() => {});
      else thumb.append(isPdf(e.file) ? "PDF" : "IMG");
      const up = h("button", { class: "icon-btn", title: "Move up", disabled: idx === 0 }, svg(icons.upArrow));
      const down = h("button", { class: "icon-btn", title: "Move down", disabled: idx === entries.length - 1 }, svg(icons.downArrow));
      const del = h("button", { class: "icon-btn", title: "Remove" }, svg(icons.x));
      up.addEventListener("click", () => move(e, idx - 1));
      down.addEventListener("click", () => move(e, idx + 1));
      del.addEventListener("click", () => remove(e));
      const sub = e.error ? h("span", { style: "color:var(--danger)" }, e.error)
        : `${e.pages === undefined ? "Reading…" : `${e.pages} page${e.pages === 1 ? "" : "s"}`} · ${formatBytes(e.file.size)}`;
      const row = h("div", { class: "file", draggable: "true" },
        h("span", { class: "grip" }, svg(icons.grip)), thumb,
        h("div", { class: "meta" }, h("div", { class: "name" }, e.file.name), h("div", { class: "sub" }, sub)),
        h("div", { class: "actions" }, up, down, del));
      row.addEventListener("dragstart", () => { dragged = e; row.classList.add("dragging"); });
      row.addEventListener("dragend", () => { dragged = null; draw(); });
      row.addEventListener("dragover", (ev) => { if (dragged) { ev.preventDefault(); row.classList.add("drop-before"); } });
      row.addEventListener("dragleave", () => row.classList.remove("drop-before"));
      row.addEventListener("drop", (ev) => {
        if (!dragged || dragged === e) return;
        ev.preventDefault();
        ev.stopPropagation();
        const target = entries.indexOf(e);
        const from = entries.indexOf(dragged);
        move(dragged, from < target ? target - 1 : target);
      });
      return row;
    }));
    const ready = entries.length > 0 && entries.every((e) => e.key && !e.error);
    const pages = entries.reduce((s, e) => s + (e.pages ?? 0), 0);
    total.textContent = entries.length ? `${entries.length} file${entries.length > 1 ? "s" : ""} · ${pages} page${pages === 1 ? "" : "s"}` : "";
    go.disabled = !ready;
    if (!entries.length) { start.hidden = false; layout.hidden = true; }
  }

  go.addEventListener("click", async () => {
    go.disabled = true;
    status.busy("Merging");
    try {
      const r = await py.run<{ pages: number }>("merge", { docs: entries.map((e) => e.key) });
      const data = py.fileOf(r, "merged.pdf");
      let file = name.value.trim() || "merged.pdf";
      if (!/\.pdf$/i.test(file)) file += ".pdf";
      download(pdfBlob(data), file);
      status.ok(`Merged ${r.result.pages} pages · ${formatBytes(data.length)}`);
    } catch (e) {
      status.error(errorMessage(e));
    } finally {
      go.disabled = false;
    }
  });

  if (initial.length) add(initial);
  return () => {
    engine.off();
    entries.forEach((e) => { if (e.pdf) closePdf(e.pdf); else if (e.key) py.drop(e.key); if (e.url) URL.revokeObjectURL(e.url); });
  };
}
