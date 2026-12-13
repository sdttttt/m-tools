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

/** Archive filename for a telegra.ph URL: the decoded path slug, sanitized
 * for Windows-invalid characters. */
export function archiveName(rawURL: string): string {
  let slug = "";
  try {
    slug = decodeURIComponent(new URL(rawURL).pathname.split("/").pop() ?? "");
  } catch {
    slug = "";
  }
  const safe = slug
    .replace(/[/\\:*?"<>|]/g, "_")
    .replace(/\p{Cc}/gu, "")
    .trim();
  return safe ? `${safe}.zip` : "telegraph.zip";
}
