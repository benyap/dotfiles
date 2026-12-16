import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, type TUI } from "@earendil-works/pi-tui";

// Owns only the startup widget. No editor, footer, or working UI changes.
export function createStartupWidget(tui: TUI, theme: Theme, label: string, loading: boolean) {
  let frame = 0;
  let disposed = false;
  const water = [
    "▁▂▃▂▁▂▃▂▁▂▃▂▁▂▃▂▁▂▃",
    "▂▃▂▁▂▃▂▁▂▃▂▁▂▃▂▁▂▃▂",
    "▃▂▁▂▃▂▁▂▃▂▁▂▃▂▁▂▃▂▁",
    "▂▁▂▃▂▁▂▃▂▁▂▃▂▁▂▃▂▁▂",
  ];
  const timer = loading ? setInterval(() => {
    if (disposed) return;
    frame = (frame + 1) % water.length;
    tui.requestRender();
  }, 180) : undefined;
  timer?.unref?.();
  return {
    render(width: number): string[] {
      const rows: [string, "warning" | "success" | "accent" | "muted" | "text"][] = [
        ["█", "warning"], ["▟█▙", "warning"], ["▟███▙", "warning"],
        ["▟█████▙", "warning"], ["▟███████▙", "warning"],
        ["▜█████████████▛", "success"], ["▜███████████▛", "success"],
        [water[frame], "accent"], ["F I R S T M A T E", "accent"],
        ["", "text"], [label, loading ? "muted" : "text"],
      ];
      const available = Math.max(0, Math.floor(width));
      return [...rows.map(([text, color]) => {
        const clipped = truncateToWidth(text, available, "");
        const left = Math.max(0, Math.floor((available - visibleWidth(clipped)) / 2));
        return " ".repeat(left) + theme.fg(color, clipped);
      }), ""];
    },
    invalidate() {},
    dispose() {
      disposed = true;
      if (timer) clearInterval(timer);
    },
  };
}
