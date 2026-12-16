// URL gate tests: the three accepted GitHub shapes (raw / gist /
// release download), owner/repo/filename extraction and every rejection
// voice. Pure string logic, no network.

import { describe, expect, it } from "vitest";
import { parseGitHubURL } from "./url";

describe("parseGitHubURL", () => {
  it("accepts raw file URLs and extracts the parts", () => {
    const t = parseGitHubURL("https://raw.githubusercontent.com/user/repo/main/src/app.ts");
    expect(t.kind).toBe("raw");
    expect(t.url).toBe("https://raw.githubusercontent.com/user/repo/main/src/app.ts");
    expect(t.owner).toBe("user");
    expect(t.repo).toBe("repo");
    expect(t.filename).toBe("app.ts");
  });

  it("accepts the commit-sha raw shape", () => {
    const t = parseGitHubURL(
      "https://raw.githubusercontent.com/user/repo/9bd31ce8e5ad5c9d3a1fd8121c96a1f5c8e4b7a2/README.md",
    );
    expect(t.kind).toBe("raw");
    expect(t.filename).toBe("README.md");
  });

  it("accepts gist raw URLs", () => {
    const t = parseGitHubURL(
      "https://gist.githubusercontent.com/someone/abc123def/raw/298a1b2/config.yaml",
    );
    expect(t.kind).toBe("gist");
    expect(t.filename).toBe("config.yaml");
    expect(t.owner).toBe("someone");
  });

  it("accepts github.com release download links", () => {
    const t = parseGitHubURL(
      "https://github.com/user/repo/releases/download/v1.0.0/m-tools-darwin.dmg",
    );
    expect(t.kind).toBe("release");
    expect(t.filename).toBe("m-tools-darwin.dmg");
    expect(t.owner).toBe("user");
    expect(t.repo).toBe("repo");
  });

  it("percent-decodes the filename", () => {
    const t = parseGitHubURL(
      "https://raw.githubusercontent.com/user/repo/main/%E4%B8%AD%E6%96%87%20%E5%90%8D.txt",
    );
    expect(t.filename).toBe("中文 名.txt");
  });

  it("keeps a malformed escape as-is instead of throwing", () => {
    const t = parseGitHubURL("https://raw.githubusercontent.com/user/repo/main/%zz.txt");
    expect(t.filename).toBe("%zz.txt");
  });

  it("trims surrounding whitespace", () => {
    const t = parseGitHubURL("  https://raw.githubusercontent.com/u/r/main/f.txt \n");
    expect(t.kind).toBe("raw");
    expect(t.filename).toBe("f.txt");
  });

  it("rejects non-URLs and empty input", () => {
    expect(() => parseGitHubURL("")).toThrow("请输入 GitHub 文件直链");
    expect(() => parseGitHubURL("not a url")).toThrow("请输入 GitHub 文件直链");
  });

  it("rejects non-http(s) protocols", () => {
    expect(() => parseGitHubURL("ftp://raw.githubusercontent.com/u/r/main/f.txt")).toThrow(
      "请输入 GitHub 文件直链",
    );
  });

  it("rejects github.com pages other than release downloads", () => {
    expect(() => parseGitHubURL("https://github.com/user/repo")).toThrow(
      "github.com 仅支持 releases/download 直链",
    );
    expect(() => parseGitHubURL("https://github.com/user/repo/releases/tag/v1.0.0")).toThrow(
      "github.com 仅支持 releases/download 直链",
    );
  });

  it("rejects other hosts entirely", () => {
    expect(() => parseGitHubURL("https://example.com/u/r/main/f.txt")).toThrow(
      "目前仅支持 GitHub 文件直链",
    );
    expect(() => parseGitHubURL("https://objects.githubusercontent.com/some/file")).toThrow(
      "目前仅支持 GitHub 文件直链",
    );
  });

  it("rejects URLs without owner/repo", () => {
    expect(() => parseGitHubURL("https://raw.githubusercontent.com")).toThrow(
      "缺少 owner/repo 或文件名",
    );
    expect(() => parseGitHubURL("https://raw.githubusercontent.com/user")).toThrow(
      "缺少 owner/repo 或文件名",
    );
  });
});
