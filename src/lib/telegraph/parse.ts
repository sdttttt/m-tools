// Telegraph article media extraction. telegra.ph articles are server
// rendered with a stable machine-generated DOM: media lives inside
// <article>, images as <img src>, videos as <video src> or
// <video><source src>. Sources may be Telegraph's own /file/ relative
// paths or absolute third-party image-host URLs (common in bot-authored
// posts), so any http(s) source is accepted — the page downloads through
// the same-origin worker proxy either way. Extraction is deliberately
// plain-string based so it runs (and is tested) in node.

export interface TelegraphMedia {
  /** Absolute http(s) URL of the media file. */
  url: string;
  kind: "image" | "video";
}

/** Filename extension for a media item, inferred from the URL path with a
 * kind-based fallback; used for the numbered entries inside the ZIP. */
export function extFor(media: TelegraphMedia): string {
  const path = new URL(media.url).pathname;
  const last = path.split("/").pop() ?? "";
  const dot = last.lastIndexOf(".");
  const ext = dot >= 0 ? last.slice(dot + 1).toLowerCase() : "";
  if (/^(jpe?g|png|webp|gif|avif|bmp)$/.test(ext)) return `.${ext}`;
  if (/^(mp4|webm|mov|m4v)$/.test(ext)) return `.${ext}`;
  return media.kind === "video" ? ".mp4" : ".jpg";
}

/** Extract media in document order — the order images appear on the
 * page, which for a linear telegra.ph article is exactly the reading
 * order. Deduplicated by absolute URL (first occurrence wins); numbered
 * archive entries must follow this order, never source-filename order. */
export function parseTelegraphMedia(html: string, pageURL: string): TelegraphMedia[] {
  // Media only appears inside <article>; fall back to the whole document
  // when a variant page omits it.
  const article = /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(html);
  const scope = article?.[1] ?? html;

  const rawSources: Array<{ src: string; kind: "image" | "video" }> = [];
  const attrRe = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  const attrOf = (tag: string): string => {
    attrRe.lastIndex = 0;
    const m = attrRe.exec(tag);
    return m?.[1] ?? m?.[2] ?? "";
  };

  // Images: the src attribute lives on the tag itself.
  const imgRe = /<img\b[^>]*>/gi;
  let tag: RegExpExecArray | null;
  while ((tag = imgRe.exec(scope)) !== null) {
    const src = attrOf(tag[0]);
    if (src) rawSources.push({ src, kind: "image" });
  }
  // Videos: <video src=…> or <video>…<source src=…></video>; <source>
  // outside <video> does not occur in Telegraph markup but scoping it
  // keeps the extraction honest.
  const videoTagRe = /<video\b[^>]*>/gi;
  while ((tag = videoTagRe.exec(scope)) !== null) {
    const src = attrOf(tag[0]);
    if (src) rawSources.push({ src, kind: "video" });
  }
  const videoBlockRe = /<video\b[^>]*>([\s\S]*?)<\/video>/gi;
  let block: RegExpExecArray | null;
  while ((block = videoBlockRe.exec(scope)) !== null) {
    const inner = block[1] ?? "";
    attrRe.lastIndex = 0;
    let attr: RegExpExecArray | null;
    while ((attr = attrRe.exec(inner)) !== null) {
      const src = attr[1] ?? attr[2] ?? "";
      if (src) rawSources.push({ src, kind: "video" });
    }
  }

  const seen = new Set<string>();
  const media: TelegraphMedia[] = [];
  for (const { src, kind } of rawSources) {
    const trimmed = src.trim();
    if (!trimmed || trimmed.startsWith("data:")) continue;
    let absolute: URL;
    try {
      absolute = new URL(trimmed, pageURL);
    } catch {
      continue;
    }
    if (absolute.protocol !== "http:" && absolute.protocol !== "https:") continue;
    const key = absolute.toString();
    if (seen.has(key)) continue;
    seen.add(key);
    media.push({ url: key, kind });
  }
  return media;
}

/** Decode the handful of HTML entities that can appear in <title> or
 * <meta> content, including numeric escapes. Unknown or invalid code
 * points keep the original entity text. */
function decodeEntities(raw: string): string {
  const named: Record<string, string> = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&apos;": "'",
    "&nbsp;": " ",
  };
  return raw.replace(/&(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[0-9a-f]+);/gi, (ent) => {
    const lower = ent.toLowerCase();
    if (lower in named) return named[lower]!;
    const code = lower.startsWith("&#x")
      ? parseInt(lower.slice(3, -1), 16)
      : parseInt(lower.slice(2, -1), 10);
    if (
      !Number.isInteger(code) ||
      code <= 0 ||
      code > 0x10ffff ||
      (code >= 0xd800 && code <= 0xdfff)
    ) {
      return ent;
    }
    return String.fromCodePoint(code);
  });
}

/** The article title as shown on the page: og:title first (Telegraph
 * keeps that one clean), then <title> minus the " – Telegraph" suffix.
 * Returns null when neither carries a usable title. */
export function pageTitle(html: string): string | null {
  const metaContent = (prop: string): string => {
    const tag = new RegExp(`<meta\\b[^>]*property=["']${prop}["'][^>]*>`, "i").exec(html)?.[0];
    const m = tag ? /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag) : null;
    return m ? (m[1] ?? m[2]!) : "";
  };

  const og = decodeEntities(metaContent("og:title")).trim();
  if (og) return og;
  const raw = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "";
  const stripped = decodeEntities(raw)
    .replace(/\s*[–—-]\s*Telegraph\s*$/i, "")
    .trim();
  return stripped || null;
}

function truncateByBytes(s: string, max: number): string {
  const enc = new TextEncoder();
  let out = s;
  while (enc.encode(out).length > max) {
    out = Array.from(out).slice(0, -1).join("");
    if (!out) break;
  }
  return out;
}

/** Shared filename sanitation: Windows-invalid characters → "_", control
 * characters dropped, trimmed, byte-truncated to stay under file-name
 * component limits on every platform. */
export function sanitizeFilename(name: string): string {
  const safe = name
    .replace(/[/\\:*?"<>|]/g, "_")
    .replace(/\p{Cc}/gu, "")
    .trim();
  return truncateByBytes(safe, 200);
}

const zipName = (base: string): string => (base ? `${base}.zip` : "telegraph.zip");

/** Archive filename for a telegra.ph URL: the decoded path slug,
 * sanitized for Windows-invalid characters. */
export function archiveName(rawURL: string): string {
  let slug = "";
  try {
    slug = decodeURIComponent(new URL(rawURL).pathname.split("/").pop() ?? "");
  } catch {
    slug = "";
  }
  return zipName(sanitizeFilename(slug));
}

/** Archive filename from the page itself: the article title (og:title /
 * <title>) when the page carries one, the URL slug otherwise. */
export function archiveTitleName(html: string, rawURL: string): string {
  const title = pageTitle(html);
  if (title) {
    const base = sanitizeFilename(title);
    if (base) return zipName(base);
  }
  return archiveName(rawURL);
}
