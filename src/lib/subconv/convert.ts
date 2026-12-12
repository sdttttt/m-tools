// Parse/emit dispatch and the convert pipeline, ported from
// internal/subconv/parse.go (Parse/ParseAuto), emit.go (Emit) and the
// Service.Convert flow in service.go.

import { emitClash } from "./emit-clash";
import { emitSingBox } from "./emit-singbox";
import { emitV2Ray } from "./emit-uri";
import { displayName, type Node, type SubSkipped } from "./node";
import { parseClash } from "./parse-clash";
import { parseSingBox } from "./parse-singbox";
import { parseV2Ray } from "./parse-uri";
import { detect } from "./sniff";

export type SubFormat = "v2ray" | "clash" | "singbox";

export interface SubConvertResult {
  /** Converted subscription text. */
  output: string;
  /** Names of the nodes that made it into the output, in output order. */
  nodeNames: string[];
  /** Nodes dropped on the way, parse-side and emit-side, with reasons. */
  skipped: SubSkipped[];
}

export interface ParsedSubscription {
  nodes: Node[];
  skipped: SubSkipped[];
}

/** Parses a body as the given format (Go's Parse). Throws on bad bodies. */
export function parseSubscription(text: string, format: SubFormat): ParsedSubscription {
  switch (format) {
    case "v2ray":
      return parseV2Ray(text);
    case "clash":
      return parseClash(text);
    case "singbox":
      return parseSingBox(text);
  }
  throw new Error(`unknown input format "${format}" (want v2ray|clash|singbox)`);
}

/** Renders nodes into the requested output format (Go's Emit). */
export function emitSubscription(
  nodes: Node[],
  format: SubFormat,
): { output: string; skipped: SubSkipped[] } {
  switch (format) {
    case "v2ray":
      return emitV2Ray(nodes);
    case "clash":
      return emitClash(nodes);
    case "singbox":
      return emitSingBox(nodes);
  }
  throw new Error(`unknown output format "${format}" (want v2ray|clash|singbox)`);
}

/**
 * Parses the input text in the `from` format ("auto" sniffs first) and
 * re-emits it in the `to` format. Per-node problems are reported in the
 * result instead of failing the whole conversion.
 */
export function convertSubscription(
  text: string,
  fromRaw: string,
  toRaw: string,
): SubConvertResult {
  let from = fromRaw.trim().toLowerCase();
  const to = toRaw.trim().toLowerCase();
  if (from === "") from = "v2ray";
  if (text === "") throw new Error("订阅内容为空");
  if (to !== "v2ray" && to !== "clash" && to !== "singbox") {
    throw new Error(`不支持的目标格式 "${toRaw}"`);
  }
  if (from !== "auto" && from !== "v2ray" && from !== "clash" && from !== "singbox") {
    throw new Error(`unknown input format "${from}" (want v2ray|clash|singbox)`);
  }

  let parsed: ParsedSubscription;
  if (from === "auto") {
    const format = detect(text);
    parsed = parseSubscription(text, format);
  } else {
    parsed = parseSubscription(text, from);
  }

  const emitted = emitSubscription(parsed.nodes, to);
  const skipped = [...parsed.skipped, ...emitted.skipped];

  // Names reflect exactly what made it into the output: re-parse the
  // emitted text rather than guessing which nodes the emitters kept.
  let nodeNames: string[] = [];
  try {
    const reParsed = parseSubscription(emitted.output, to);
    nodeNames = reParsed.nodes.map(displayName);
  } catch {
    // Go ignores the re-parse error (e.g. every node was skipped).
  }
  return { output: emitted.output, nodeNames, skipped };
}
