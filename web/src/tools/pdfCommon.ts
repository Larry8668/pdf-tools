import * as py from "../engine/py";
import * as uiMod from "../ui";
import { h, stem } from "../ui";

export interface PdfInfo { pages: { w: number; h: number }[]; hasText: boolean }
export interface OpenPdf { key: string; file: File; info: PdfInfo; thumbs: Thumbs }

/**
 * Starts the PDF engine and returns a card that shows its one-time download
 * while it is loading. The card hides itself once the engine is ready.
 */
export function engineLine(): { el: HTMLElement; off: () => void } {
  const bar = uiMod.progressBar();
  const text = h("span");
  const el = h("div", { class: "engine-card" },
    h("span", { class: "spinner" }),
    h("div", { class: "engine-main" },
      h("div", { class: "engine-title" }, "Getting the PDF engine ready ", text),
      bar.el,
      h("div", { class: "engine-sub" }, "A one-time download of about 32 MB, kept on this device (",
        h("a", { href: "/downloads", "data-link": true }, "manage"), "). You can pick a file already.")),
  );
  const off = py.onEngine((s) => {
    el.hidden = s.phase === "ready" || s.phase === "idle";
    if (s.phase === "failed") {
      el.className = "notice error";
      el.replaceChildren(s.text);
      return;
    }
    text.textContent = s.text ? `· ${s.text}` : "";
    bar.set(s.progress ?? 0);
  });
  py.warmPdfEngine();
  return { el, off };
}

export async function openPdf(file: File): Promise<OpenPdf> {
  const name = /\.pdf$/i.test(file.name) ? file.name : `${stem(file.name)}.pdf`;
  const key = await py.put(file, name);
  try {
    const r = await py.run<PdfInfo>("info", { doc: key });
    return { key, file, info: r.result, thumbs: new Thumbs(key) };
  } catch (e) {
    py.drop(key);
    throw e;
  }
}

export function closePdf(doc: OpenPdf | null) {
  if (!doc) return;
  doc.thumbs.dispose();
  py.drop(doc.key);
}

/** Renders page thumbnails on demand, a few pages per engine call. */
export class Thumbs {
  private urls = new Map<string, string>();
  private waiting = new Map<number, ((url: string) => void)[]>();
  private timer = 0;
  private width = 220;

  constructor(private key: string) {}

  get(page: number, width = 220): Promise<string> {
    const id = `${page}@${width}`;
    const hit = this.urls.get(id);
    if (hit) return Promise.resolve(hit);
    if (width !== 220) return this.render([page], width).then(() => this.urls.get(id)!);
    return new Promise((resolve) => {
      const list = this.waiting.get(page) ?? [];
      list.push(resolve);
      this.waiting.set(page, list);
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.flush(), 30);
    });
  }

  private async flush() {
    const batch = [...this.waiting.keys()].slice(0, 12);
    const rest = this.waiting.size > batch.length;
    await this.render(batch, this.width);
    for (const p of batch) {
      const url = this.urls.get(`${p}@${this.width}`);
      this.waiting.get(p)?.forEach((cb) => url && cb(url));
      this.waiting.delete(p);
    }
    if (rest) this.flush();
  }

  private async render(pages: number[], width: number) {
    const r = await py.run("thumbs", { doc: this.key, pages, width });
    for (const f of r.files) {
      const page = parseInt(f.name, 10);
      this.urls.set(`${page}@${width}`, URL.createObjectURL(new Blob([f.data as BlobPart], { type: "image/png" })));
    }
  }

  dispose() {
    clearTimeout(this.timer);
    this.urls.forEach((u) => URL.revokeObjectURL(u));
    this.urls.clear();
  }
}

/** An <img> that asks for its page thumbnail once it scrolls into view. */
export function lazyThumb(thumbs: Thumbs, page: number): HTMLElement {
  const box = h("div", { class: "sheet" }, h("span", { class: "spinner" }));
  const io = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    io.disconnect();
    thumbs.get(page).then((url) => box.replaceChildren(h("img", { src: url, alt: `Page ${page}`, loading: "lazy" })))
      .catch(() => box.replaceChildren("?"));
  }, { rootMargin: "300px" });
  io.observe(box);
  return box;
}

