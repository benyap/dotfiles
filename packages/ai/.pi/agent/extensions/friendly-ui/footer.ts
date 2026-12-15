import { basename, resolve } from "node:path";
import type { SessionEntry, Theme } from "@earendil-works/pi-coding-agent";

export function formatTokens(count: number): string {
  if (count < 1_000) return String(count);
  if (count < 10_000) return `${(count / 1_000).toFixed(1)}k`;
  if (count < 1_000_000) return `${Math.round(count / 1_000)}k`;
  return `${(count / 1_000_000).toFixed(1)}M`;
}

export function sanitize(text: string): string {
  // Paths and session names are plain text, not terminal control sequences.
  return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/ +/g, " ").trim();
}

export function folderLabel(cwd: string, home: string): string {
  if (resolve(cwd) === resolve(home)) return "~";
  return sanitize(basename(cwd) || cwd);
}

export function summarizeUsage(entries: readonly SessionEntry[]) {
  const totals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
  let cacheHit: number | undefined;
  for (const entry of entries) {
    const usage = entry.type === "usage" ? entry.usage
      : entry.type === "message" && (entry.message.role === "assistant" || entry.message.role === "toolResult")
        ? entry.message.usage
        : (entry.type === "compaction" || entry.type === "branch_summary") ? entry.usage : undefined;
    if (usage) {
      totals.input += usage.input;
      totals.output += usage.output;
      totals.cacheRead += usage.cacheRead;
      totals.cacheWrite += usage.cacheWrite;
      totals.cost += usage.cost.total;
    }
    if (entry.type === "message" && entry.message.role === "assistant") {
      const prompt = entry.message.usage.input + entry.message.usage.cacheRead + entry.message.usage.cacheWrite;
      cacheHit = prompt > 0 ? entry.message.usage.cacheRead / prompt * 100 : undefined;
    }
  }
  return { ...totals, cacheHit };
}

export interface FooterState {
  folder: string;
  branch?: string;
  sessionName?: string;
  contextPercent?: number | null;
  contextWindow: number;
  autoCompact: boolean;
  usage: ReturnType<typeof summarizeUsage>;
  statuses: string[];
}

export interface WidthTools {
  visibleWidth(text: string): number;
  truncateToWidth(text: string, width: number, ellipsis?: string): string;
}

export function renderFooter(state: FooterState, terminalWidth: number, theme: Pick<Theme, "fg">, tools: WidthTools): string[] {
  const width = Math.max(0, terminalWidth - 1);
  const { visibleWidth, truncateToWidth } = tools;
  const fit = (text: string, size = width) => truncateToWidth(text, Math.max(0, size), "…");
  const muted = (text: string) => theme.fg("muted", text);
  const accent = (text: string) => theme.fg("accent", text);
  const separator = muted(" · ");
  const field = (name: string, value: string) => muted(`${name} `) + value;

  const wrap = (fields: string[], size = width, joiner = separator) => {
    const lines: string[] = [];
    let line = "";
    for (const item of fields) {
      const next = line ? line + joiner + item : item;
      if (visibleWidth(next) > size && line) {
        lines.push(fit(line, size));
        line = item;
      } else line = next;
    }
    if (line) lines.push(fit(line, size));
    return lines;
  };
  const align = (left: string, right: string) => left + " ".repeat(Math.max(0, width - visibleWidth(left) - visibleWidth(right))) + right;
  const columns = (left: string[], right: string[], leftSeparator = separator) => {
    if (visibleWidth(left.join(leftSeparator)) + visibleWidth(right.join(separator)) + 2 <= width) {
      return [align(left.join(leftSeparator), right.join(separator))];
    }
    // Keep all metrics readable on small terminals rather than clipping a column.
    if (width < 80) return [...wrap(left, width, leftSeparator), ...wrap(right).map(line => align("", line))];
    const leftWidth = Math.min(48, Math.floor(width * 0.45));
    const rightWidth = width - leftWidth - 2;
    const leftLines = wrap(left, leftWidth, leftSeparator);
    const rightLines = wrap(right, rightWidth);
    return Array.from({ length: Math.max(leftLines.length, rightLines.length) }, (_, i) => align(leftLines[i] ?? "", rightLines[i] ?? ""));
  };

  let location = accent(sanitize(state.folder));
  if (state.branch) location += separator + sanitize(state.branch);
  if (state.sessionName) location += separator + muted(sanitize(state.sessionName));
  const percent = state.contextPercent;
  let contextValue = `${percent == null ? "?" : percent.toFixed(1) + "%"} / ${formatTokens(state.contextWindow)}`;
  if (percent != null && percent > 90) contextValue = theme.fg("error", contextValue);
  else if (percent != null && percent > 70) contextValue = theme.fg("warning", contextValue);
  const context = field("Context", contextValue);
  const compact = muted(state.autoCompact ? "Auto compact" : "Auto compact off");
  const cost = field("Cost", `$${state.usage.cost.toFixed(3)}`);
  const usage = state.usage;
  const lines = columns([location], [
    cost,
    muted("Tokens: ") + field("in", formatTokens(usage.input)),
    field("out", formatTokens(usage.output)),
  ]);
  lines.push(...columns([context, compact], [
    muted("Cache: ") + field("read", formatTokens(usage.cacheRead)),
    field("write", formatTokens(usage.cacheWrite)),
    field("hit", usage.cacheHit == null ? "?" : `${usage.cacheHit.toFixed(1)}%`),
  ], muted(" • ")));
  // Extension statuses may already contain intentional theme styling.
  if (state.statuses.length) lines.push(...wrap(state.statuses.map(text => text.replace(/[\r\n\t]/g, " "))));
  // Keep a full unshaded row between the composer (or its menu) and the footer.
  return ["", ...lines.map(line => line + (terminalWidth > 0 ? " " : ""))];
}
