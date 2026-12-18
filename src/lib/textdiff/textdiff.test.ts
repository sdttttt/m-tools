// Text diff engine tests: line pairing, CJK-aware intra-line highlights,
// the comparison options, hunk headers and context folding. jsdiff is the
// engine; these lock the view models the page renders.

import { describe, expect, it } from "vitest";
import { diffText, toPatchText } from "./index";

describe("diffText", () => {
  it("identical texts produce only equal rows and zero counts", () => {
    const r = diffText("a\nb\nc", "a\nb\nc");
    expect(r.additions).toBe(0);
    expect(r.deletions).toBe(0);
    expect(r.split.every((row) => row.type === "equal")).toBe(true);
    expect(r.split).toHaveLength(3);
    expect(r.unified).toHaveLength(0);
  });

  it("pairs a removed/added run into modified rows with stats", () => {
    const r = diffText("one\ntwo\nthree", "one\nTWO\nthree");
    expect(r.additions).toBe(1);
    expect(r.deletions).toBe(1);
    const mod = r.split[1]!;
    expect(mod.type).toBe("mod");
    expect(mod.left?.text).toBe("two");
    expect(mod.right?.text).toBe("TWO");
    // Case-sensitive by default: every token on both sides is changed.
    expect(mod.left?.tokens?.every((t) => t.changed)).toBe(true);
    expect(mod.right?.tokens?.every((t) => t.changed)).toBe(true);
  });

  it("pairs a single-line replacement keeping numbers in sync", () => {
    const r = diffText("a\nb\nc", "a\nx\nc");
    const nums = r.split.map((row) => [row.left?.num, row.right?.num]);
    expect(nums).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
    ]);
    expect(r.split[1]!.type).toBe("mod");
  });

  it("highlights only inserted CJK characters on the right side", () => {
    // "这是一个测试" is a full subsequence of "这是一个示范测试", so the
    // left line keeps no changed tokens and only 示范 lights up.
    const r = diffText("这是一个测试", "这是一个示范测试");
    const mod = r.split[0]!;
    expect(mod.type).toBe("mod");
    expect(mod.left?.tokens?.some((t) => t.changed)).toBe(false);
    expect(
      mod.right?.tokens
        ?.filter((t) => t.changed)
        .map((t) => t.text)
        .join(""),
    ).toBe("示范");
  });

  it("tokenizes latin words whole and CJK per character", () => {
    const r = diffText("hello 世界", "hello 世界!");
    const mod = r.split[0]!;
    expect(mod.type).toBe("mod");
    // hello + space unchanged; 世,界 unchanged; ! added.
    expect(mod.left?.tokens?.some((t) => t.changed)).toBe(false);
    expect(mod.right?.tokens?.filter((t) => t.changed).map((t) => t.text)).toEqual(["!"]);
  });

  it("ignoreCase downgrades case-only pairs to unchanged rows", () => {
    const r = diffText("ABC", "abc", { ignoreCase: true });
    expect(r.additions).toBe(0);
    expect(r.deletions).toBe(0);
    expect(r.split[0]!.type).toBe("equal");
    // Display still keeps each side's original text.
    expect(r.split[0]!.left?.text).toBe("ABC");
    expect(r.split[0]!.right?.text).toBe("abc");
  });

  it("ignoreTrailingWhitespace ignores trailing spaces", () => {
    const r = diffText("foo   \nbar", "foo\nbar", { ignoreTrailingWhitespace: true });
    expect(r.additions).toBe(0);
    expect(r.deletions).toBe(0);
    // Display keeps the trailing spaces.
    expect(r.split[0]!.left?.text).toBe("foo   ");
  });

  it("without options, trailing whitespace is a modification", () => {
    const r = diffText("foo   ", "foo");
    expect(r.deletions).toBe(1);
    expect(r.additions).toBe(1);
  });

  it("normalizes CRLF line endings", () => {
    expect(diffText("a\r\nb", "a\nb").additions).toBe(0);
  });

  it("treats a trailing newline as a terminator, not an extra line", () => {
    expect(diffText("a\n", "a").additions).toBe(0);
    expect(diffText("a\n", "a").split).toHaveLength(1);
  });

  it("emits an empty first line for leading-newline texts", () => {
    const r = diffText("\nab", "\nab");
    expect(r.split[0]!.left?.text).toBe("");
    expect(r.split).toHaveLength(2);
  });

  it("unified view adds hunk headers with git-style ranges", () => {
    const r = diffText("a\nb\nc", "a\nx\nc");
    expect(r.unified[0]!.type).toBe("hunk");
    // old: a,b,c → 3 lines; new: a,x,c → 3 lines.
    expect(r.unified[0]!.label).toBe("@@ -1,3 +1,3 @@");
  });

  it("formats single-line hunks without the count suffix", () => {
    const r = diffText("a", "b");
    expect(r.unified[0]!.label).toBe("@@ -1 +1 @@");
  });

  it("anchors an addition into an empty text with a zero old count", () => {
    const r = diffText("", "b\nc\nd");
    expect(r.unified[0]!.label).toBe("@@ -0,0 +1,3 @@");
  });

  it("folds long equal stretches between changes", () => {
    const lines = Array.from({ length: 20 }, (_, i) => `l${i + 1}`).join("\n");
    const r = diffText(lines, lines + "\nCHANGED");
    const folds = r.unified.filter((row) => row.type === "fold");
    expect(folds).toHaveLength(1);
    // 20 equal lines, 3 kept as trailing context → 17 folded.
    expect(folds[0]!.label).toContain("17");
    expect(r.unified.filter((row) => row.type === "hunk")).toHaveLength(1);
  });

  it("toPatchText renders signs and hunk headers, dropping folds", () => {
    const r = diffText("a\nb", "a\nx");
    const patch = toPatchText(r);
    expect(patch).toBe("@@ -1,2 +1,2 @@\n a\n-b\n+x");
  });

  it("handles empty inputs", () => {
    const r = diffText("", "a\nb");
    expect(r.deletions).toBe(0);
    expect(r.additions).toBe(2);
    expect(r.split.every((row) => row.type === "add")).toBe(true);

    const same = diffText("", "");
    expect(same.split).toHaveLength(0);
    expect(same.unified).toHaveLength(0);
  });
});
