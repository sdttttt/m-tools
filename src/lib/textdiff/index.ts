// Text diff engine for the 文本对比 tool. jsdiff's array diff runs over
// normalized line keys (and per-line token keys), then shapes the result
// into two GitHub-style view models: a split (side-by-side) table with
// paired modified lines, and a unified listing with @@ hunk headers and
// collapsed unchanged stretches. Pure logic — the page renders the rows
// with Primer's --diffBlob-* tokens.

import { diffArrays } from "diff";

export interface TextDiffOptions {
  /** Compare lines case-insensitively; display keeps the original text. */
  ignoreCase?: boolean;
  /** Ignore trailing whitespace when comparing lines. */
  ignoreTrailingWhitespace?: boolean;
}

/** A display token with its intra-line change mark (word highlight). */
export interface DiffToken {
  text: string;
  changed: boolean;
}

export interface DiffLine {
  num: number;
  text: string;
  /** Token split with change marks; only present on modified rows. */
  tokens?: DiffToken[];
}

export type SplitRowType = "equal" | "del" | "add" | "mod";

export interface SplitRow {
  type: SplitRowType;
  left?: DiffLine;
  right?: DiffLine;
}

export interface UnifiedRow {
  type: "add" | "del" | "equal" | "hunk" | "fold";
  oldNum?: number;
  newNum?: number;
  text?: string;
  tokens?: DiffToken[];
  /** Hunk header or fold label (hunk/fold rows). */
  label?: string;
}

export interface TextDiffResult {
  split: SplitRow[];
  unified: UnifiedRow[];
  /** Lines only present in the right text. */
  additions: number;
  /** Lines only present in the left text. */
  deletions: number;
}

// CJK ideographs (and fullwidth punctuation) tokenize per character so
// unspace-separated Chinese still gets meaningful word highlights;
// latin runs stay whole; punctuation runs group; whitespace groups.
const TOKEN_RE =
  /\s+|\w+|[\u3000-\u9fff\u{20000}-\u{2ffff}]|[^\s\w\u3000-\u9fff\u{20000}-\u{2ffff}]+/gu;

// Unified view keeps this many context lines on each side of a change;
// longer equal stretches collapse into a fold row.
const CONTEXT_LINES = 3;

/** One materialized line shared by the split pairing and the unified
 * flat stream (a modified pair contributes a del row and an add row). */
interface FlatRow {
  type: "equal" | "del" | "add";
  oldNum?: number;
  newNum?: number;
  text: string;
  tokens?: DiffToken[];
}

export function diffText(a: string, b: string, options: TextDiffOptions = {}): TextDiffResult {
  const leftLines = splitLines(a);
  const rightLines = splitLines(b);
  const leftKeys = leftLines.map((line) => lineKey(line, options));
  const rightKeys = rightLines.map((line) => lineKey(line, options));

  let oldNo = 0;
  let newNo = 0;
  let additions = 0;
  let deletions = 0;
  const split: SplitRow[] = [];
  const flat: FlatRow[] = [];

  const pushEqual = (leftText: string, rightText: string) => {
    const left: DiffLine = { num: ++oldNo, text: leftText };
    const right: DiffLine = { num: ++newNo, text: rightText };
    split.push({ type: "equal", left, right });
    // The unified view renders the right side's text for context lines.
    flat.push({ type: "equal", oldNum: left.num, newNum: right.num, text: rightText });
  };
  const pushDel = (text: string, tokens?: DiffToken[]) => {
    const num = ++oldNo;
    split.push({ type: "del", left: { num, text, tokens } });
    flat.push({ type: "del", oldNum: num, text, tokens });
  };
  const pushAdd = (text: string, tokens?: DiffToken[]) => {
    const num = ++newNo;
    split.push({ type: "add", right: { num, text, tokens } });
    flat.push({ type: "add", newNum: num, text, tokens });
  };

  const runs = diffArrays(leftKeys, rightKeys);
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i]!;
    const value = run.value as string[];
    if (run.removed) {
      const next = i + 1 < runs.length ? runs[i + 1]! : undefined;
      if (next && next.added) {
        const addedValue = next.value as string[];
        const paired = Math.min(value.length, addedValue.length);
        for (let k = 0; k < paired; k++) {
          const leftText = value[k]!;
          const rightText = addedValue[k]!;
          if (leftKeys[oldNo + k] === rightKeys[newNo + k]) {
            // Same key, different display (e.g. case-only under
            // ignoreCase): an unchanged pair, not a modification.
            pushEqual(leftText, rightText);
            continue;
          }
          const tokens = intraLine(leftText, rightText, options);
          const leftNum = oldNo + 1;
          const rightNum = newNo + 1;
          split.push({
            type: "mod",
            left: { num: leftNum, text: leftText, tokens: tokens.left },
            right: { num: rightNum, text: rightText, tokens: tokens.right },
          });
          flat.push({ type: "del", oldNum: leftNum, text: leftText, tokens: tokens.left });
          flat.push({ type: "add", newNum: rightNum, text: rightText, tokens: tokens.right });
          oldNo++;
          newNo++;
        }
        for (let k = paired; k < value.length; k++) pushDel(value[k]!);
        for (let k = paired; k < addedValue.length; k++) pushAdd(addedValue[k]!);
        deletions += value.length;
        additions += addedValue.length;
        i++;
      } else {
        for (const text of value) pushDel(text);
        deletions += value.length;
      }
    } else if (run.added) {
      for (const text of value) pushAdd(text);
      additions += value.length;
    } else {
      for (let k = 0; k < (run.count ?? 0); k++) {
        pushEqual(leftLines[oldNo]!, rightLines[newNo]!);
      }
    }
  }

  return { split, unified: buildUnified(flat), additions, deletions };
}

