import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

// Static decoration only. No startup outcome, editor, footer, or working UI.
export function createStartupWidget(theme: Theme) {
  let disposed = false;
  return {
    render(width: number): string[] {
      if (disposed) return [];
      const rows: [string, "warning" | "success" | "accent"][] = [
        ["█", "warning"], ["▟█▙", "warning"], ["▟███▙", "warning"],
        ["▟█████▙", "warning"], ["▟███████▙", "warning"],
        ["▜█████████████▛", "success"], ["▜███████████▛", "success"],
        ["▁▂▃▂▁▂▃▂▁▂▃▂▁▂▃▂▁▂▃", "accent"],
        ["F I R S T M A T E", "accent"],
      ];
      const available = Math.max(0, Math.floor(width));
      return [...rows.map(([text, color]) => {
        const clipped = truncateToWidth(text, available, "");
        const left = Math.max(0, Math.floor((available - visibleWidth(clipped)) / 2));
        return " ".repeat(left) + theme.fg(color, clipped);
      }), ""];
    },
    invalidate() {},
    dispose() { disposed = true; },
  };
}
