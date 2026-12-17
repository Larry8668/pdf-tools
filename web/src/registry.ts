// Every tool on the site. Pages are loaded on demand to keep the home page light.

export type Group = "images" | "pdf" | "video";

export interface ToolPage {
  mount(root: HTMLElement, files: File[]): (() => void) | void;
}

export interface Tool {
  path: string;
  group: Group;
  title: string;
  short: string;
  intro: string;
  icon: string;
  /** Files this tool takes, for the "drop any file" suggestions on the home page. */
  accepts: (f: File) => boolean;
  featured?: boolean;
  load: () => Promise<ToolPage>;
}

const i = (d: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

export const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
export const isImage = (f: File) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|bmp|tiff?|avif)$/i.test(f.name);
export const isVideo = (f: File) => f.type.startsWith("video/") || /\.(mp4|mov|m4v|mkv|webm|avi|mpe?g)$/i.test(f.name);

export const TOOLS: Tool[] = [
  {
    path: "/remove-background", group: "images", featured: true,
    title: "Remove background",
    short: "Cut out the subject of any photo in seconds. Transparent PNG, solid colour or tight crop.",
    intro: "Cut the subject out of a photo. The AI model runs on your device, so your photos stay private.",
    icon: i('<path d="M4 20 20 4"/><circle cx="9" cy="8" r="3"/><path d="M3 21c1-3.5 3.5-5.5 6-5.5 1.6 0 3 .6 4.2 1.7"/><path d="M15 14h6v6h-6z" stroke-dasharray="2 2"/>'),
    accepts: isImage,
    load: () => import("./tools/removeBg"),
  },
  {
    path: "/compress-image", group: "images",
    title: "Compress image",
    short: "Shrink photos with MozJPEG, WebP or AVIF, and cap their size.",
    intro: "Make images smaller. Pick a format and quality, and optionally a maximum width or height.",
    icon: i('<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m9 9 6 6M15 9v6H9"/>'),
    accepts: isImage,
    load: () => import("./tools/compressImage"),
  },
  {
    path: "/square-image", group: "images",
    title: "Pad to square",
    short: "Fit an image on a square canvas, for avatars and upload limits.",
    intro: "Put an image on a square canvas without cropping it, optionally at a fixed size.",
    icon: i('<rect x="3" y="3" width="18" height="18" rx="2"/><rect x="7" y="8" width="10" height="8" rx="1"/>'),
    accepts: isImage,
    load: () => import("./tools/squareImage"),
  },
  {
    path: "/merge-pdf", group: "pdf",
    title: "Merge PDFs",
    short: "Combine PDFs and images into one PDF, in any order.",
    intro: "Combine PDFs and images into a single PDF. Drag to reorder. Turn a single image into a PDF the same way.",
    icon: i('<path d="M8 3h7l4 4v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M4 7v12a2 2 0 0 0 2 2h9"/><path d="M10 11h5M12.5 8.5v5"/>'),
    accepts: (f) => isPdf(f) || isImage(f),
    load: () => import("./tools/mergePdf"),
  },
  {
    path: "/compress-pdf", group: "pdf",
    title: "Compress PDF",
    short: "Shrink a PDF by recompressing its images, to a target size.",
    intro: "Make a PDF smaller by recompressing its images. Aim for a size, or set the image quality yourself.",
    icon: i('<path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M14 3v5h5"/><path d="m9.5 12 2.5 2.5 2.5-2.5M12 9.5v5M9 18h6"/>'),
    accepts: isPdf,
    load: () => import("./tools/compressPdf"),
  },
  {
    path: "/edit-pdf-text", group: "pdf",
    title: "Edit PDF text",
    short: "Fix a typo or a name in place, in the same font and position.",
    intro: "Replace text in a PDF, such as a misspelled name, without the original document. The new text keeps the font, size, colour and position, and the rest of the line moves to fit.",
    icon: i('<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="m13.5 6.5 4 4"/>'),
    accepts: isPdf,
    load: () => import("./tools/editText"),
  },
  {
    path: "/redact-pdf", group: "pdf",
    title: "Redact text",
    short: "Permanently remove names, numbers or any searchable text.",
    intro: "Remove text such as names or account numbers from a PDF. Matching text is deleted from the file, not just covered.",
    icon: i('<path d="M4 6h16M4 12h6M14 12h6M4 18h9"/><rect x="9" y="10" width="6" height="4" rx="1" fill="currentColor"/>'),
    accepts: isPdf,
    load: () => import("./tools/redactText"),
  },
  {
    path: "/redact-pdf-area", group: "pdf",
    title: "Redact area",
    short: "Draw boxes to black out signatures, photos or any region.",
    intro: "Draw rectangles over anything you want gone, such as a signature, photo or stamp. Text, images and drawings under them are removed from the file.",
    icon: i('<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="7" y="9" width="10" height="6" rx="1" fill="currentColor"/>'),
    accepts: isPdf,
    load: () => import("./tools/redactArea"),
  },
  {
    path: "/remove-pdf-pages", group: "pdf",
    title: "Remove pages",
    short: "Click the pages to drop, or type ranges like 1,3,5-7.",
    intro: "Drop pages from a PDF. Click pages to remove them, or type page ranges.",
    icon: i('<path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M14 3v5h5"/><path d="m9.5 12.5 5 5M14.5 12.5l-5 5"/>'),
    accepts: isPdf,
    load: () => import("./tools/removePages"),
  },
  {
    path: "/pdf-to-image", group: "pdf",
    title: "PDF to images",
    short: "Save pages as sharp PNGs, optionally with a pixel grid.",
    intro: "Render PDF pages to PNG images at the resolution you choose.",
    icon: i('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>'),
    accepts: isPdf,
    load: () => import("./tools/pdfToImage"),
  },
  {
    path: "/compress-video", group: "video",
    title: "Compress video",
    short: "Shrink videos and screen recordings with your device's hardware encoder.",
    intro: "Make a video smaller. Uses your device's video encoder, so it is fast and nothing is uploaded.",
    icon: i('<rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3"/>'),
    accepts: isVideo,
    load: () => import("./tools/compressVideo"),
  },
];

export const GROUPS: { id: Group; title: string; blurb: string; color: string }[] = [
  { id: "images", title: "Images", blurb: "Cut-outs, compression and resizing", color: "var(--cat-images)" },
  { id: "pdf", title: "PDF", blurb: "Merge, shrink, fix and redact documents", color: "var(--cat-pdf)" },
  { id: "video", title: "Video", blurb: "Smaller files for sharing", color: "var(--cat-video)" },
];

export const groupOf = (t: Tool) => GROUPS.find((g) => g.id === t.group)!;
