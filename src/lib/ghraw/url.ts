// GitHub direct-file URL gate: only the hosts this tool proxies are
// accepted — raw.githubusercontent.com, gist.githubusercontent.com and
// github.com release downloads. Anything else (repo pages, the API,
// arbitrary hosts) is rejected here so the proxy stays single-purpose.

export type GitHubFileKind = "raw" | "gist" | "release";

export interface GitHubTarget {
  /** Normalized absolute URL (encoded, as fetched). */
  url: string;
  kind: GitHubFileKind;
  /** Last path segment, percent-decoded when possible. */
  filename: string;
  owner: string;
  repo: string;
}

const KIND_LABELS: Record<GitHubFileKind, string> = {
  raw: "raw.githubusercontent.com",
  gist: "gist.githubusercontent.com",
  release: "github.com release 直链",
};

/** github.com is accepted only for release asset downloads; every other
 * github.com path is a web page, not a file. */
const RELEASE_PATH = /^\/[^/]+\/[^/]+\/releases\/download\//;

export function parseGitHubURL(raw: string): GitHubTarget {
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("请输入 GitHub 文件直链（http/https）");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("请输入 GitHub 文件直链（http/https）");
  }

  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname.split("/").filter(Boolean);
  if (segments.length < 2) {
    throw new Error("链接里缺少 owner/repo 或文件名，请粘贴完整的文件直链");
  }

  let kind: GitHubFileKind;
  if (host === "raw.githubusercontent.com") {
    kind = "raw";
  } else if (host === "gist.githubusercontent.com") {
    kind = "gist";
  } else if (host === "github.com" && RELEASE_PATH.test(parsed.pathname)) {
    kind = "release";
  } else if (host === "github.com") {
    throw new Error("github.com 仅支持 releases/download 直链，请粘贴文件直链而非页面链接");
  } else {
    throw new Error(`目前仅支持 GitHub 文件直链（${Object.values(KIND_LABELS).join(" / ")}）`);
  }

  // owner/repo are display-only; path segments may be percent-encoded.
  const decode = (value: string): string => {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  };
  const filename = decode(segments[segments.length - 1]!);
  return {
    url: parsed.toString(),
    kind,
    filename,
    owner: decode(segments[0]!),
    repo: decode(segments[1]!),
  };
}
