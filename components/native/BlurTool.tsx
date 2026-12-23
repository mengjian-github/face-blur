"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { UiStrings } from "../../lib/ui-strings";
import { detectFaces as detectFacesLocal, type Box } from "../../lib/face-detect";

// Local face blur editor. Everything — decoding, detection, masking, export —
// runs in the browser; no fetch sends photo data anywhere. Detection uses the
// browser's Shape Detection API when present and otherwise the bundled
// BlazeFace model (loaded on first use from /models/blazeface/).

type Mask = { x: number; y: number; w: number; h: number; manual?: boolean };
type Phase = "idle" | "working" | "success" | "error";

const MAX_INPUT_BYTES = 25 * 1024 * 1024;
const MAX_DIM = 4096;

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
      detect: (input: HTMLImageElement | HTMLCanvasElement) => detectFacesLocal(input as HTMLImageElement),
    });
  }
  return detectorPromise;
}

function padMask(m: Mask, iw: number, ih: number): Mask {
  const px = m.w * 0.18;
  const py = m.h * 0.3;
  const x = Math.max(0, m.x - px);
  const y = Math.max(0, m.y - py * 1.4);
  return {
    x,
    y,
    w: Math.min(iw - x, m.w + px * 2),
    h: Math.min(ih - y, m.h + py * 2.4),
    manual: m.manual,
  };
}

