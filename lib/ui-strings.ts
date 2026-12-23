// Face Blur — Starter UI strings (English). Pages pass uiStringsFor("en") to
// client tools; no component hard-codes visitor-facing words.

const en = {
  // Tool chrome
  "tool.dropTitle": "Drop a photo to blur faces",
    "tool.dropHint": "JPG, PNG or WebP · up to 25 MB · nothing leaves your device",
    "tool.chooseFile": "Choose a photo",
    "tool.sample": "Try the sample photo",
    "tool.addPhoto": "Add a photo to start",
    "tool.findFaces": "Find faces and blur them",
    "tool.working": "Finding faces…",
    "tool.review": "Review the masks",
    "tool.original": "Original",
    "tool.blurred": "Blurred",
    "tool.strength": "Blur strength",
    "tool.exportPng": "Export PNG",
    "tool.exportJpg": "Export JPG",
    "tool.startOver": "Start over",
    "tool.facesFound": "{n, plural, =0 {No faces found} one {1 face covered} other {# faces covered}}",
    "tool.facesFoundHint": "Check every mask before you export — the detector can miss faces.",
    "tool.noFaces": "No faces found. Draw one: drag a box over the face, and it gets covered.",
    "tool.drawHint": "Drag on the photo to cover a face the detector missed.",
    "tool.deleteMask": "Remove",
    "tool.workingDetail": "Running face detection in your browser…",
    "tool.reviewTitle": "Review before export",
    "tool.exported": "Exported",
    "tool.privacyLine": "Processed in your browser. Your photo is never uploaded.",
    "tool.loadingDetector": "Loading the face detector…",
    "tool.errorFormat": "Use a JPG, PNG or WebP photo.",
    "tool.errorSize": "That file is over 25 MB — try a smaller copy.",
    "tool.errorDecode": "This file could not be read. Try another copy.",
    "tool.errorMemory": "That photo is too large for this device's memory. Try a smaller copy.",
    "tool.exportHint":
      "Exports arrive at full resolution with EXIF and GPS removed.",
};

export type UiStrings = typeof en;

const languages: Record<string, UiStrings> = { en };

export function uiStringsFor(language: string): UiStrings {
  return languages[language] ?? languages.en!;
}

export function formatMessage(
  template: string,
  values: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)(?:,\s*plural,[^}]+)?\}/g, (match, key: string) => {
    if (match.includes(", plural,")) {
      const value = Number(values[key] ?? 0);
      const body = match.slice(match.indexOf("plural,") + 7, -1);
      const exact = body.match(new RegExp(`=${value} \\{([^}]*)\\}`));
      if (exact) return exact[1];
      const one = body.match(/one \{([^}]*)\}/);
      const other = body.match(/other \{([^}]*)\}/);
      if (value === 1 && one) return one[1];
      return (other ? other[1] : body).replace(/#/g, String(value));
    }
    return String(values[key] ?? "");
  });
}

export function formatNumber(value: number, language = "en"): string {
  return new Intl.NumberFormat(language).format(value);
}

export function formatPrice(
  currency: string,
  value: number,
  language = "en",
): string {
  return new Intl.NumberFormat(language, { style: "currency", currency }).format(value);
}
