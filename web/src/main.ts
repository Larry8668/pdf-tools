import { GROUPS, TOOLS, groupOf, type Tool } from "./registry";
import { dropzone, h, icons, svg } from "./ui";
import { downloadsPage } from "./downloads";

const app = document.getElementById("app")!;
let cleanup: (() => void) | void;
let handoff: File[] = [];

const lock = `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`;
const arrow = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`;

function tile(t: Tool, size = "") {
  return h("div", { class: `ico ${size}`, style: `--cat:${groupOf(t).color}` }, svg(t.icon));
}

function card(t: Tool, featured = false) {
  const el = h("a", { class: `card${featured ? " featured" : ""}`, href: t.path, "data-link": true, style: `--cat:${groupOf(t).color}` },
    tile(t),
    h("div", { class: "card-body" },
      h("h3", null, t.title),
      h("p", null, t.short)),
    h("span", { class: "go" }, svg(arrow)),
  );
  return el;
}

const WHY = [
  { title: "Private by design", text: "Files are processed in this tab. Nothing is uploaded, logged or stored on a server.", icon: lock.replace(/13/g, "20") },
  { title: "Free, no limits", text: "No account, no watermark, no daily quota. Batch as many files as your device can handle.", icon: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18M3 12h18"/><circle cx="12" cy="12" r="9"/></svg>` },
  { title: "Downloads once, then offline", text: "Tools that need an engine or AI model ask first, fetch it once and keep it. See or delete them under Downloads.", icon: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>` },
  { title: "Also a CLI", text: "The same tools as the file-kit command, for scripts and big batches.", icon: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/></svg>` },
];

function home() {
  document.title = "File Kit: free tools for images, PDFs and video";
  const suggest = h("div", { class: "suggest" });
  const drop = dropzone({
    accept: "", multiple: true,
    title: "Drop any file to get started",
    button: "Choose files",
    hint: "Images, PDFs or videos. Nothing is uploaded.",
    onFiles: (files) => {
      const matches = TOOLS.filter((t) => files.every((f) => t.accepts(f)));
      suggest.replaceChildren(
        matches.length
          ? h("div", { class: "suggest-box" },
            h("p", { class: "suggest-title" },
              `What do you want to do with ${files.length === 1 ? files[0].name : `these ${files.length} files`}?`),
            h("div", { class: "grid" }, matches.map((t) => {
              const c = card(t);
              c.addEventListener("click", () => { handoff = files; }, { capture: true });
              return c;
            })))
          : h("p", { class: "faint", style: "text-align:center" }, "No tool takes that kind of file yet."),
      );
      suggest.scrollIntoView({ behavior: "smooth", block: "nearest" });
    },
  });
  drop.classList.add("home-drop");

  app.replaceChildren(
    h("section", { class: "hero" },
      h("div", { class: "eyebrow" }, svg(lock), "Runs entirely on your device"),
      h("h1", null, "Every file tool you need.", h("br"), h("span", { class: "grad" }, "Nothing leaves your device.")),
      h("p", null, "Remove backgrounds, edit and redact PDFs, and compress images and videos. Free, no sign-up, no uploads."),
    ),
    drop,
    suggest,
    ...GROUPS.map((g) => {
      const tools = TOOLS.filter((t) => t.group === g.id);
      return h("section", { class: "group", id: g.id, style: `--cat:${g.color}` },
        h("div", { class: "group-head" },
          h("h2", null, h("span", { class: "dot" }), g.title),
          h("span", { class: "faint" }, g.blurb)),
        h("div", { class: "grid" }, tools.map((t) => card(t))),
      );
    }),
    h("section", { class: "why" }, WHY.map((w) =>
      h("div", { class: "why-item" }, h("div", { class: "why-ico" }, svg(w.icon)), h("h3", null, w.title), h("p", null, w.text)))),
  );
}

async function toolPage(t: Tool) {
  document.title = `${t.title} · File Kit`;
  const g = groupOf(t);
  const body = h("div", { class: "tool-body", style: `--cat:${g.color}` });
  app.replaceChildren(
    h("div", { class: "tool-head", style: `--cat:${g.color}` },
      h("nav", { class: "crumbs" },
        h("a", { href: "/", "data-link": true }, "All tools"),
        svg(icons.chevron),
        h("a", { href: `/#${g.id}`, "data-link": true }, g.title)),
      h("div", { class: "tool-title" }, tile(t, "lg"), h("h1", null, t.title)),
      h("p", null, t.intro),
      h("div", { class: "badges" },
        h("span", { class: "badge" }, svg(lock), "Processed on your device"),
        h("span", { class: "badge" }, "Free · no sign-up")),
    ),
    body,
  );
  const files = handoff;
  handoff = [];
  try {
    const page = await t.load();
    if (body.isConnected) cleanup = page.mount(body, files);
  } catch (e) {
    body.replaceChildren(h("div", { class: "notice error" },
      "This tool failed to load. Check your connection and reload the page. ", String(e)));
  }
}

