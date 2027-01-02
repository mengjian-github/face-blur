"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { UiStrings } from "../../lib/ui-strings";
import { detectFaces as detectFacesLocal, warmUp, type Box } from "../../lib/face-detect";
import { track } from "../../lib/shipsite-events";

// Local face blur editor. Everything — decoding, detection, masking, export —
// runs in the browser; no fetch sends photo data anywhere. Detection uses the
// browser's Shape Detection API when present and otherwise the bundled
// BlazeFace model (loaded on first use from /models/blazeface/).

type Mask = { x: number; y: number; w: number; h: number; manual?: boolean };
type Phase = "idle" | "working" | "success" | "error";

const MAX_INPUT_BYTES = 25 * 1024 * 1024;


let detectorPromise: Promise<{
  detect: (input: HTMLCanvasElement | HTMLImageElement) => Promise<Box[]>;
}> | null = null;

async function loadDetector(): Promise<{
  detect: (input: HTMLCanvasElement | HTMLImageElement) => Promise<Box[]>;
}> {
  const w = window as unknown as { FaceDetector?: new (o?: object) => { detect(i: HTMLCanvasElement): Promise<{ boundingBox: DOMRectReadOnly }[]> } };
  if (w.FaceDetector) {
    const fd = new w.FaceDetector({ fastMode: true, maxDetectedFaces: 24 });
    return {
      detect: async (input) => {
        const source = input instanceof HTMLCanvasElement ? input : input;
        const found = await fd.detect(source as HTMLCanvasElement);
        return found.map((f) => ({
          topLeft: [f.boundingBox.x, f.boundingBox.y] as [number, number],
          bottomRight: [f.boundingBox.x + f.boundingBox.width, f.boundingBox.y + f.boundingBox.height] as [number, number],
        }));
      },
    };
  }
  if (!detectorPromise) {
    // The bundled BlazeFace graph model, run directly through TF.js
    // (lib/face-detect.ts): the library's own load() would fall back to a
    // remote model URL and, worse, build its anchors for the wrong input
    // shape with this graph — surfacing as a bogus "photo too large" error.
    detectorPromise = Promise.resolve({
      detect: (input: HTMLImageElement | HTMLCanvasElement) => detectFacesLocal(input),
    });
  }
  return detectorPromise;
}

function padMask(m: Mask, iw: number, ih: number): Mask {
  // Expand automatic detections only. Hand-drawn rectangles are exact.
  const px = m.manual ? 0 : m.w * 0.18;
  const py = m.manual ? 0 : m.h * 0.3;
  const x = Math.max(0, Math.floor(m.x - px));
  const y = Math.max(0, Math.floor(m.y - py * 1.4));
  const right = Math.min(iw, Math.ceil(m.x + m.w + px));
  const bottom = Math.min(ih, Math.ceil(m.y + m.h + py));
  return { x, y, w: right - x, h: bottom - y, manual: m.manual };
}

// The comparison toggle and review frames affect the display canvas only.
function redacted(img: HTMLImageElement, masks: Mask[], strength: number) {
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas unavailable");
  ctx.drawImage(img, 0, 0);
  for (const { x, y, w, h } of masks) {
    const small = document.createElement("canvas");
    const cell = Math.max(3, Math.ceil(Math.max(w, h) / (strength * 4)));
    small.width = Math.max(1, Math.round(w / cell));
    small.height = Math.max(1, Math.round(h / cell));
    const inner = small.getContext("2d");
    if (!inner) throw new Error("mask unavailable");
    inner.imageSmoothingQuality = "high";
    inner.drawImage(canvas, x, y, w, h, 0, 0, small.width, small.height);
    ctx.clearRect(x, y, w, h);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(small, x, y, w, h);
  }
  return canvas;
}

