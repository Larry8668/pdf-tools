import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// Cross-origin isolation lets ONNX Runtime use several threads when WebGPU is
// missing. Every third-party fetch (jsDelivr, Hugging Face) sends CORS headers,
// so require-corp does not block anything. Production sets the same headers in
// public/_headers.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  server: { headers: isolation, fs: { allow: [".."] } },
  preview: { headers: isolation },
  worker: { format: "es" },
  resolve: {
    alias: {
      // The unbundled build loads its 29 MB wasm from ort.env.wasm.wasmPaths
      // (jsDelivr) instead of shipping it with the site: Cloudflare Pages caps
      // files at 25 MiB.
      "onnxruntime-web/webgpu": fileURLToPath(
        new URL("node_modules/onnxruntime-web/dist/ort.webgpu.min.mjs", import.meta.url)),
    },
  },
  optimizeDeps: {
    exclude: ["@jsquash/jpeg", "@jsquash/png", "@jsquash/webp", "@jsquash/avif",
              "@jsquash/oxipng", "@jsquash/resize", "onnxruntime-web"],
  },
  build: { target: "es2022", chunkSizeWarningLimit: 2000 },
});
