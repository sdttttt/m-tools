// Small scalar/string helpers ported from internal/subconv/parse.go, with
// Go's zero-value semantics preserved (empty string, 0, false).

/** Go's firstNonEmpty. */
export function firstNonEmpty(...values: string[]): string {
  for (const v of values) {
    if (v !== "") return v;
  }
  return "";
}

/** Go's splitList: comma/space/tab separated fields, trimmed, empties dropped. */
export function splitList(s: string): string[] {
  return s
    .split(/[ \t,]/)
    .map((f) => f.trim())
    .filter((f) => f !== "");
}

// Go slices bytes here; slice at the byte boundary and let invalid UTF-8
// become U+FFFD so the visible behavior matches for realistic inputs.
export function truncate(s: string, max: number): string {
  const bytes = new TextEncoder().encode(s);
  if (bytes.length <= max) return s;
  return new TextDecoder("utf-8").decode(bytes.slice(0, max)) + "…";
}

/** Go's stringOf: JSON/YAML scalar → display string, other types → "". */
export function stringOf(v: unknown): string {
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "true" : "false";
  return "";
}

/** Go's strconvParseBool variant; undefined means "not a boolean". */
export function strconvParseBool(s: string): boolean | undefined {
  switch (s.trim().toLowerCase()) {
    case "1":
    case "true":
    case "yes":
    case "on":
      return true;
    case "0":
    case "false":
    case "no":
    case "off":
      return false;
  }
  return undefined;
}

/** Go's boolOf over JSON/YAML scalars. */
export function boolOf(v: unknown): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "string") return strconvParseBool(v) ?? false;
  if (typeof v === "number") return v !== 0;
  return false;
}

/** Go's parsePort: numbers truncate, strings parse a leading %d, else 0. */
export function parsePort(v: unknown): number {
  if (typeof v === "number") return Math.trunc(v);
  if (typeof v === "string") return sscanfInt(v.trim());
  return 0;
}

/** fmt.Sscanf(s, "%d"): leading optional-sign integer, 0 when none. */
export function sscanfInt(s: string): number {
  const m = /^\s*([+-]?\d+)/.exec(s);
  return m ? Number.parseInt(m[1] ?? "0", 10) : 0;
}

/** Error message of an unknown throwabe, for embedding into user text. */
export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Plain JSON/YAML object guard (arrays and null excluded, like Go maps). */
export function asObject(v: unknown): Record<string, unknown> | undefined {
  if (v !== null && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  return undefined;
}
