import {
  ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, WebMOutputFormat,
  QUALITY_HIGH, QUALITY_LOW, QUALITY_MEDIUM, QUALITY_VERY_LOW, canEncodeAudio, canEncodeVideo,
  type Quality,
} from "mediabunny";
import { Status, cliHint, download, dropzone, errorMessage, field, formatBytes, h, notice, progressBar, seg, stem, toggle } from "../ui";

const QUALITY: Record<string, Quality> = { smallest: QUALITY_VERY_LOW, small: QUALITY_LOW, balanced: QUALITY_MEDIUM, high: QUALITY_HIGH };
const SCREENSHARE = { height: 1080, fps: 30 };

export function mount(root: HTMLElement, initial: File[]) {
  let file: File | null = null;
  let srcUrl = "";
  let outUrl = "";
  let conversion: Conversion | null = null;
  const o = { preset: "screen", quality: "balanced", height: "1080", fps: "30", audio: true, start: "", duration: "", fmt: "mp4" };

  const status = new Status();
  const bar = progressBar();
  bar.el.hidden = true;
  const video = h("video", { class: "preview", controls: true, playsInline: true, muted: true });
  const info = h("div", { class: "faint", style: "font-size:13px" });
  const result = h("div", { class: "stage" });

  const select = (opts: [string, string][], value: string, set: (v: string) => void) => {
    const s = h("select", null, ...opts.map(([v, l]) => h("option", { value: v, selected: v === value }, l)));
    s.addEventListener("change", () => set(s.value));
    return s;
  };
  const heightSel = select([["", "Original"], ["2160", "2160p (4K)"], ["1440", "1440p"], ["1080", "1080p"], ["720", "720p"], ["480", "480p"]], o.height, (v) => { o.height = v; });
  const fpsSel = select([["", "Original"], ["60", "60"], ["30", "30"], ["24", "24"], ["15", "15"]], o.fps, (v) => { o.fps = v; });
  const custom = h("div", { style: "display:flex;flex-direction:column;gap:14px", hidden: true },
    field("Maximum height", heightSel), field("Frame rate", fpsSel));
  const presetSeg = seg([["screen", "Screen recording"], ["custom", "Custom"]], "screen", (v) => {
    o.preset = v;
    custom.hidden = v !== "custom";
  });
  const qualitySeg = seg([["smallest", "Smallest"], ["small", "Small"], ["balanced", "Balanced"], ["high", "High"]], "balanced", (v) => { o.quality = v; });
  const fmtSeg = seg([["mp4", "MP4"], ["webm", "WebM"]], "mp4", (v) => { o.fmt = v; });
  const startIn = h("input", { type: "number", min: "0", step: "0.1", placeholder: "Start (s)" });
  const durIn = h("input", { type: "number", min: "0.1", step: "0.1", placeholder: "Length (s)" });
  startIn.addEventListener("input", () => { o.start = startIn.value; });
  durIn.addEventListener("input", () => { o.duration = durIn.value; });

  const go = h("button", { class: "btn primary block" }, "Compress video");
  const cancel = h("button", { class: "btn block", hidden: true }, "Cancel");
  cancel.addEventListener("click", () => conversion?.cancel());

  const panel = h("aside", { class: "panel" },
    field("Preset", presetSeg.el, "Screen recording: at most 1080p and 30 fps, ideal for UI captures."),
    custom,
    field("Quality", qualitySeg.el),
    toggle("Keep audio", true, (v) => { o.audio = v; }),
    field("Trim", h("div", { class: "row" }, startIn, durIn), "Optional: encode only part of the video."),
    field("Format", fmtSeg.el),
    go, cancel, bar.el, status.el);
  const pick = dropzone({ accept: "video/*,.mkv,.mov,.m4v,.webm", title: "Drop a video here", button: "Choose a video", hint: "MP4, MOV, WebM or MKV", onFiles: (f) => load(f[0]) });
  const change = dropzone({ accept: "video/*,.mkv,.mov,.m4v,.webm", compact: true, title: "Use another video", onFiles: (f) => load(f[0]) });
  const layout = h("div", { class: "layout", hidden: true }, h("div", { class: "stage" }, video, info, result, change), panel);
  root.append(pick, layout, cliHint("file-kit video-compress rec.mov --screenshare -o rec.mp4"));

  async function load(f: File) {
    file = f;
    if (srcUrl) URL.revokeObjectURL(srcUrl);
    srcUrl = URL.createObjectURL(f);
    video.src = srcUrl;
    pick.hidden = true;
    layout.hidden = false;
    result.replaceChildren();
    status.clear();
    info.textContent = `${f.name} · ${formatBytes(f.size)}`;
    try {
      const input = new Input({ source: new BlobSource(f), formats: ALL_FORMATS });
      const track = await input.getPrimaryVideoTrack();
      const dur = await input.computeDuration();
      if (track) info.textContent = `${f.name} · ${track.displayWidth}×${track.displayHeight} · ${dur.toFixed(1)} s · ${formatBytes(f.size)}`;
      else status.error("No video track found in this file.");
    } catch {
      status.error("This browser can't read that video. Try MP4, MOV or WebM.");
    }
  }

  go.addEventListener("click", async () => {
    if (!file) return;
    go.disabled = true;
    cancel.hidden = false;
    bar.el.hidden = false;
    bar.set(0);
    result.replaceChildren();
    const t0 = performance.now();
    try {
      const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error("No video track found in this file.");
      const maxH = o.preset === "screen" ? SCREENSHARE.height : o.height ? +o.height : null;
      const fps = o.preset === "screen" ? SCREENSHARE.fps : o.fps ? +o.fps : undefined;
      const height = maxH && track.displayHeight > maxH ? maxH - (maxH % 2) : undefined;

      let fmt = o.fmt;
      let vcodec: "avc" | "vp9" = fmt === "mp4" ? "avc" : "vp9";
      if (!(await canEncodeVideo(vcodec))) {
        const alt = vcodec === "avc" ? "vp9" : "avc";
        if (!(await canEncodeVideo(alt))) throw new Error("This browser can't encode video. Try a recent Chrome, Edge or Safari.");
        vcodec = alt;
        fmt = alt === "avc" ? "mp4" : "webm";
        status.info(`This browser can't encode ${o.fmt.toUpperCase()}; making ${fmt.toUpperCase()} instead.`);
      }
      const acodec = fmt === "mp4" ? "aac" : "opus";
      const audioOk = o.audio && (await canEncodeAudio(acodec));
      const output = new Output({
        format: fmt === "mp4" ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat(),
        target: new BufferTarget(),
      });
      const start = o.start ? Math.max(0, +o.start) : undefined;
      const end = o.duration ? (start ?? 0) + Math.max(0.1, +o.duration) : undefined;
      conversion = await Conversion.init({
        input, output,
        video: { height, frameRate: fps, codec: vcodec, quality: QUALITY[o.quality], forceTranscode: true },
        audio: audioOk ? { codec: acodec, bitrate: 96_000 } : { discard: true },
        trim: start !== undefined || end !== undefined ? { start, end } : undefined,
      });
      if (!conversion.isValid) {
        const undecodable = conversion.discardedTracks.some((d) => d.reason === "undecodable_source_codec");
        throw new Error(undecodable
          ? `This browser can't decode this video's format (${(await track.getCodecParameterString()) ?? track.codec ?? "unknown codec"}). Try Chrome, Edge or Safari, or the CLI.`
          : `Can't convert this video: ${conversion.discardedTracks.map((d) => `${d.track.type} track ${d.reason.replace(/_/g, " ")}`).join(", ")}.`);
      }
      const droppedAudio = o.audio && conversion.discardedTracks.some((d) => d.track.type === "audio");
      conversion.onProgress = (p) => { bar.set(p); status.busy(`Compressing: ${Math.round(p * 100)}%`); };
      status.busy("Compressing");
      await conversion.execute();
      const buf = (output.target as BufferTarget).buffer!;
      const blob = new Blob([buf], { type: fmt === "mp4" ? "video/mp4" : "video/webm" });
      if (outUrl) URL.revokeObjectURL(outUrl);
      outUrl = URL.createObjectURL(blob);
      const name = `${stem(file.name)}-compressed.${fmt}`;
      const dl = h("button", { class: "btn primary" }, "Download");
      dl.addEventListener("click", () => download(blob, name));
      const pct = ((blob.size / file.size) * 100).toFixed(1);
      result.replaceChildren(
        h("div", { class: "file" },
          h("div", { class: "thumb" }, fmt.toUpperCase()),
          h("div", { class: "meta" }, h("div", { class: "name" }, name),
            h("div", { class: "sub" }, `${formatBytes(file.size)} → ${formatBytes(blob.size)} (${pct}%) · ${((performance.now() - t0) / 1000).toFixed(1)} s`)),
          dl),
        (o.audio && !audioOk) || droppedAudio ? notice("warn", "The soundtrack couldn't be encoded in this browser, so the result is silent.") : "",
      );
      video.src = outUrl;
      status.ok(blob.size < file.size ? `Saved ${formatBytes(file.size - blob.size)}` : "Done, but the result isn't smaller. Try a lower quality or height.");
    } catch (e) {
      const msg = errorMessage(e);
      if (/cancel/i.test(msg)) status.info("Cancelled");
      else status.error(msg);
    } finally {
      conversion = null;
      go.disabled = false;
      cancel.hidden = true;
      bar.el.hidden = true;
    }
  });

  if (initial[0]) load(initial[0]);
  return () => {
    conversion?.cancel();
    if (srcUrl) URL.revokeObjectURL(srcUrl);
    if (outUrl) URL.revokeObjectURL(outUrl);
  };
}