export default function BlurTool({ ui }: { ui: UiStrings }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [progress, setProgress] = useState(0);
  const [masks, setMasks] = useState<Mask[]>([]);
  const [scanning, setScanning] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const [strength, setStrength] = useState(3);
  const [fileName, setFileName] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [exported, setExported] = useState("");
  const masked = useRef<HTMLCanvasElement | null>(null);
  const request = useRef(0);
  const maskRevision = useRef(0);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const displayRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragStart = useRef<{ x: number; y: number; id: number } | null>(null);
  const warmStarted = useRef(false);

  // TF.js and the model weights must never load on the first screen, so
  // nothing warms until the visitor actually uses the tool: the first click
  // on choose-file / sample starts the dynamic import() while they are still
  // picking a photo; a real detection awaits the same cached loads either way.
  const warmOnce = useCallback(() => {
    if (warmStarted.current) return;
    warmStarted.current = true;
    void warmUp();
  }, []);

  const detectFaces = useCallback(async (img: HTMLImageElement) => {
    // detect on a mid-size copy for speed, then map back to image coords
    const det = document.createElement("canvas");
    const fit = Math.min(1, 960 / Math.max(img.naturalWidth, img.naturalHeight));
    const dw = Math.max(1, Math.round(img.naturalWidth * fit));
    const dh = Math.max(1, Math.round(img.naturalHeight * fit));
    det.width = dw;
    det.height = dh;
    det.getContext("2d")?.drawImage(img, 0, 0, dw, dh);
    const detector = await loadDetector();
    const raw = await detector.detect(det);
    const k = img.naturalWidth / dw;
    const ky = img.naturalHeight / dh;
    const found: Mask[] = raw
      .map((f) => ({
        x: f.topLeft[0] * k,
        y: f.topLeft[1] * ky,
        w: (f.bottomRight[0] - f.topLeft[0]) * k,
        h: (f.bottomRight[1] - f.topLeft[1]) * ky,
      }))
      .filter((m) => m.w > 8 && m.h > 8);
    return found.map((m) => padMask(m, img.naturalWidth, img.naturalHeight))
      .filter((m) => m.w > 1 && m.h > 1);
  }, []);

  const runFile = useCallback(async (file: File | Blob, name: string) => {
    const id = ++request.current;
    dragStart.current = null;
    masked.current = null;
    imgRef.current = null;
    setError("");
    setScanning(true);
    setStatus(ui["tool.workingDetail"]);
    setPhase("working");
    setProgress(8);
    setMasks([]);
    setShowOriginal(false);
    setExported("");
    setFileName(name);
    try {
      if (file.size > MAX_INPUT_BYTES) {
        setError(ui["tool.errorSize"]);
        setPhase("error");
        setScanning(false);
        return;
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      const loaded = new Promise<void>((res, rej) => {
        img.onload = () => res();
        img.onerror = () => rej(new Error("decode"));
      });
      img.src = url;
      try { await loaded; } finally { URL.revokeObjectURL(url); }
      if (request.current !== id) return;
      imgRef.current = img;
      setProgress(100);
      setPhase("success");
      // A visitor can add or remove boxes while the local detector is working.
      // Merge with the live list in drawing order, never a snapshot from file load.
      // A stalled local model must not strand a manual edit. A late answer cannot change the export.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const found = await Promise.race([
        detectFaces(img).catch(() => null),
        new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), 12_000); }),
      ]).finally(() => clearTimeout(timer));
      if (request.current !== id) return;
      if (found?.length) {
        masked.current = null;
        setMasks(current => current.concat(found));
      }
      setStatus(found ? "" : ui["tool.drawHint"]);
      setScanning(false);
    } catch {
      if (request.current !== id) return;
      setError(ui["tool.errorDecode"]);
      setPhase("error");
      setScanning(false);
    }
  }, [detectFaces, ui]);

  const onFiles = useCallback((files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const ok = ["image/jpeg", "image/png", "image/webp"].includes(file.type);
    if (!ok) {
      request.current++;
      masked.current = null;
      setError(ui["tool.errorFormat"]);
      setPhase("error");
      return;
    }
    void runFile(file, file.name);
  }, [runFile, ui]);

  const onSample = useCallback(() => {
    const id = ++request.current;
    setPhase("working");
    setStatus(ui["tool.workingDetail"]);
    fetch("/images/sample-face.png")
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error("sample"))))
      .then((b) => { if (request.current === id) void runFile(b, "sample-photo.png"); })
      .catch(() => {
        if (request.current !== id) return;
        setError(ui["tool.errorDecode"]);
        setPhase("error");
      });
  }, [runFile, ui]);

  const canvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const img = imgRef.current;
    if (!img || !r.width || !r.height) return null;
    const fraction = (n: number) => Math.max(0, Math.min(1, n));
    return {
      x: fraction((e.clientX - r.left) / r.width) * img.naturalWidth,
      y: fraction((e.clientY - r.top) / r.height) * img.naturalHeight,
    };
  };
  const changeMasks = (updated: (current: Mask[]) => Mask[]) => {
    masked.current = null;
    maskRevision.current++;
    setMasks(updated);
    setShowOriginal(false);
    setExported("");
  };
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (phase !== "success" || dragStart.current || e.button !== 0) return;
    const point = canvasPoint(e);
    if (!point) return;
    dragStart.current = { ...point, id: e.pointerId };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture unavailable */ }
  };
  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const start = dragStart.current;
    if (phase !== "success" || !start || start.id !== e.pointerId) return;
    dragStart.current = null;
    const end = canvasPoint(e);
    const img = imgRef.current;
    if (!end || !img) return;
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const w = Math.abs(end.x - start.x);
    const h = Math.abs(end.y - start.y);
    if (w < 2 || h < 2) return;
    const drawn = padMask({ x, y, w, h, manual: true }, img.naturalWidth, img.naturalHeight);
    changeMasks(current => current.concat(drawn));
  };

  useEffect(() => {
    const img = imgRef.current;
    if (!img || phase !== "success" || !masks.length) {
      masked.current = null;
      return;
    }
    try {
      masked.current = redacted(img, masks, strength);
    } catch {
      masked.current = null;
      setError(ui["tool.errorMemory"]);
      setPhase("error");
    }
  }, [phase, masks, strength, ui]);

  useEffect(() => {
    const img = imgRef.current;
    const canvas = displayRef.current;
    if (!img || !canvas || phase !== "success") return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const fit = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
    canvas.width = Math.max(1, Math.round(img.naturalWidth * fit));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * fit));
    ctx.drawImage(showOriginal ? img : masked.current ?? img, 0, 0, canvas.width, canvas.height);
    if (!showOriginal) {
      ctx.scale(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight);
      ctx.strokeStyle = "#ffb01f";
      ctx.lineWidth = 2 / fit;
      for (const m of masks) ctx.strokeRect(m.x, m.y, m.w, m.h);
    }
  }, [phase, masks, strength, showOriginal]);

  const exportAs = async (mime: "image/png" | "image/jpeg") => {
    // A manual box can be drawn while detection is still pending.
    const image = imgRef.current;
    if (scanning || phase !== "success" || !image || !masks.length) return;
    const ticket = request.current;
    const revision = maskRevision.current;
    const isCurrent = () => request.current === ticket && maskRevision.current === revision && imgRef.current === image;
    try {
      const out = redacted(image, masks, strength);
      const ext = mime === "image/png" ? "png" : "jpg";
      const base = fileName.replace(/\.[^.]+$/, "") || "photo";
      setError("");
      const blob = await new Promise<Blob>((resolve, reject) => {
        out.toBlob((result) => {
          if (result) resolve(result);
          else reject(new Error("export encoding failed"));
        }, mime, mime === "image/jpeg" ? 0.92 : undefined);
      });
      // Ignore an encoding callback for a photo or selection that has changed.
      if (!isCurrent()) return;
      const link = document.createElement("a");
      const url = URL.createObjectURL(blob);
      try {
        link.href = url;
        link.download = base + "-face-blur-export." + ext;
        document.body.appendChild(link);
        link.click();
        link.remove();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }
      setExported(ui["tool.exported"]);
    } catch {
      if (!isCurrent()) return;
      // Keep the file, masks, last result and phase so retry in place works immediately.
      setError("Export could not finish. Your photo and masks are still here — check your browser's download permission and click download again.");
    }
  };

  return (
    <div
      className="tool-panel"
      data-capability="local-face-blur"
      data-operation="file-transform"
      data-state={phase === "working" ? "working" : phase === "success" ? "success" : phase === "error" ? "error" : "idle"}
      aria-busy={phase === "working"}
    >
      <div
        className={`tool-stage${dragOver ? " is-over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { e.preventDefault(); setDragOver(false); onFiles(e.dataTransfer.files); }}
      >
        {phase === "idle" || phase === "error" ? (
          <div className="drop-inner">
            <p className="drop-title">{ui["tool.dropTitle"]}</p>
            <p className="drop-hint">{ui["tool.dropHint"]}</p>
            <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
              <button type="button" className="ss-primary" data-jtbd-action="blur-faces-in-photo" onClick={() => { warmOnce(); fileInputRef.current?.click(); }}>
                {ui["tool.chooseFile"]}
              </button>
              <button type="button" className="ss-secondary" data-jtbd-action="blur-faces-in-sample-photo" onClick={() => { warmOnce(); onSample(); }}>
                {ui["tool.sample"]}
              </button>
            </div>
          </div>
        ) : (
          <canvas
            ref={displayRef}
            style={{ cursor: phase === "success" ? "crosshair" : "wait", touchAction: "none" }}
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
            onPointerCancel={() => { dragStart.current = null; }}
            data-tool-output={masks.length && !showOriginal && phase === "success" ? "true" : undefined}
            aria-label={fileName || "Photo being redacted"}
            role="img"
          />
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          style={{ display: "none" }}
          onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }}
          aria-hidden="true"
          tabIndex={-1}
        />
      </div>

      {phase === "working" && (
        <div data-jtbd-action="blur-faces-in-photo"><div className="progress-wrap" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={ui["tool.working"]}>
          <p className="progress-line">{status || ui["tool.working"]}</p>
          <div className="progress-track"><div className="progress-fill" style={{ width: `${progress}%` }} /></div>
        </div></div>
      )}

      {phase === "success" && (
        <>
          <div className="tool-bar">
            <span className="state-note ok" style={{ margin: 0 }} role="status">
              {scanning ? ui["tool.working"] : masks.length === 0 ? (status || ui["tool.noFaces"]) : `${formatFaces(ui, masks.length)} — ${ui["tool.facesFoundHint"]}`}
            </span>
            <span className="spacer" />
            <div className="segmented" role="group" aria-label={ui["tool.reviewTitle"]}>
              <button type="button" aria-pressed={showOriginal} onClick={() => { setShowOriginal(true); track("review_confirm", { faces: masks.length, manual: masks.filter(m => m.manual).length }); }}>{ui["tool.original"]}</button>
              <button type="button" aria-pressed={!showOriginal} onClick={() => setShowOriginal(false)}>{ui["tool.blurred"]}</button>
            </div>
            <div className="slider-row">
              <label htmlFor="fb-strength">{ui["tool.strength"]}</label>
              <input
                id="fb-strength"
                type="range"
                min={1}
                max={6}
                step={1}
                value={7 - strength}
                onChange={(e) => { maskRevision.current++; masked.current = null; setExported(""); setShowOriginal(false); setStrength(7 - Number(e.target.value)); }}
              />
              <output htmlFor="fb-strength">{7 - strength}</output>
            </div>
          </div>
          {masks.length > 0 && (
            <div className="tool-bar" style={{ flexWrap: "wrap" }}>
              {masks.map((mask, i) => (
                <button type="button" className="quiet-link" key={i} onClick={() => changeMasks(current => current.filter(item => item !== mask))}>
                  {ui["tool.deleteMask"]} {i + 1}
                </button>
              ))}
            </div>
          )}
          <div className="tool-bar">
            <button type="button" className="ss-primary" disabled={scanning || !masks.length} onClick={() => void exportAs("image/png")} data-shipsite-export="png">{ui["tool.exportPng"]}</button>
            <button type="button" className="ss-secondary" disabled={scanning || !masks.length} onClick={() => void exportAs("image/jpeg")} data-shipsite-export="jpg">{ui["tool.exportJpg"]}</button>
            <button type="button" className="quiet-link" onClick={() => { ++request.current; setScanning(false); masked.current = null; dragStart.current = null; setPhase("idle"); setMasks([]); setError(""); setStatus(""); setExported(""); imgRef.current = null; }}>
              {ui["tool.startOver"]}
            </button>
            <span className="spacer" />
            <span className="state-note ok" style={{ margin: 0 }}>{exported}</span>
          </div>
          <p className="state-note">{ui["tool.drawHint"]} {ui["tool.exportHint"]}</p>
        </>
      )}

      {(phase === "error" || error) && <p className="state-note error" role="alert">{error}</p>}
      <p className="state-note" style={{ color: "var(--text-muted)", fontWeight: 400 }}>{ui["tool.privacyLine"]}</p>
    </div>
  );
}

function formatFaces(ui: UiStrings, n: number): string {
  const template = ui["tool.facesFound"];
  if (n === 0) return "No faces found";
  const one = template.match(/one \{([^}]*)\}/)?.[1] ?? "1 face covered";
  const other = template.match(/other \{([^}]*)\}/)?.[1] ?? "# faces covered";
  return n === 1 ? one : other.replace("#", String(n));
}
