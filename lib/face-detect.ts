// Local BlazeFace inference on the bundled graph model (public/models/blazeface/).
//
// The @tensorflow-models/blazeface package's own `load()` builds its anchors for a
// 128x128 input, which no graph model with a -1 (dynamic) input batch expects: the
// bundled model takes any 128x128x3 image and returns [1,897,17]. So we run the
// graph ourselves and decode with the library's own algorithm (generateAnchors /
// decodeBounds, Apache-2.0, @tensorflow-models/blazeface) sized to the model's real
// input. Nothing here reaches the network: the model and weights are same-origin.
//
// Output layout per anchor (17 values): [score, y, x, h, w, 6 landmarks x/y, ...],
// decoded exactly as the library does:
//   centers = raw[1:3] + anchor   (anchor in input pixels)
//   size    = raw[3:5]
//   start   = center - size/2 , end = center + size/2   (input pixels)
// Then mapped to image pixels by k = imageWidth / 128.
import * as tf from "@tensorflow/tfjs";

const MODEL_URL = "/models/blazeface/model.json";
const INPUT_SIZE = 128;
const NUM_ANCHORS = 897;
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

let modelPromise: Promise<tf.GraphModel> | null = null;

function loadModel(): Promise<tf.GraphModel> {
  if (!modelPromise) {
    modelPromise = tf.loadGraphModel(MODEL_URL);
  }
  return modelPromise;
}

/** Detect faces in an image element. Returns boxes in image pixels. */
export async function detectFaces(img: HTMLImageElement): Promise<Box[]> {
  const model = await loadModel();
  const out = await tf.tidy(() => {
    const t = tf.browser.fromPixels(img).toFloat();
    const resized = tf.image.resizeBilinear(t, [INPUT_SIZE, INPUT_SIZE]);
    const norm = tf.mul(tf.sub(tf.div(resized, 255), 0.5), 2);
    const batched = norm.expandDims(0);
    const pred = model.predict(batched) as tf.Tensor;
    const flat = tf.squeeze(pred, [0]) as tf.Tensor2D; // [897, 17]
    const n = Math.min(NUM_ANCHORS, flat.shape[0]);
    const scores = tf.sigmoid(flat.slice([0, 0], [n, 1])); // [n,1]
    return { flat, scores } as const;
  });
  const flat = out.flat as tf.Tensor2D;
  const scores = out.scores as tf.Tensor;
  const data = await flat.data();
  const scoreData = await scores.data();
  const k = img.naturalWidth / INPUT_SIZE;
  const boxes: Box[] = [];
  for (let i = 0; i < scoreData.length; i++) {
    if (scoreData[i] < SCORE_THRESHOLD) continue;
    const o = i * 17;
    const cy = data[o + 1] + anchors[i][1];
    const cx = data[o + 2] + anchors[i][0];
    const h = data[o + 3];
    const w = data[o + 4];
    const x0 = (cx - w / 2) * k;
    const y0 = (cy - h / 2) * k;
    const x1 = (cx + w / 2) * k;
    const y1 = (cy + h / 2) * k;
    if (x1 - x0 > 8 && y1 - y0 > 8) {
      boxes.push({
        topLeft: [Math.max(0, x0), Math.max(0, y0)],
        bottomRight: [Math.min(img.naturalWidth, x1), Math.min(img.naturalHeight, y1)],
      });
    }
  }
  tf.dispose([flat, scores]);
  return boxes;
}
