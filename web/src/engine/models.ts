// Background-removal models, pinned to a commit and checked against a SHA-256.

export type ModelId = "ben2" | "isnet";

export interface ModelInfo {
  id: ModelId;
  label: string;
  summary: string;
  /** Downloaded in order and joined. */
  urls: string[];
  sha256: string;
  bytes: number;
  size: number;
  mean: [number, number, number];
  std: [number, number, number];
  sigmoid: boolean;
  webgpu: boolean;
}

const HF = "https://huggingface.co/onnx-community";

export const MODELS: Record<ModelId, ModelInfo> = {
  // BEN2 (MIT). On sample photos its masks are closer to the CLI's BiRefNet
  // than IS-Net's are, and cleaner. BiRefNet itself
  // can't run in a tab: its deformable convolutions compute int64 indices on
  // the CPU at full resolution, which overflows the 4 GB wasm heap.
  ben2: {
    id: "ben2",
    label: "Best quality",
    summary: "BEN2. Clean edges on hair, fur and busy backgrounds; uses your GPU.",
    urls: [`${HF}/BEN2-ONNX/resolve/c552aa82688edce09f0ac9d2e31ad53d9d629010/onnx/model_fp16.onnx`],
    sha256: "dfdc25f421f32a0d1268e0f2ff2153d340e8f1d52d3dd16f5dc33c1ce85cedf1",
    bytes: 219121675,
    size: 1024,
    mean: [0.485, 0.456, 0.406],
    std: [0.229, 0.224, 0.225],
    sigmoid: false,
    webgpu: true,
  },
  // IS-Net, 8-bit. Runs anywhere, on the CPU.
  isnet: {
    id: "isnet",
    label: "Fast",
    summary: "IS-Net. Quick and light; good on products, weaker on hair; works in every browser.",
    urls: [`${HF}/ISNet-ONNX/resolve/3fe6e3db3e32c69aadde61fe388ddb1a0574440c/onnx/model_uint8.onnx`],
    sha256: "bc5108fdc16b0ab3b4ccc70096b411f9309d208b008bca0f9ead3a4c43c90882",
    bytes: 44313990,
    size: 1024,
    mean: [0.5, 0.5, 0.5],
    std: [1, 1, 1],
    sigmoid: false,
    webgpu: false,
  },
};