/** Serialize the unified view as a plain patch body (@@ hunks + signs). */
export function toPatchText(result: TextDiffResult): string {
  return result.unified
    .map((row) => {
      if (row.type === "hunk") return row.label ?? "";
      if (row.type === "fold") return "";
      const sign = row.type === "add" ? "+" : row.type === "del" ? "-" : " ";
      return sign + (row.text ?? "");
    })
    .filter((line) => line !== "")
    .join("\n");
}

function splitLines(text: string): string[] {
  const norm = text.replace(/\r\n?/g, "\n");
  if (norm === "") return [];
  const lines = norm.split("\n");
  // A trailing newline is a terminator, not an extra empty line.
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function lineKey(line: string, options: TextDiffOptions): string {
  let key = line;
  if (options.ignoreTrailingWhitespace) key = key.replace(/\s+$/, "");
  if (options.ignoreCase) key = key.toLowerCase();
  return key;
}

function tokenize(line: string, options: TextDiffOptions): { tokens: string[]; keys: string[] } {
  const tokens = line.match(TOKEN_RE) ?? [];
  const keys = options.ignoreCase ? tokens.map((token) => token.toLowerCase()) : tokens;
  return { tokens, keys };
}

function intraLine(
  leftText: string,
  rightText: string,
  options: TextDiffOptions,
): { left: DiffToken[]; right: DiffToken[] } {
  const lt = tokenize(leftText, options);
  const rt = tokenize(rightText, options);
  const left: DiffToken[] = [];
  const right: DiffToken[] = [];
  let li = 0;
  let ri = 0;
  for (const run of diffArrays(lt.keys, rt.keys)) {
    const count = run.count ?? 0;
    if (run.removed) {
      for (let k = 0; k < count; k++) left.push({ text: lt.tokens[li++]!, changed: true });
    } else if (run.added) {
      for (let k = 0; k < count; k++) right.push({ text: rt.tokens[ri++]!, changed: true });
    } else {
      for (let k = 0; k < count; k++) {
        left.push({ text: lt.tokens[li++]!, changed: false });
        right.push({ text: rt.tokens[ri++]!, changed: false });
      }
    }
  }
  return { left, right };
}

function buildUnified(flat: FlatRow[]): UnifiedRow[] {
  const kept = flat.map(() => false);
  flat.forEach((row, i) => {
    if (row.type !== "equal") {
      for (
        let j = Math.max(0, i - CONTEXT_LINES);
        j <= Math.min(flat.length - 1, i + CONTEXT_LINES);
        j++
      ) {
        kept[j] = true;
      }
    }
  });

  const unified: UnifiedRow[] = [];
  let prevOld = 0;
  let prevNew = 0;
  let i = 0;
  while (i < flat.length) {
    if (!kept[i]) {
      let j = i;
      while (j < flat.length && !kept[j]) j++;
      // Fold rows only appear between hunks — a trailing stretch is
      // simply dropped, like GitHub's collapsed context.
      if (j < flat.length) {
        unified.push({ type: "fold", label: `⋯ 已折叠 ${j - i} 行未更改内容 ⋯` });
      }
      i = j;
      continue;
    }
    let j = i;
    while (j < flat.length && kept[j]) j++;
    const block = flat.slice(i, j);
    const oldNums = block.filter((row) => row.oldNum !== undefined);
    const newNums = block.filter((row) => row.newNum !== undefined);
    // Pure-addition hunks anchor the old side at the preceding line with
    // a zero count; pure deletions do the mirrored trick (git's format).
    const oldStart = oldNums[0]?.oldNum ?? prevOld;
    const newStart = newNums[0]?.newNum ?? prevNew;
    const oldCount = oldNums.length;
    const newCount = newNums.length;
    unified.push({
      type: "hunk",
      label: `@@ -${oldCount === 1 ? `${oldStart}` : `${oldStart},${oldCount}`} +${
        newCount === 1 ? `${newStart}` : `${newStart},${newCount}`
      } @@`,
    });
    for (const row of block) {
      if (row.type === "equal") {
        unified.push({ type: "equal", oldNum: row.oldNum, newNum: row.newNum, text: row.text });
      } else if (row.type === "del") {
        unified.push({ type: "del", oldNum: row.oldNum, text: row.text, tokens: row.tokens });
      } else {
        unified.push({ type: "add", newNum: row.newNum, text: row.text, tokens: row.tokens });
      }
    }
    prevOld = oldNums[oldNums.length - 1]?.oldNum ?? prevOld;
    prevNew = newNums[newNums.length - 1]?.newNum ?? prevNew;
    i = j;
  }
  return unified;
}