export default function BlurTool({ ui }: { ui: UiStrings }) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [progress, setProgress] = useState(0);
  const [masks, setMasks] = useState<Mask[]>([]);
  const [showOriginal, setShowOriginal] = useState(false);
  const [strength, setStrength] = useState(3);
  const [fileName, setFileName] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [exported, setExported] = useState("");
  // Result artifact: a PNG blob URL of the current blurred render, produced
  // in the browser so the result surface can be downloaded directly.
  const [resultUrl, setResultUrl] = useState("");
  const [resultBytes, setResultBytes] = useState(0);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const displayRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);

  const strengthRef = useRef(strength);
  strengthRef.current = strength;
  const masksRef = useRef(masks);
  masksRef.current = masks;
  const showOriginalRef = useRef(showOriginal);
  showOriginalRef.current = showOriginal;

  const scale = useRef(1); // display px per image px

  const redraw = useCallback(() => {
    const img = imgRef.current;
    const canvas = displayRef.current;
    if (!img || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    if (!showOriginalRef.current) {
      const k = 6 / strengthRef.current; // downscale factor: higher strength = smaller
      for (const raw of masksRef.current) {
        const m = padMask(raw, img.naturalWidth, img.naturalHeight);
        const s = Math.max(2, Math.round(Math.max(m.w, m.h) * k / 24) * 1) || 8;
        const tmp = document.createElement("canvas");
        const tw = Math.max(1, Math.round(m.w / s));
        const th = Math.max(1, Math.round(m.h / s));
        tmp.width = tw;
        tmp.height = th;
        const tctx = tmp.getContext("2d");
        if (!tctx) continue;
        tctx.drawImage(img, m.x, m.y, m.w, m.h, 0, 0, tw, th);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(tmp, m.x, m.y, m.w, m.h);
      }
    }
    // amber review frames
    for (const m of masksRef.current) {
      ctx.strokeStyle = "#ffb01f";
      ctx.lineWidth = Math.max(2, 2 * scale.current);
      ctx.strokeRect(m.x * scale.current, m.y * scale.current, m.w * scale.current, m.h * scale.current);
    }
  }, []);

  const setDisplayImage = useCallback((img: HTMLImageElement) => {
    imgRef.current = img;
    const canvas = displayRef.current;
    if (!canvas) return;
    const availW = Math.min(wrapRef.current?.clientWidth ?? 900, 1100);
    const fit = Math.min(1, availW / img.naturalWidth);
    scale.current = fit;
    canvas.width = Math.round(img.naturalWidth * fit);
    canvas.height = Math.round(img.naturalHeight * fit);
    redraw();
  }, [redraw]);

  // Build the downloadable PNG artifact for the current blurred render while
  // the success surface is shown; revoke the previous blob URL first.
  useEffect(() => {
    if (phase !== "success") {
      if (resultUrl) {
        URL.revokeObjectURL(resultUrl);
        setResultUrl("");
        setResultBytes(0);
      }
      return;
    }
    const canvas = displayRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !canvas.width || !canvas.height) return;
    let created = "";
    let cancelled = false;
    try {
      canvas.toBlob(
        (blob) => {
          if (cancelled || !blob) return;
          created = URL.createObjectURL(blob);
          setResultUrl((prev) => {
            if (prev && prev !== created) URL.revokeObjectURL(prev);
            return created;
          });
          setResultBytes(blob.size);
        },
        "image/png",
      );
    } catch {
      /* no artifact: the toolbar export buttons still work */
    }
    // Only unmount-time cleanup runs here: revoking the previous URL inside
    // setResultUrl above already prevents leaks between renders, and a
    // resultUrl dep would re-run this effect (and re-revoke) forever.
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [phase, masks, strength, showOriginal, redraw]);

  const detectFaces = useCallback(async (img: HTMLImageElement) => {
    // detect on a mid-size copy for speed, then map back to image coords
    const det = document.createElement("canvas");
    const dw = Math.min(img.naturalWidth, 720);
    const dh = Math.round((img.naturalHeight / img.naturalWidth) * dw);
    det.width = dw;
    det.height = dh;
    det.getContext("2d")?.drawImage(img, 0, 0, dw, dh);
    const detector = await loadDetector();
    const raw = await detector.detect(det);
    const k = img.naturalWidth / dw;
    const found: Mask[] = raw
      .map((f) => ({
        x: f.topLeft[0] * k,
        y: f.topLeft[1] * k,
        w: (f.bottomRight[0] - f.topLeft[0]) * k,
        h: (f.bottomRight[1] - f.topLeft[1]) * k,
      }))
      .filter((m) => m.w > 8 && m.h > 8);
    setMasks(found.map((m) => padMask(m, img.naturalWidth, img.naturalHeight)));
    return found.length;
  }, []);

  const runFile = useCallback(async (file: File | Blob, name: string) => {
    setError("");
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
        return;
      }
      const url = URL.createObjectURL(file);
      const img = new Image();
      const loaded = new Promise<void>((res, rej) => {
        img.onload = () => res();
        img.onerror = () => rej(new Error("decode"));
      });
      img.src = url;
      await loaded;
      URL.revokeObjectURL(url);
      setProgress(30);
      setDisplayImage(img);
      setProgress(55);
      let count = 0;
      try {
        count = await detectFaces(img);
      } catch (err) {
        if ((err as Error)?.message !== "decode") {
          setError(ui["tool.errorMemory"]);
          setPhase("error");
          return;
        }
        throw err;
      }
      setProgress(100);
      setPhase("success");
      setStatus(formatFaces(ui, count));
    } catch {
      setError(ui["tool.errorDecode"]);
      setPhase("error");
    }
  }, [detectFaces, setDisplayImage, ui]);

  const onFiles = useCallback((files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const ok = ["image/jpeg", "image/png", "image/webp"].includes(file.type);
    if (!ok) {
      setError(ui["tool.errorFormat"]);
      setPhase("error");
      return;
    }
    void runFile(file, file.name);
  }, [runFile, ui]);

  const onSample = useCallback(() => {
    setPhase("working");
    setStatus(ui["tool.workingDetail"]);
    fetch("/images/sample-face.png")
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error("sample"))))
      .then((b) => void runFile(b, "sample-photo.png"))
      .catch(() => {
        setError(ui["tool.errorDecode"]);
        setPhase("error");
      });
  }, [runFile, ui]);

  // manual mask: drag a box on the canvas
  const canvasPoint = (e: { clientX: number; clientY: number }) => {
    const canvas = displayRef.current;
    if (!canvas) return null;
    const r = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) / scale.current,
      y: ((e.clientY - r.top) / r.height) / scale.current,
    };
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (phase !== "success") return;
    const p = canvasPoint(e);
    if (p) dragStart.current = p;
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (phase !== "success" || !dragStart.current) return;
    const p = canvasPoint(e);
    const a = dragStart.current;
    dragStart.current = null;
    if (!p) return;
    const img = imgRef.current;
    if (!img) return;
    const x = Math.min(a.x, p.x);
    const y = Math.min(a.y, p.y);
    const w = Math.abs(p.x - a.x);
    const h = Math.abs(p.y - a.y);
    if (w < 0.01 || h < 0.01) return;
    setMasks((ms) => [...ms, padMask({ x, y, w, h, manual: true }, img.naturalWidth, img.naturalHeight)]);
  };

  const removeMask = (i: number) => setMasks((ms) => ms.filter((_, j) => j !== i));

  const exportAs = useCallback(async (mime: "image/png" | "image/jpeg") => {
    const img = imgRef.current;
    if (!img) return;
    const out = document.createElement("canvas");
    let w = img.naturalWidth;
    let h = img.naturalHeight;
    const shrink = Math.max(w, h) / MAX_DIM;
    if (shrink > 1) { w = Math.round(w / shrink); h = Math.round(h / shrink); }
    out.width = w;
    out.height = h;
    const ctx = out.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, w, h);
    if (!showOriginal) {
      const k = 6 / strengthRef.current;
      for (const raw of masksRef.current) {
        const m = padMask(raw, img.naturalWidth, img.naturalHeight);
        const s = Math.max(2, Math.max(m.w, m.h) * k / 24);
        const tmp = document.createElement("canvas");
        tmp.width = Math.max(1, Math.round((m.w / shrink) / s));
        tmp.height = Math.max(1, Math.round((m.h / shrink) / s));
        tmp.getContext("2d")?.drawImage(img, m.x, m.y, m.w, m.h, 0, 0, tmp.width, tmp.height);
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(tmp, m.x / shrink, m.y / shrink, m.w / shrink, m.h / shrink);
      }
    }
    const ext = mime === "image/png" ? "png" : "jpg";
    const base = fileName.replace(/\.[^.]+$/, "") || "photo";
    out.toBlob(
      (blob) => {
        if (!blob) return;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${base}-face-blur-export.${ext}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        setExported(ui["tool.exported"]);
      },
      mime,
      mime === "image/jpeg" ? 0.92 : undefined,
    );
  }, [fileName, showOriginal, ui]);

  useEffect(() => { if (phase === "success") redraw(); }, [masks, showOriginal, strength, phase, redraw]);

  // Build the downloadable PNG artifact for the current render. Runs whenever
  // the phase, the masks, the strength or the original/blurred toggle change;
  // the previous blob URL is revoked so nothing leaks between renders.
  const resultImgRef = useRef(imgRef.current);
  const resultMasksRef = useRef<number[]>([]);
  useEffect(() => {
    let live = true;
    let url = "";
    if (phase !== "success") {
      setResultUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return "";
      });
      setResultBytes(0);
      resultImgRef.current = null;
      resultMasksRef.current = [];
      return;
    }
    const canvas = displayRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    resultImgRef.current = imgRef.current;
    resultMasksRef.current = masks.map((m, i) => [m.x, m.y, m.w, m.h, i].flatMap((v) => [v]));
    const run = () => {
      if (!live) return;
      canvas.toBlob((blob) => {
        if (!live || !blob) return;
        url = URL.createObjectURL(blob);
        setResultUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
        setResultBytes(blob.size);
      }, "image/png");
    };
    // Paint after the committed frame so the canvas holds the current state.
    const raf = requestAnimationFrame(() => requestAnimationFrame(run));
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      if (url) URL.revokeObjectURL(url);
      setResultUrl((prev) => {
        if (prev && prev !== url) URL.revokeObjectURL(prev);
        return prev === url ? "" : prev;
      });
      setResultBytes(0);
    };
  }, [phase, masks, strength, showOriginal, redraw]);

  const startReady = phase === "idle" || phase === "error";

  return (
    <div
      className="tool-panel"
      data-capability="local-face-blur"
      data-operation="file-transform"
      data-state={phase === "working" ? "working" : phase === "success" ? "success" : phase === "error" ? "error" : "idle"}
      aria-busy={phase === "working"}
    >
      <div
        ref={wrapRef}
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
              <button type="button" className="ss-primary" onClick={() => fileInputRef.current?.click()}>
                {ui["tool.chooseFile"]}
              </button>
              <button type="button" className="ss-secondary" onClick={onSample}>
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
        <div className="progress-wrap" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={ui["tool.working"]}>
          <p className="progress-line">{status || ui["tool.working"]}</p>
          <div className="progress-track"><div className="progress-fill" style={{ width: `${progress}%` }} /></div>
        </div>
      )}

      {phase === "success" && (
        <>
          <div className="tool-bar">
            <span className="state-note ok" style={{ margin: 0 }} role="status">
              {masks.length === 0 ? ui["tool.noFaces"] : `${formatFaces(ui, masks.length)} — ${ui["tool.facesFoundHint"]}`}
            </span>
            <span className="spacer" />
            <div className="segmented" role="group" aria-label={ui["tool.reviewTitle"]}>
              <button type="button" aria-pressed={showOriginal} onClick={() => setShowOriginal(true)}>{ui["tool.original"]}</button>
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
                onChange={(e) => setStrength(7 - Number(e.target.value))}
              />
              <output htmlFor="fb-strength">{7 - strength}</output>
            </div>
          </div>
          <div className="tool-bar">
            <button type="button" className="ss-primary" onClick={() => void exportAs("image/png")}>{ui["tool.exportPng"]}</button>
            <button type="button" className="ss-secondary" onClick={() => void exportAs("image/jpeg")}>{ui["tool.exportJpg"]}</button>
            <button type="button" className="quiet-link" onClick={() => { setPhase("idle"); setMasks([]); setError(""); setStatus(""); setExported(""); imgRef.current = null; }}>
              {ui["tool.startOver"]}
            </button>
            <span className="spacer" />
            <span className="state-note ok" style={{ margin: 0 }}>{exported}</span>
          </div>
          <p className="state-note">{ui["tool.drawHint"]} {ui["tool.exportHint"]}</p>
        </>
      )}

      {phase === "error" && <p className="state-note error" role="alert">{error}</p>}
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
