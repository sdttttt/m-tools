import { describe, expect, it } from "vitest";
import { auditNotices, expandBundleNames, type OssEntry, type ShippedPackage } from "./check";

const entry = (name: string, version = ""): OssEntry => ({
  name,
  version,
  license: "MIT",
  extra: "",
});
const pkg = (name: string, version = "1.0.0", identifier = "MIT"): ShippedPackage => ({
  name,
  version,
  identifier,
  hasText: true,
});

describe("expandBundleNames", () => {
  it("splits 、-separated plain names", () => {
    expect(expandBundleNames("gifenc、image-q")).toEqual(["gifenc", "image-q"]);
    expect(expandBundleNames("diff")).toEqual(["diff"]);
  });

  it("inherits the scoped prefix across / continuations", () => {
    expect(expandBundleNames("@codemirror/state / view / language / commands")).toEqual([
      "@codemirror/state",
      "@codemirror/view",
      "@codemirror/language",
      "@codemirror/commands",
    ]);
  });

  it("expands the @scope/* wildcard from its annotation list", () => {
    expect(expandBundleNames("@solid-primitives/*（a11y、props、utils）")).toEqual([
      "@solid-primitives/a11y",
      "@solid-primitives/props",
      "@solid-primitives/utils",
    ]);
  });

  it("drops prose annotations after the package name", () => {
    expect(expandBundleNames("@primer/css（CSS 框架，仅编译样式表进产物）")).toEqual([
      "@primer/css",
    ]);
    expect(expandBundleNames("diff（文本 diff 引擎，jsdiff）")).toEqual(["diff"]);
  });

  it("keeps scope across 、-separated continuation rows", () => {
    expect(expandBundleNames("@kobalte/core、@kobalte/utils")).toEqual([
      "@kobalte/core",
      "@kobalte/utils",
    ]);
  });

  it("does not split plain scoped names on their internal slash", () => {
    expect(expandBundleNames("@primer/css（CSS 框架）")).toEqual(["@primer/css"]);
    expect(expandBundleNames("@jsquash/png、@jsquash/webp")).toEqual([
      "@jsquash/png",
      "@jsquash/webp",
    ]);
  });

  it("resets the scope at every 、boundary", () => {
    expect(expandBundleNames("@marijn/find-cluster-break、style-mod、w3c-keyname")).toEqual([
      "@marijn/find-cluster-break",
      "style-mod",
      "w3c-keyname",
    ]);
  });
});

describe("auditNotices", () => {
  it("flags shipped packages the notices file never names", () => {
    const audit = auditNotices([pkg("pako", "1.0.11")], [entry("gifenc", "1.0.3")]);
    expect(audit.missingFromNotices.map((p) => p.name)).toEqual(["pako"]);
    expect(audit.staleInNotices).toEqual(["gifenc"]);
  });

  it("flags notices entries that no longer ship", () => {
    const audit = auditNotices(
      [pkg("gifenc", "1.0.3")],
      [entry("mp4box、gifuct-js", "2.6.0 / 2.1.2")],
    );
    expect(audit.staleInNotices).toEqual(["mp4box", "gifuct-js"]);
  });

  it("ignores version-less prose entries (WASM upstream bullets)", () => {
    const bullet: OssEntry = { name: "libwebp", version: "", license: "BSD 3-Clause", extra: "" };
    const audit = auditNotices([pkg("gifenc", "1.0.3")], [bullet]);
    // The bullet neither covers nor goes stale — it documents the
    // upstream of a shipped WASM package, not an npm package itself.
    expect(audit.staleInNotices).toEqual([]);
    expect(audit.missingFromNotices.map((p) => p.name)).toEqual(["gifenc"]);
  });

  it("checks versions positionally within a grouped row", () => {
    const audit = auditNotices(
      [pkg("@codemirror/state", "6.7.6"), pkg("@codemirror/view", "6.50.0")],
      [entry("@codemirror/state / view", "6.7.6 / 6.44.3")],
    );
    expect(audit.versionDrift).toEqual([
      { name: "@codemirror/view", md: "6.44.3", shipped: "6.50.0" },
    ]);
    expect(audit.missingFromNotices).toEqual([]);
    expect(audit.staleInNotices).toEqual([]);
  });

  it("accepts a + separated slot listing duplicate publishes of one package", () => {
    const audit = auditNotices(
      [
        pkg("@solid-primitives/utils", "7.1.0"),
        pkg("@solid-primitives/utils", "7.1.1"),
        pkg("@solid-primitives/a11y", "1.0.1"),
      ],
      [entry("@solid-primitives/*（a11y、utils）", "1.0.1 / 7.1.0 + 7.1.1")],
    );
    expect(audit.versionDrift).toEqual([]);
    expect(audit.missingFromNotices).toEqual([]);
    expect(audit.staleInNotices).toEqual([]);
  });

  it("flags a version slot that misses one shipped publish", () => {
    const audit = auditNotices(
      [
        pkg("@solid-primitives/utils", "7.1.0"),
        pkg("@solid-primitives/utils", "7.1.1"),
        pkg("@solid-primitives/a11y", "1.0.1"),
      ],
      [entry("@solid-primitives/*（a11y、utils）", "1.0.1 / 7.1.1")],
    );
    expect(audit.versionDrift).toEqual([
      {
        name: "@solid-primitives/utils",
        md: "7.1.1",
        shipped: "7.1.0, 7.1.1",
      },
    ]);
  });

  it("skips the version check when counts disagree", () => {
    const audit = auditNotices([pkg("solid-js", "2.0.6")], [entry("solid-js", "^2 / ^3")]);
    expect(audit.versionDrift).toEqual([]);
  });

  it("marks copyleft identifiers regardless of case", () => {
    const audit = auditNotices(
      [
        pkg("a", "1.0.0", "MIT"),
        pkg("b", "1.0.0", "GPL-2.0"),
        pkg("c", "1.0.0", "MPL-2.0"),
        pkg("d", "1.0.0", "(MIT AND Zlib)"),
      ],
      [entry("a、b、c、d")],
    );
    expect(audit.copyleft.map((c) => c.name)).toEqual(["b", "c"]);
  });

  it("flags report entries without identifier or license text", () => {
    const audit = auditNotices(
      [pkg("a", "1.0.0", ""), { ...pkg("b"), hasText: false }],
      [entry("a、b")],
    );
    expect(audit.incomplete.map((p) => p.name)).toEqual(["a", "b"]);
  });

  it("passes when coverage and versions line up", () => {
    const audit = auditNotices(
      [pkg("gifenc", "1.0.3"), pkg("@lezer/common", "1.5.7")],
      [entry("gifenc、@lezer/common", "1.0.3 / 1.5.7")],
    );
    expect(audit).toEqual({
      missingFromNotices: [],
      staleInNotices: [],
      versionDrift: [],
      copyleft: [],
      incomplete: [],
    });
  });
});
