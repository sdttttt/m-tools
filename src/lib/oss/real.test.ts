// Parses the REAL THIRD-PARTY-NOTICES.md (inlined via vite ?raw, same as
// the page does) and asserts the invariants the dependencies page needs.
// The synthetic fixture in parse.test.ts locks parsing behavior; this one
// catches drift in the actual file — structure changes, uncleaned
// markdown leaking into prose, missing license texts.

import { describe, expect, it } from "vitest";
import noticesRaw from "../../../THIRD-PARTY-NOTICES.md?raw";
import { parseNotices } from "./parse";

const parsed = parseNotices(noticesRaw);

describe("real THIRD-PARTY-NOTICES.md", () => {
  it("yields the four groups in order, all populated", () => {
    expect(parsed.groups.map((g) => g.id)).toEqual(["bundle", "copied", "buildtime", "external"]);
    for (const group of parsed.groups) {
      expect(group.entries.length, group.id).toBeGreaterThan(0);
    }
  });

  it("covers a healthy number of bundle entries", () => {
    const bundle = parsed.groups[0]!;
    expect(bundle.entries.length).toBeGreaterThanOrEqual(20);
    expect(bundle.entries.every((e) => e.license.length > 0)).toBe(true);
  });

  it("carries every bundled entry with a known license label", () => {
    const licenses = new Set(parsed.groups[0]!.entries.map((e) => e.license));
    expect([...licenses].sort()).toEqual([
      "Apache-2.0",
      "BSD 3-Clause",
      "MIT",
      "MIT AND Zlib",
      "MIT OR Apache-2.0",
    ]);
  });

  it("ships the four license full texts, fence-free", () => {
    expect(parsed.texts.map((t) => t.name)).toEqual([
      "MIT License",
      "Apache License 2.0",
      "BSD 3-Clause License",
      "Zlib License",
    ]);
    expect(parsed.texts.every((t) => t.body.length > 200)).toBe(true);
    // Fence markers and trailing prose stay in the markdown file, not in
    // the rendered body.
    for (const text of parsed.texts) {
      expect(text.body).not.toContain("```");
      expect(text.body).not.toContain("版权行见上文");
    }
  });

  it("leaves no raw markdown markers in display text", () => {
    for (const group of parsed.groups) {
      for (const entry of group.entries) {
        // (c) in copyright lines is legitimate; ]( links, bold markers,
        // code spans and autolinks are not.
        const text = `${entry.name}\n${entry.extra}`;
        expect(text, entry.name).not.toMatch(/\*\*|\]\(|<https?:/);
        expect(entry.name).not.toContain("`");
      }
      for (const note of group.notes) {
        expect(note).not.toMatch(/\*\*|`|\]\(|<https?:/);
      }
    }
  });
});
