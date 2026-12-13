// Tests for Telegraph media extraction: extraction order, URL
// absolutization, dedup, protocol gates and the video shapes. The
// fixtures mirror telegra.ph's machine-generated DOM without carrying
// any third-party article content.

import { describe, expect, it } from "vitest";
import { archiveName, extFor, parseTelegraphMedia } from "./parse";

const PAGE =
  "https://telegra.ph/%E5%81%8F%E6%84%9B%E3%83%95%E3%82%A1%E3%83%A0%E3%83%95%E3%82%A1%E3%82%BF%E3%83%AB-11-24";

const articleWith = (body: string): string =>
  `<html><head><title>t – Telegraph</title></head><body><article>${body}</article></body></html>`;

describe("parseTelegraphMedia", () => {
  it("extracts images in document order and absolutizes /file/ paths", () => {
    const html = articleWith(
      `<figure><img src="/file/aaa.jpg"></figure><p>text</p><figure><img src="/file/bbb.png"></figure>`,
    );
    expect(parseTelegraphMedia(html, PAGE)).toEqual([
      { url: "https://telegra.ph/file/aaa.jpg", kind: "image" },
      { url: "https://telegra.ph/file/bbb.png", kind: "image" },
    ]);
  });

  it("keeps absolute third-party host URLs as-is", () => {
    const html = articleWith(
      `<img src="https://exbackupimg.example.org/g/1/2/0001.webp"><img src="http://cdn.example.org/x.jpg">`,
    );
    const media = parseTelegraphMedia(html, PAGE);
    expect(media.map((m) => m.url)).toEqual([
      "https://exbackupimg.example.org/g/1/2/0001.webp",
      "http://cdn.example.org/x.jpg",
    ]);
  });

  it("deduplicates by absolute URL, keeping first position", () => {
    const html = articleWith(
      `<img src="/file/aaa.jpg"><img src="/file/aaa.jpg"><img src="https://telegra.ph/file/aaa.jpg">`,
    );
    expect(parseTelegraphMedia(html, PAGE)).toHaveLength(1);
  });

  it("ignores non-downloadable sources", () => {
    const html = articleWith(
      `<img src="data:image/png;base64,iVBOR"><img src=""><img src="ftp://x/y.jpg"><img>`,
    );
    expect(parseTelegraphMedia(html, PAGE)).toEqual([]);
  });

  it("ignores images outside the article block", () => {
    const html = `<html><body><img src="/file/outside.jpg"><article><img src="/file/inside.jpg"></article></body></html>`;
    expect(parseTelegraphMedia(html, PAGE)).toEqual([
      { url: "https://telegra.ph/file/inside.jpg", kind: "image" },
    ]);
  });

  it("uses the whole document when there is no article block", () => {
    const html = `<html><body><img src="/file/solo.jpg"></body></html>`;
    expect(parseTelegraphMedia(html, PAGE)).toEqual([
      { url: "https://telegra.ph/file/solo.jpg", kind: "image" },
    ]);
  });

  it("picks up videos as <video src> and <video><source src>", () => {
    const html = articleWith(
      `<video src="/file/clip.mp4" controls></video><video controls><source src="/file/other.mp4" type="video/mp4"></video>`,
    );
    expect(parseTelegraphMedia(html, PAGE)).toEqual([
      { url: "https://telegra.ph/file/clip.mp4", kind: "video" },
      { url: "https://telegra.ph/file/other.mp4", kind: "video" },
    ]);
  });

  it("accepts single-quoted attributes", () => {
    const html = articleWith(`<img src='/file/quote.jpg'>`);
    expect(parseTelegraphMedia(html, PAGE)).toEqual([
      { url: "https://telegra.ph/file/quote.jpg", kind: "image" },
    ]);
  });
});

describe("extFor", () => {
  it("uses the URL extension when known", () => {
    expect(extFor({ url: "https://x/y/0001.webp", kind: "image" })).toBe(".webp");
    expect(extFor({ url: "https://telegra.ph/file/a.jpeg", kind: "image" })).toBe(".jpeg");
    expect(extFor({ url: "https://x/v.mp4", kind: "video" })).toBe(".mp4");
  });

  it("falls back by kind when the URL has no known extension", () => {
    expect(extFor({ url: "https://x/file?token=1", kind: "image" })).toBe(".jpg");
    expect(extFor({ url: "https://x/v", kind: "video" })).toBe(".mp4");
  });
});

describe("archiveName", () => {
  it("uses the decoded slug with .zip", () => {
    expect(archiveName(PAGE)).toBe("偏愛ファムファタル-11-24.zip");
    expect(archiveName("https://telegra.ph/My-Post-01-02")).toBe("My-Post-01-02.zip");
  });

  it("sanitizes Windows-invalid characters", () => {
    // percent-encoded ':' and '|' in the path, decoded before sanitizing
    expect(archiveName("https://telegra.ph/a%3Ab%7Cc")).toBe("a_b_c.zip");
  });

  it("falls back when no slug is present", () => {
    expect(archiveName("https://telegra.ph/")).toBe("telegraph.zip");
    expect(archiveName("not a url")).toBe("telegraph.zip");
  });
});
