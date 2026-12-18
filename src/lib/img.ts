// Shared bits for the three image tool pages: label tables, probing
// helpers and the batch-runner loop all three drive their lists with.

export type ImgFormat = "jpg" | "png" | "gif" | "webp" | "bmp" | "tiff";

export const FORMAT_LABELS: Record<string, string> = {
  jpg: "JPEG（.jpg）",
  png: "PNG（.png）",
  gif: "GIF（.gif）",
  webp: "WebP（.webp）",
  bmp: "BMP（.bmp）",
  tiff: "TIFF（.tiff）",
};

export const QUALITY_LABELS: string[] = ["高画质", "均衡", "紧凑（体积小）"];

export const QUALITY_BY_LABEL: Record<string, "high" | "balanced" | "compact"> = {
  高画质: "high",
  均衡: "balanced",
  "紧凑（体积小）": "compact",
};

export const LABEL_BY_QUALITY: Record<string, string> = {
  high: "高画质",
  balanced: "均衡",
  compact: "紧凑（体积小）",
};

export function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

// The page treats tif/tiff and jpg/jpeg as one format: outputs always use
// the canonical .tiff / .jpg names.
export function sourceFormat(name: string, probedFormat?: string): string {
  if (probedFormat) return probedFormat;
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "jpeg") return "jpg";
  if (ext === "tif") return "tiff";
  return ext;
}

export function fileName(name: string): string {
  return name.split("/").pop() ?? name;
}

// Swaps a file name's extension for the target format's canonical one:
// photo.jpeg + jpg → photo.jpg — the name the save button suggests.
export function outputName(name: string, format: ImgFormat): string {
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  return `${stem}.${format}`;
}

// photo.png → photo-min.png: the lossless optimizer's suggested copy name.
export function minName(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? `${name.slice(0, dot)}-min${name.slice(dot)}` : `${name}-min`;
}

// Picker filter shared by the three image pages: every format the web
// pipeline can read (unusable picks still probe into skipped rows).
export const IMAGE_PICK_EXTENSIONS = [
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".bmp",
  ".tif",
  ".tiff",
];

export const IMAGE_PICK_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/bmp",
  "image/tiff",
];

export interface ProbeRow {
  file: File;
  format: string;
  width: number;
  height: number;
  sizeBytes: number;
  hasAlpha: boolean;
  supported: boolean;
  skipReason: string;
}

// probeAll probes every picked file; a failed probe becomes an unsupported
// row ("读取失败") instead of rejecting the whole pick.
export async function probeAll(
  probe: (file: File) => Promise<ProbeRow>,
  files: File[],
): Promise<ProbeRow[]> {
  return Promise.all(
    files.map(async (f) => {
      try {
        return await probe(f);
      } catch {
        return {
          file: f,
          format: "",
          width: 0,
          height: 0,
          sizeBytes: 0,
          hasAlpha: false,
          supported: false,
          skipReason: "读取失败",
        } as ProbeRow;
      }
    }),
  );
}

export type RowState = "pending" | "converting" | "optimizing" | "done" | "failed" | "skipped";

export const STATE_LABELS: Record<RowState, string> = {
  pending: "待处理",
  converting: "转换中…",
  optimizing: "优化中…",
  done: "完成",
  failed: "失败",
  skipped: "跳过",
};

// Primer fg color utilities per row state (the old Tailwind names had
// been dead since the bootstrap skin round).
export const STATE_COLORS: Record<RowState, string> = {
  pending: "color-fg-muted",
  converting: "color-fg-muted",
  optimizing: "color-fg-muted",
  done: "color-fg-accent",
  failed: "color-fg-danger",
  skipped: "color-fg-danger",
};

// Web image pipeline (the Go image services, ported): probe/convert/
// resize/optimize plus the low-level encoders — see ./img/index.ts.
export * from "./img/index";