function route() {
  cleanup?.();
  cleanup = undefined;
  closePalette();
  const tool = TOOLS.find((t) => t.path === location.pathname);
  if (tool) toolPage(tool);
  else if (location.pathname === "/downloads") downloadsPage(app);
  else home();
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  else window.scrollTo(0, 0);
}

function navigate(url: string) {
  history.pushState(null, "", url);
  route();
}

// ---- command palette (⌘K)

let palette: HTMLDialogElement | null = null;

function openPalette() {
  if (palette?.open) return;
  const input = h("input", { type: "text", placeholder: "Search tools…", "aria-label": "Search tools" });
  const list = h("div", { class: "pal-list", role: "listbox" });
  let active = 0;
  let shown: Tool[] = [];
  const render = () => {
    const q = input.value.trim().toLowerCase();
    shown = TOOLS.filter((t) => !q || `${t.title} ${t.short} ${t.group}`.toLowerCase().includes(q));
    active = Math.min(active, Math.max(0, shown.length - 1));
    list.replaceChildren(...(shown.length ? shown.map((t, i) => {
      const row = h("a", { class: `pal-item${i === active ? " on" : ""}`, href: t.path, role: "option" },
        tile(t, "sm"), h("div", null, h("div", { class: "pal-title" }, t.title), h("div", { class: "pal-sub" }, t.short)));
      row.addEventListener("click", (e) => { e.preventDefault(); navigate(t.path); });
      row.addEventListener("mousemove", () => { if (active !== i) { active = i; render(); } });
      return row;
    }) : [h("div", { class: "pal-empty" }, "No matching tool")]));
    list.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  };
  input.addEventListener("input", () => { active = 0; render(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { active = Math.min(shown.length - 1, active + 1); render(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { active = Math.max(0, active - 1); render(); e.preventDefault(); }
    else if (e.key === "Enter" && shown[active]) { navigate(shown[active].path); }
  });
  palette = h("dialog", { class: "palette" }, h("div", { class: "pal-input" }, svg(icons.search), input, h("kbd", null, "esc")), list);
  palette.addEventListener("click", (e) => { if (e.target === palette) closePalette(); });
  palette.addEventListener("close", () => { palette?.remove(); palette = null; });
  document.body.append(palette);
  palette.showModal();
  render();
  input.focus();
}

function closePalette() {
  palette?.close();
}

document.getElementById("open-palette")!.addEventListener("click", openPalette);
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); palette?.open ? closePalette() : openPalette(); }
  else if (e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) { e.preventDefault(); openPalette(); }
});

// ---- drop a file anywhere on a page

const veil = h("div", { class: "drop-veil" }, h("div", null, svg(icons.upload), h("span", null, "Drop to add")));
document.body.append(veil);
let dragDepth = 0;
const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files");
window.addEventListener("dragenter", (e) => {
  if (!hasFiles(e) || !document.querySelector(".drop:not([hidden])")) return;
  dragDepth++;
  veil.classList.add("on");
});
window.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; veil.classList.remove("on"); } });
window.addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener("drop", (e) => {
  dragDepth = 0;
  veil.classList.remove("on");
  if (!hasFiles(e) || (e.target as Element).closest?.(".drop")) return;
  e.preventDefault();
  const zones = [...document.querySelectorAll<HTMLElement>(".drop")].filter((z) => z.offsetParent !== null);
  const target = zones[0];
  if (target) target.dispatchEvent(new DragEvent("drop", { dataTransfer: e.dataTransfer, bubbles: false, cancelable: true }));
});

document.addEventListener("click", (e) => {
  const a = (e.target as Element).closest("a[data-link]") as HTMLAnchorElement | null;
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  const url = new URL(a.href);
  if (url.origin !== location.origin) return;
  e.preventDefault();
  if (url.pathname === location.pathname && url.hash) {
    history.pushState(null, "", url.pathname + url.hash);
    document.getElementById(url.hash.slice(1))?.scrollIntoView({ behavior: "smooth" });
    return;
  }
  navigate(url.pathname + url.hash);
});
addEventListener("popstate", route);
route();
