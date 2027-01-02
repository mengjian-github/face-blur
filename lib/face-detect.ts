// Local BlazeFace inference on the bundled graph model (public/models/blazeface/).
//
// The @tensorflow-models/blazeface package's own `load()` builds its anchors for a
// 128x128 input, which no graph model with a -1 (dynamic) input batch expects: the
// bundled model takes any 128x128x3 image and returns [1,896,17]. So we run the
// graph ourselves and decode with the library's own algorithm (generateAnchors /
// decodeBounds, Apache-2.0, @tensorflow-models/blazeface) sized to the model's real
// input. Nothing here reaches the network: the model and weights are same-origin.
//
// Output layout per anchor (17 values): [score, x, y, w, h, 6 landmarks x/y, ...],
// decoded exactly as the library does:
//   centers = raw[1:3] + anchor   (anchor in input pixels)
//   size    = raw[3:5]
//   start   = center - size/2 , end = center + size/2   (input pixels)
// Then mapped to image pixels by their horizontal and vertical scales.
// TF.js is a heavy dependency (hundreds of KB of JS), so it must not ship in
// the first-screen bundle: the runtime module below is loaded through a
// dynamic import() the first time a visitor actually runs the tool. The
// type-only import keeps the tf.* annotations without any runtime import.
import type * as tf from "@tensorflow/tfjs";

const MODEL_URL = "/models/blazeface/model.json";
const INPUT_SIZE = 128;
const NUM_ANCHORS = 896;
const SCORE_THRESHOLD = 0.7;

const ANCHORS_CONFIG = { strides: [8, 16], anchors: [2, 6] } as const;

export type Box = { topLeft: [number, number]; bottomRight: [number, number] };

function generateAnchors(width: number, height: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < ANCHORS_CONFIG.strides.length; i++) {
    const stride = ANCHORS_CONFIG.strides[i];
    const rows = Math.floor((height + stride - 1) / stride);
    const cols = Math.floor((width + stride - 1) / stride);
    const perCell = ANCHORS_CONFIG.anchors[i];
    for (let gy = 0; gy < rows; gy++) {
      const ay = stride * (gy + 0.5);
      for (let gx = 0; gx < cols; gx++) {
        const ax = stride * (gx + 0.5);
        for (let n = 0; n < perCell; n++) out.push([ax, ay]);
      }
    }
  }
  return out;
}

const anchors = generateAnchors(INPUT_SIZE, INPUT_SIZE);

let tfPromise: Promise<typeof import("@tensorflow/tfjs")> | null = null;

/** Dynamic import() of TF.js — first resolved only when the tool runs. */
function loadTf(): Promise<typeof import("@tensorflow/tfjs")> {
  if (!tfPromise) {
    tfPromise = import("@tensorflow/tfjs").catch((error) => {
      tfPromise = null;
      throw error;
    });
  }
  return tfPromise;
}

let modelPromise: Promise<tf.GraphModel> | null = null;

async function loadModel(): Promise<tf.GraphModel> {
  if (!modelPromise) {
    modelPromise = loadTf()
      .then((tfjs) => tfjs.loadGraphModel(MODEL_URL))
      .catch((error) => {
        modelPromise = null;
        throw error;
      });
  }
  return modelPromise;
}

/** Load the model and run one tiny inference so the first real detection is fast. */
export async function warmUp(): Promise<void> {
  try {
    const tfjs = await loadTf();
    const model = await loadModel();
    const warm = tfjs.zeros([1, INPUT_SIZE, INPUT_SIZE, 3]);
    try {
      const out = model.predict(warm) as tf.Tensor;
      await out.data();
      out.dispose();
    } finally {
      warm.dispose();
    }
  } catch {
    // A failed warm-up must not break detection; loadModel resets itself.
  }
}

/** Detect faces in an image element. Returns boxes in image pixels. */
export async function detectFaces(img: HTMLImageElement | HTMLCanvasElement): Promise<Box[]> {
  // The first dynamic import() of TF.js resolves here, i.e. only when a
  // visitor actually runs detection — never as part of the first screen.
  const tfjs = await loadTf();
  const model = await loadModel();
  const out = await tfjs.tidy(() => {
    const t = tfjs.browser.fromPixels(img).toFloat();
    const resized = tfjs.image.resizeBilinear(t, [INPUT_SIZE, INPUT_SIZE]);
    const norm = tfjs.mul(tfjs.sub(tfjs.div(resized, 255), 0.5), 2);
    const batched = norm.expandDims(0);
    const pred = model.predict(batched) as tf.Tensor;
    const flat = tfjs.squeeze(pred, [0]) as tf.Tensor2D; // [896, 17]
    const n = Math.min(NUM_ANCHORS, flat.shape[0]);
    const scores = tfjs.sigmoid(flat.slice([0, 0], [n, 1])); // [n,1]
    return { flat, scores } as const;
  });
  const flat = out.flat as tf.Tensor2D;
  const scores = out.scores as tf.Tensor;
  const width = img instanceof HTMLCanvasElement ? img.width : img.naturalWidth;
  const height = img instanceof HTMLCanvasElement ? img.height : img.naturalHeight;
  const candidates: Array<{ box: Box; score: number }> = [];
  try {
    const [data, confidence] = await Promise.all([flat.data(), scores.data()]);
    const sx = width / INPUT_SIZE;
    const sy = height / INPUT_SIZE;
    for (let i = 0; i < Math.min(confidence.length, anchors.length); i++) {
      if (!(confidence[i] >= SCORE_THRESHOLD)) continue;
      const start = i * 17;
      const cx = data[start + 1] + anchors[i][0];
      const cy = data[start + 2] + anchors[i][1];
      const w = data[start + 3];
      const h = data[start + 4];
      const x0 = Math.max(0, (cx - w / 2) * sx);
      const y0 = Math.max(0, (cy - h / 2) * sy);
      const x1 = Math.min(width, (cx + w / 2) * sx);
      const y1 = Math.min(height, (cy + h / 2) * sy);
      if (x1 - x0 > 8 && y1 - y0 > 8) {
        candidates.push({ box: { topLeft: [x0, y0], bottomRight: [x1, y1] }, score: confidence[i] });
      }
    }
  } finally {
    tfjs.dispose([flat, scores]);
  }
  // Adjacent anchors often describe the same face.
  const boxes: Box[] = [];
  for (const { box } of candidates.sort((a, b) => b.score - a.score)) {
    const { topLeft: [x, y], bottomRight: [r, b] } = box;
    const duplicate = boxes.some(({ topLeft: [l, t], bottomRight: [u, v] }) => {
      const area = Math.max(0, Math.min(r, u) - Math.max(x, l)) * Math.max(0, Math.min(b, v) - Math.max(y, t));
      return area > 0.45 * ((r - x) * (b - y) + (u - l) * (v - t) - area);
    });
    if (!duplicate) boxes.push(box);
  }
  return boxes;
}
