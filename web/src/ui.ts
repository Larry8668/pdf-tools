// Small DOM helpers shared by every tool page.

type Child = Node | string | number | false | null | undefined;
type Props = Record<string, unknown> & { class?: string; style?: string };

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Props | null = null, ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith("on") && typeof v === "function") {
        el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
      } else if (k === "class") {
        el.className = String(v);
      } else if (k === "html") {
        el.innerHTML = String(v);
      } else if (k in el && typeof v !== "string") {
        (el as unknown as Record<string, unknown>)[k] = v;
      } else {
        el.setAttribute(k, v === true ? "" : String(v));
      }
    }
  }
  append(el, children);
  return el;
}

function append(el: Element, children: (Child | Child[])[]) {
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : String(c));
  }
}

export function svg(markup: string): SVGElement {
  const t = document.createElement("template");
  t.innerHTML = markup.trim();
  return t.content.firstElementChild as SVGElement;
}

export const icons = {
  upload: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4"/><path d="m6 10 6-6 6 6"/><path d="M4 20h16"/></svg>`,
  down: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12"/><path d="m6 11 6 6 6-6"/><path d="M4 20h16"/></svg>`,
  x: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>`,
  upArrow: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 14 6-6 6 6"/></svg>`,
  downArrow: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 10 6 6 6-6"/></svg>`,
  grip: `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>`,
  back: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>`,
  chevron: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>`,
  search: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>`,
  check: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-10"/></svg>`,
  terminal: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
};

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export function stem(name: string): string {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(0, i) : name;
}

export function ext(name: string): string {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
}

export function download(data: Blob | Uint8Array, name: string, type = "application/octet-stream") {
  const blob = data instanceof Blob ? data : new Blob([data as BlobPart], { type });
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function downloadZip(files: { name: string; data: Blob | Uint8Array }[], zipName: string) {
  const { zipSync } = await import("fflate");
  const entries: Record<string, Uint8Array> = {};
  const used = new Set<string>();
  for (const f of files) {
    let name = f.name;
    for (let n = 2; used.has(name); n++) name = `${stem(f.name)}-${n}.${ext(f.name)}`;
    used.add(name);
    entries[name] = f.data instanceof Blob ? new Uint8Array(await f.data.arrayBuffer()) : f.data;
  }
  // Already-compressed formats gain nothing from deflate.
  download(zipSync(entries, { level: 0 }), zipName, "application/zip");
}

export interface DropOptions {
  accept: string;
  multiple?: boolean;
  title?: string;
  hint?: string;
  /** Label of the button in a full-size zone. */
  button?: string;
  compact?: boolean;
  onFiles: (files: File[]) => void;
}

/** A click-or-drop file picker. Also accepts files pasted with Cmd/Ctrl+V. */
export function dropzone(o: DropOptions): HTMLElement {
  const input = h("input", { type: "file", accept: o.accept, multiple: o.multiple ?? false });
  const zone = o.compact
    ? h("label", { class: "drop compact" },
      input,
      h("div", { class: "up" }, svg(icons.plus)),
      h("div", { class: "big" }, o.title ?? "Add files"),
      h("div", { class: "hint" }, "or drop them here"))
    : h("label", { class: "drop" },
      input,
      h("div", { class: "drop-art" }, svg(icons.upload)),
      h("div", { class: "big" }, o.title ?? (o.multiple ? "Drop files here" : "Drop a file here")),
      h("div", { class: "or" }, "or"),
      h("span", { class: "btn primary" }, o.button ?? (o.multiple ? "Choose files" : "Choose a file")),
      o.hint ? h("div", { class: "hint" }, o.hint) : null,
    );
  const accept = (list: FileList | File[] | null | undefined) => {
    const files = filterAccepted([...(list ?? [])], o.accept);
    if (files.length) o.onFiles(o.multiple ? files : files.slice(0, 1));
  };
  input.addEventListener("change", () => { accept(input.files); input.value = ""; });
  zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("over"); });
  zone.addEventListener("dragleave", () => zone.classList.remove("over"));
  zone.addEventListener("drop", (e) => {
    e.preventDefault();
    zone.classList.remove("over");
    accept(e.dataTransfer?.files);
  });
  return zone;
}

export function filterAccepted(files: File[], accept: string): File[] {
  const rules = accept.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!rules.length) return files;
  return files.filter((f) => rules.some((r) =>
    r.startsWith(".") ? f.name.toLowerCase().endsWith(r)
      : r.endsWith("/*") ? f.type.startsWith(r.slice(0, -1))
        : f.type === r));
}

