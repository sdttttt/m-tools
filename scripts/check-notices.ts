// Drift gate for THIRD-PARTY-NOTICES.md, wired into `bun run build:web`
// right after vite emits dist/.vite/license.json (build.license, derived
// from the bundler module graph — see src/lib/oss/check.ts). Fails the
// build when the notices file and the shipped bundle disagree, or when a
// shipped package's license hits the copyleft red line.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { auditNotices, type ShippedPackage } from "~/lib/oss/check";
import { parseNotices } from "~/lib/oss/parse";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const reportPath = path.join(root, "dist", ".vite", "license.json");
const noticesPath = path.join(root, "THIRD-PARTY-NOTICES.md");

if (!existsSync(reportPath)) {
  console.error(
    `check-notices: ${path.relative(root, reportPath)} not found — run \`vite build\` (build.license) first.`,
  );
  process.exit(2);
}

const report: unknown = JSON.parse(readFileSync(reportPath, "utf8"));
const shipped: ShippedPackage[] = (Array.isArray(report) ? report : []).map((e) => {
  const entry = e as { name?: unknown; version?: unknown; identifier?: unknown; text?: unknown };
  return {
    name: typeof entry.name === "string" ? entry.name : String(entry.name ?? ""),
    version: typeof entry.version === "string" ? entry.version : "",
    identifier: typeof entry.identifier === "string" ? entry.identifier : "",
    hasText: typeof entry.text === "string" && entry.text.length > 0,
  };
});

const notices = parseNotices(readFileSync(noticesPath, "utf8"));
const bundle = notices.groups.find((g) => g.id === "bundle");
if (!bundle) {
  console.error("check-notices: THIRD-PARTY-NOTICES.md has no bundle group.");
  process.exit(2);
}

const audit = auditNotices(shipped, bundle.entries);
let failures = 0;

if (audit.missingFromNotices.length > 0) {
  failures += audit.missingFromNotices.length;
  console.error(`ships in the bundle but missing from the notices file:`);
  for (const p of audit.missingFromNotices) {
    console.error(`  + ${p.name} ${p.version} ${p.identifier}`);
  }
}
if (audit.staleInNotices.length > 0) {
  failures += audit.staleInNotices.length;
  console.error("named in the notices file but not shipped:");
  for (const name of audit.staleInNotices) console.error(`  - ${name}`);
}
if (audit.versionDrift.length > 0) {
  failures += audit.versionDrift.length;
  console.error("version drift between the notices file and the bundle:");
  for (const d of audit.versionDrift) {
    console.error(`  ~ ${d.name}: notices says ${d.md}, bundle ships ${d.shipped}`);
  }
}
if (audit.copyleft.length > 0) {
  failures += audit.copyleft.length;
  console.error("copyleft license shipped in the bundle (banned by AGENTS.md):");
  for (const c of audit.copyleft) console.error(`  ! ${c.name}: ${c.identifier}`);
}
if (audit.incomplete.length > 0) {
  failures += audit.incomplete.length;
  console.error("license report entries without identifier or full text:");
  for (const p of audit.incomplete) console.error(`  ? ${p.name}`);
}

if (failures > 0) {
  console.error(`\ncheck-notices: ${failures} problem(s). Update THIRD-PARTY-NOTICES.md.`);
  process.exit(1);
}
console.log(
  `check-notices: ok — ${shipped.length} shipped packages all covered by THIRD-PARTY-NOTICES.md.`,
);