export function pdfBlob(data: Uint8Array) {
  return new Blob([data as BlobPart], { type: "application/pdf" });
}

export function logNotices(log: py.LogLine[] | undefined): HTMLElement[] {
  return (log ?? [])
    .filter((l) => l.level === "warning" || l.level === "error")
    .map((l) => h("div", { class: "notice warn" }, l.message));
}

export interface Shell {
  stage: HTMLElement;
  panel: HTMLElement;
  status: uiMod.Status;
  doc: OpenPdf;
}

/**
 * The frame every single-PDF tool shares: pick a file, open it in the engine,
 * then hand the page over to the tool. Returns a cleanup function.
 */
export function pdfShell(root: HTMLElement, initial: File[], cli: string,
  onOpen: (s: Shell) => void | (() => void)): () => void {
  const { Status, cliHint, dropzone, errorMessage, formatBytes, notice } = uiMod;
  const engine = engineLine();
  const status = new Status();
  let doc: OpenPdf | null = null;
  let toolCleanup: void | (() => void);
  const stage = h("div", { class: "stage" });
  const panel = h("aside", { class: "panel" });
  const layout = h("div", { class: "layout", hidden: true }, stage, panel);
  const err = h("div");
  const pick = dropzone({ accept: "application/pdf,.pdf", title: "Drop a PDF here", button: "Choose a PDF", hint: "Opened in this tab, never uploaded", onFiles: (f) => open(f[0]) });
  root.append(engine.el, err, pick, layout, cliHint(cli));

  async function open(file: File) {
    pick.hidden = true;
    err.replaceChildren(h("div", { class: "file opening" },
      h("div", { class: "thumb" }, h("span", { class: "spinner" })),
      h("div", { class: "meta" }, h("div", { class: "name" }, file.name),
        h("div", { class: "sub" }, py.engineState().phase === "ready" ? "Opening…" : "Opening as soon as the engine is ready…"))));
    try {
      const next = await openPdf(file);
      toolCleanup?.();
      closePdf(doc);
      doc = next;
    } catch (e) {
      err.replaceChildren(notice("error", errorMessage(e)));
      pick.hidden = !!doc;
      return;
    }
    err.replaceChildren();
    pick.hidden = true;
    layout.hidden = false;
    status.clear();
    const change = h("button", { class: "btn sm" }, "Change file");
    const input = h("input", { type: "file", accept: "application/pdf,.pdf", hidden: true });
    change.addEventListener("click", () => input.click());
    input.addEventListener("change", () => input.files?.[0] && open(input.files[0]));
    const pages = doc.info.pages.length;
    stage.replaceChildren(
      h("div", { class: "file" },
        h("div", { class: "thumb" }, lazyThumb(doc.thumbs, 1)),
        h("div", { class: "meta" },
          h("div", { class: "name" }, file.name),
          h("div", { class: "sub" }, `${pages} page${pages === 1 ? "" : "s"} · ${formatBytes(file.size)}`)),
        change, input),
    );
    panel.replaceChildren();
    toolCleanup = onOpen({ stage, panel, status, doc });
  }

  if (initial[0]) open(initial[0]);
  return () => { engine.off(); toolCleanup?.(); closePdf(doc); };
}

/** A result row: name, sizes, and a download button. */
export function resultRow(name: string, data: Uint8Array, detail: string): HTMLElement {
  const btn = h("button", { class: "btn primary sm" }, "Download");
  btn.addEventListener("click", () => uiMod.download(pdfBlob(data), name));
  return h("div", { class: "file" },
    h("div", { class: "thumb" }, "PDF"),
    h("div", { class: "meta" }, h("div", { class: "name" }, name), h("div", { class: "sub" }, detail)),
    btn);
}
