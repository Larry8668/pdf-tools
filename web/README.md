# File Kit website

The browser version of File Kit, served at [filekit.leharaditya.com](https://filekit.leharaditya.com). It is a static site: every tool runs in the visitor's tab and no file is ever uploaded.

## How each tool runs

| Tools | Engine |
| --- | --- |
| Merge, compress, edit text, redact, redact area, remove pages, PDF to images | This repository's `file_kit` Python package, run by [Pyodide](https://pyodide.org) with PyMuPDF in a Web Worker ([`src/engine/py.worker.ts`](src/engine/py.worker.ts), [`bridge.py`](src/engine/bridge.py)). The site imports `../file_kit/*.py` at build time, so a fix in the CLI ships to the site too. |
| Remove background | [ONNX Runtime Web](https://onnxruntime.ai): BEN2 on WebGPU ("Best quality"), or IS-Net on the CPU ("Fast", every browser). The edge refinement is a port of `estimate_foreground` from `file_kit/remove_bg.py` ([`src/engine/bg.worker.ts`](src/engine/bg.worker.ts)). |
| Compress image, pad to square | MozJPEG, WebP, AVIF and OxiPNG compiled to WebAssembly ([jSquash](https://github.com/jamsinclair/jSquash)). TIFF and other formats browsers can't read go through Pillow in Pyodide. |
| Compress video | WebCodecs, with the device's hardware encoder, via [Mediabunny](https://mediabunny.dev). |

Large downloads are fetched only when a tool needs them, then cached by the browser:

- Pyodide and PyMuPDF (about 30 MB) and ONNX Runtime's wasm come from jsDelivr, pinned to exact versions. ONNX Runtime's wasm is 29 MB, over Cloudflare Pages' 25 MiB file limit.
- Models come from Hugging Face, pinned to a commit and checked against a SHA-256 before use: BEN2 fp16 (219 MB) and IS-Net uint8 (44 MB).

The CLI's BiRefNet can't run in a browser tab. Its deformable convolutions compute int64 indices that WebGPU can't run, so they fall back to the CPU at full resolution and exhaust the 4 GB wasm heap. On sample photos BEN2's masks are closer to BiRefNet's than IS-Net's are, without IS-Net's background specks.

## Develop

```bash
cd web
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check and build into dist/
npm run preview    # serve dist/ with the production headers
```

`public/_headers` sets cross-origin isolation (COOP/COEP), so ONNX Runtime can use threads when there is no WebGPU. Every cross-origin fetch the site makes sends CORS headers, so nothing is blocked.

## Deploy

The site is a Cloudflare Pages project named `file-kit`:

```bash
cd web
npm run deploy     # build, then wrangler pages deploy dist
```

The custom domain `filekit.leharaditya.com` is attached to the project and needs a DNS record at the domain's DNS host: a `CNAME` from `filekit` to `file-kit-gfe.pages.dev` (the project's Pages address; `file-kit.pages.dev` was taken).

Back to the [README](../README.md).
