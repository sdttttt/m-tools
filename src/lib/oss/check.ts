// Drift audit between THIRD-PARTY-NOTICES.md and the packages that
// actually ship in the production bundle. The shipped set comes from
// vite's built-in license report (build.license → dist/.vite/
// license.json, derived from the bundler module graph); the covered set
// is expanded from the notices file's bundle-group table rows. Pure
// string/set logic so vitest can lock it — scripts/check-notices.ts is
// the thin CLI that wires the real files in.

import type { OssEntry } from "./parse";

export type { OssEntry };

export interface ShippedPackage {
  name: string;
  version: string;
  /** SPDX identifier from the license report, e.g. "MIT". */
  identifier: string;
  /** Whether the report carried the full license text. */
  hasText: boolean;
}

export interface NoticesAudit {
  /** Ships in the bundle but the notices file never names it. */
  missingFromNotices: ShippedPackage[];
  /** Named in the notices file but no longer shipped. */
  staleInNotices: string[];
  /** Positional version cell disagrees with the shipped version. */
  versionDrift: { name: string; md: string; shipped: string }[];
  /** Shipped identifier hits the copyleft red line. */
  copyleft: { name: string; identifier: string }[];
  /** Report entries without identifier or license text. */
  incomplete: ShippedPackage[];
}

/** Copyleft licenses banned from the bundle (AGENTS dependency rules).
 * Substrings on purpose: "GPL" also catches LGPL/AGPL. */
const COPYLEFT = /GPL|MPL|EPL/i;

/** Expand one notices table "包" cell into fully-qualified npm names.
 * Handles the file's conventions:
 * - `、`-several names in one cell
 * - ` / `-continuations that inherit the scoped prefix
 *   (`@codemirror/state / view / commands`)
 * - a `@scope/*（a、b、c）` wildcard expanded from its annotation
 * - trailing `（…）` annotations that are prose, not names
 */
export function expandBundleNames(cell: string): string[] {
  const cleaned = cell.trim();
  const paren = /^(.*)（([^（）]*)）$/.exec(cleaned);
  const head = (paren?.[1] ?? cleaned).trim();
  const annotation = paren?.[2] ?? "";

  // `@solid-primitives/*（a11y、…、utils）` — the annotation IS the list.
  if (head.endsWith("/*")) {
    const scope = head.slice(0, -1); // keep "@scope/"
    return annotation
      .split(/[、，,]/)
      .map((s) => scope + s.trim())
      .filter((s) => s.length > scope.length);
  }

  const names: string[] = [];
  for (const part of head.split("、")) {
    const trimmed = part.trim();
    if (trimmed.length === 0) continue;
    // Each 、-part starts fresh: listed names are fully qualified. Only
    // ` / ` continuations INSIDE a part (spaces required, so scoped
    // names survive) inherit the part's scoped prefix:
    // @codemirror/state / view / commands.
    let scope = "";
    for (const token of trimmed.split(/\s+\/\s*/).map((s) => s.trim())) {
      if (token.length === 0) continue;
      if (/^@[^/]+\//.test(token)) {
        names.push(token);
        scope = token.slice(0, token.indexOf("/") + 1);
      } else if (scope.length > 0) {
        names.push(scope + token);
      } else {
        names.push(token);
      }
    }
  }
  return names;
}

/** Compare the shipped set against the bundle-group entries. */
export function auditNotices(shipped: ShippedPackage[], bundleEntries: OssEntry[]): NoticesAudit {
  const audit: NoticesAudit = {
    missingFromNotices: [],
    staleInNotices: [],
    versionDrift: [],
    copyleft: [],
    incomplete: [],
  };

  // Coverage: union of every name the bundle TABLE rows expand to.
  // (Prose bullets in the bundle group document WASM upstreams — not
  // npm packages — and carry no version cell; they are skipped.)
  const covered = new Set<string>();
  const mdVersions = new Map<string, string[]>();
  for (const entry of bundleEntries) {
    if (entry.version.length === 0) continue;
    const names = expandBundleNames(entry.name);
    for (const name of names) covered.add(name);
    // Version cells align positionally with the names by convention;
    // one slot may carry several shipped versions (`7.1.0 + 7.1.1` —
    // duplicate publishes of the same package). When slot and name
    // counts disagree the row is expanded but unchecked.
    const slots = entry.version
      .split("/")
      .map((v) => v.trim())
      .filter((v) => v.length > 0);
    if (slots.length === names.length && slots.length > 0) {
      names.forEach((name, i) => {
        const list = mdVersions.get(name) ?? [];
        list.push(...slots[i]!.split("+").map((v) => v.trim()));
        mdVersions.set(name, list);
      });
    }
  }

  const shippedByName = new Map<string, string[]>();
  for (const pkg of shipped) {
    const versions = shippedByName.get(pkg.name) ?? [];
    versions.push(pkg.version);
    shippedByName.set(pkg.name, versions);
    if (COPYLEFT.test(pkg.identifier)) {
      audit.copyleft.push({ name: pkg.name, identifier: pkg.identifier });
    }
    if (pkg.identifier.length === 0 || !pkg.hasText) {
      audit.incomplete.push(pkg);
    }
    if (!covered.has(pkg.name)) audit.missingFromNotices.push(pkg);
  }

  for (const name of covered) {
    const versions = shippedByName.get(name);
    if (!versions) {
      audit.staleInNotices.push(name);
      continue;
    }
    const md = mdVersions.get(name);
    if (md === undefined) continue;
    const want = [...md].sort().join(", ");
    const have = [...versions].sort().join(", ");
    if (want !== have) {
      audit.versionDrift.push({ name, md: want, shipped: have });
    }
  }

  return audit;
}