/** Route pasted files to the current page while it is mounted. */
export function onPaste(accept: string, cb: (files: File[]) => void): () => void {
  const handler = (e: ClipboardEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA)$/.test(target.tagName)) return;
    const files = filterAccepted([...(e.clipboardData?.files ?? [])], accept);
    if (files.length) { e.preventDefault(); cb(files); }
  };
  document.addEventListener("paste", handler);
  return () => document.removeEventListener("paste", handler);
}

export function field(label: string, control: Node, help?: string, value?: HTMLElement): HTMLElement {
  return h("div", { class: "field" },
    h("div", { class: "label" }, label, value ?? null),
    control,
    help ? h("p", { class: "help" }, help) : null,
  );
}

export function seg<T extends string>(options: [T, string][], value: T, onChange: (v: T) => void) {
  const el = h("div", { class: "seg", role: "radiogroup" });
  let current = value;
  const buttons = options.map(([v, label]) => {
    const b = h("button", { type: "button", class: v === value ? "on" : "", role: "radio" }, label);
    b.addEventListener("click", () => {
      if (current === v) return;
      current = v;
      buttons.forEach((x) => x.classList.toggle("on", x === b));
      onChange(v);
    });
    el.append(b);
    return b;
  });
  return { el, get value() { return current; } };
}

export function slider(min: number, max: number, value: number, step: number,
  fmt: (v: number) => string, onInput: (v: number) => void) {
  const val = h("span", { class: "val" }, fmt(value));
  const input = h("input", { type: "range", min, max, step, value: String(value) });
  input.addEventListener("input", () => { val.textContent = fmt(+input.value); onInput(+input.value); });
  return { input, val };
}

export function toggle(label: string, checked: boolean, onChange: (v: boolean) => void, sub?: string) {
  const input = h("input", { type: "checkbox", checked });
  input.addEventListener("change", () => onChange(input.checked));
  return h("label", { class: "toggle" }, input, h("span", null, label, sub ? h("small", null, sub) : null));
}

export class Status {
  el = h("div", { class: "status", "aria-live": "polite" });
  busy(text: string) { this.set(text, ""); this.el.prepend(h("span", { class: "spinner" })); }
  ok(text: string) { this.set(text, "ok"); }
  error(text: string) { this.set(text, "error"); }
  info(text: string) { this.set(text, ""); }
  clear() { this.set("", ""); }
  private set(text: string, cls: string) {
    this.el.className = `status ${cls}`;
    this.el.replaceChildren(text);
  }
}

export function progressBar() {
  const fill = h("div");
  const el = h("div", { class: "bar" }, fill);
  return { el, set(frac: number) { fill.style.width = `${Math.max(0, Math.min(1, frac)) * 100}%`; } };
}

export function notice(kind: "warn" | "error" | "ok" | "", ...children: (Child | Child[])[]) {
  return h("div", { class: `notice ${kind}` }, ...children);
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

/** Parse "1,3,5-7" into a sorted list of 1-based pages (mirrors parse_page_ranges). */
export function parseRanges(text: string, pageCount: number): number[] {
  const pages = new Set<number>();
  for (const raw of text.split(",")) {
    const t = raw.trim();
    if (!t) throw new Error(`Invalid page range expression: "${text}"`);
    const m = t.match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if (!m) throw new Error(`Invalid page or range: "${t}"`);
    const a = +m[1];
    const b = m[2] ? +m[2] : a;
    if (a < 1) throw new Error("Page numbers start at 1.");
    if (a > b) throw new Error(`Invalid descending page range: "${t}"`);
    if (b > pageCount) throw new Error(`Page ${b} is outside the PDF's ${pageCount} pages.`);
    for (let p = a; p <= b; p++) pages.add(p);
  }
  return [...pages].sort((x, y) => x - y);
}

/** Format sorted pages compactly, as "1-3,5". */
export function formatRanges(pages: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    let j = i;
    while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
    out.push(i === j ? `${pages[i]}` : `${pages[i]}-${pages[j]}`);
    i = j;
  }
  return out.join(",");
}

export function cliHint(command: string): HTMLElement {
  const copy = h("button", { class: "icon-btn", type: "button", title: "Copy" }, svg(icons.copy));
  copy.addEventListener("click", async () => {
    await navigator.clipboard?.writeText(command).catch(() => {});
    copy.replaceChildren(svg(icons.check));
    setTimeout(() => copy.replaceChildren(svg(icons.copy)), 1500);
  });
  return h("div", { class: "cli" },
    h("span", { class: "cli-label" }, svg(icons.terminal), "Prefer the terminal?"),
    h("span", { class: "cli-row" }, h("code", null, command), copy),
  );
}
