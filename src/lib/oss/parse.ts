// Parse THIRD-PARTY-NOTICES.md into structured license data for the
// dependencies page. The markdown file is the single source of truth
// (the dependency discipline already requires updating it for every new
// bundled package); it is inlined at build time via vite's ?raw import
// and parsed here. Pure string logic so vitest can lock the behavior —
// if the file's structure drifts, the page shows less instead of lying,
// and these tests fail.

export interface OssEntry {
  /** Package name(s) as written in the table/bullet (may list several). */
  name: string;
  /** Version string as written, e.g. "2.0.6 / 2.0.5 / 2.0.1". */
  version: string;
  /** License label: "MIT", "Apache-2.0", "BSD 3-Clause", "MPL-2.0", … */
  license: string;
  /** Copyright notice or upstream link, depending on the table column. */
  extra: string;
}

export interface OssGroup {
  id: "bundle" | "copied" | "buildtime" | "external";
  title: string;
  entries: OssEntry[];
  /** Free-text notes under the tables/bullets. */
  notes: string[];
}

export interface LicenseText {
  name: string;
  body: string;
}

export interface ParsedNotices {
  groups: OssGroup[];
  texts: LicenseText[];
}

type Mode = "skip" | "group" | "texts";

/** Maps `## ` section headings (numbering stripped) to group ids. */
const GROUP_SECTIONS: { prefix: string; id: OssGroup["id"] }[] = [
  { prefix: "前端 bundle", id: "bundle" },
  { prefix: "仓库内复制", id: "copied" },
  { prefix: "仅构建期", id: "buildtime" },
  { prefix: "运行时外部", id: "external" },
];

/** Ordered keywords for license detection in prose (bullets/notes). */
const LICENSE_KEYWORDS = [
  "MIT OR Apache-2.0",
  "BSD 3-Clause",
  "Apache-2.0",
  "Apache License 2.0",
  "MPL-2.0",
  "CC-BY-4.0",
  "MIT",
  "0BSD",
];

function detectLicense(text: string): string {
  for (const keyword of LICENSE_KEYWORDS) {
    if (text.includes(keyword)) return keyword;
  }
  return "";
}

/** Prose carries markdown markers (bold, code spans, links, autolinks)
 * that would show up literally on the page; flatten them to plain text. */
function cleanProse(text: string): string {
  return text
    .replace(/\*\*/g, "")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
    .replace(/<((?:https?:)?\/\/[^>]+)>/g, "$1")
    .replace(/`/g, "")
    .replace(/  +/g, " ");
}

function splitRow(line: string): string[] {
  return line
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isSeparatorRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s/g, "")));
}

/** Best-effort name for a prose entry: bold, then code span, then a
 * prefix cut at the first colon. */
function bulletName(text: string): string {
  const bold = /\*\*(.+?)\*\*/.exec(text);
  if (bold) return bold[1]!;
  const code = /`([^`]+)`/.exec(text);
  if (code) return code[1]!;
  const colon = text.indexOf("：");
  const cut = colon > 0 ? text.slice(0, colon) : text.slice(0, 40);
  return cut.trim();
}

export function parseNotices(md: string): ParsedNotices {
  const groups: OssGroup[] = [];
  const texts: LicenseText[] = [];

  let mode: Mode = "skip";
  let group: OssGroup | null = null;
  let subLicense: string | null = null;
  let header: string[] | null = null;
  let rows: string[][] = [];
  let bullet: string[] | null = null;
  let note: string[] | null = null;
  let textName: string | null = null;
  let textBody: string[] | null = null;
  // License texts sit inside code fences; only lines between the fences
  // are license text, so markers and trailing prose (e.g. attribution
  // notes after the last fence) never leak into the rendered body.
  let textOpen = false;

  const flushTable = () => {
    if (header == null) return;
    const licenseCol = header.findIndex((h) => h.includes("许可"));
    const versionCol = header.findIndex((h) => h.includes("版本"));
    const extraCol = header.findIndex((h) => h.includes("版权声明") || h.includes("上游"));
    for (const row of rows) {
      const cell = (i: number) => (i >= 0 ? (row[i] ?? "") : "");
      group?.entries.push({
        // Table cells wrap package names in backticks; the page renders
        // names in mono anyway, so strip the markers here.
        name: cell(0).replace(/`/g, ""),
        version: cell(versionCol),
        license: licenseCol >= 0 ? cell(licenseCol) : (subLicense ?? ""),
        extra: cleanProse(cell(extraCol)),
      });
    }
    header = null;
    rows = [];
  };

  const flushBullet = () => {
    if (bullet == null || bullet.length === 0) {
      bullet = null;
      return;
    }
    const text = bullet.join(" ");
    bullet = null;
    group?.entries.push({
      name: cleanProse(bulletName(text)),
      version: "",
      license: detectLicense(text),
      extra: cleanProse(text),
    });
  };

  const flushNote = () => {
    if (note == null || note.length === 0) {
      note = null;
      return;
    }
    const text = cleanProse(note.join(" ").trim());
    note = null;
    if (text.length > 0) group?.notes.push(text);
  };

  const flushText = () => {
    if (textName == null) return;
    const body = (textBody ?? []).join("\n").trim();
    if (body.length > 0) texts.push({ name: textName, body });
    textName = null;
    textBody = null;
  };

  const flushPending = () => {
    flushTable();
    flushBullet();
    flushNote();
  };

  for (const raw of md.split("\n")) {
    const line = raw.trimEnd();

    if (line.startsWith("## ")) {
      flushPending();
      flushText();
      const title = line
        .slice(3)
        .trim()
        .replace(/^\d+\.\s*/, "")
        .replace(/`/g, "");
      const match = GROUP_SECTIONS.find((g) => title.startsWith(g.prefix));
      if (match) {
        mode = "group";
        group = { id: match.id, title, entries: [], notes: [] };
        groups.push(group);
      } else if (title.startsWith("许可全文")) {
        mode = "texts";
        group = null;
      } else {
        mode = "skip";
        group = null;
      }
      subLicense = null;
      continue;
    }

    if (line.startsWith("### ")) {
      const label = line.slice(4).trim();
      if (mode === "texts") {
        flushText();
        textName = label;
        textBody = [];
        textOpen = false;
      } else if (mode === "group") {
        flushPending();
        subLicense = label;
      }
      continue;
    }

    if (mode !== "group" && mode !== "texts") continue;

    if (mode === "texts") {
      if (/^\s*```/.test(line)) {
        textOpen = !textOpen;
        continue;
      }
      if (!textOpen) continue;
    }

    if (line.startsWith("|")) {
      flushBullet();
      flushNote();
      const cells = splitRow(line);
      if (header == null) {
        if (!isSeparatorRow(cells)) header = cells;
      } else if (!isSeparatorRow(cells)) {
        rows.push(cells);
      }
      continue;
    }

    if (/^\s*- /.test(raw)) {
      flushBullet();
      flushNote();
      flushTable();
      bullet = [line.replace(/^\s*- /, "")];
      continue;
    }

    if (line.length === 0) {
      flushBullet();
      flushNote();
      continue;
    }

    // Plain prose: bullet/note continuation (indented) or a new note.
    flushTable();
    if (bullet != null && /^\s/.test(raw)) {
      bullet.push(line.trim());
    } else if (note != null) {
      note.push(line.trim());
    } else if (mode === "group") {
      note = [line.trim()];
    } else if (textBody != null) {
      textBody.push(line);
    }
  }

  flushPending();
  flushText();

  return { groups, texts };
}
