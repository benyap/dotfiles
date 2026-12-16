import { CustomEditor } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, type TuiMouseEvent } from "@earendil-works/pi-tui";
import { withMenuEllipses } from "./menu.ts";

const BOTTOM_BORDER = "\u0000friendly-ui-bottom-border\u0000";

/** Shaded composer with a separate, unshaded accent border and model row. */
export class PanelEditor extends CustomEditor {
  shade: (text: string) => string = text => text;
  metadata: () => string = () => "";
  selection: (text: string) => string = text => text;
  private menuContentWidth = 1;
  private selectedMenuRow?: string;
  private panel = false;
  private bodyRows = 0;
  private hiddenAbove = 0;
  private hiddenBelow = 0;

  protected renderTopBorder(width: number, hiddenLineCount: number): string {
    this.hiddenAbove = hiddenLineCount;
    return super.renderTopBorder(width, hiddenLineCount);
  }

  protected renderBottomBorder(width: number, hiddenLineCount: number): string {
    if (!this.panel) return super.renderBottomBorder(width, hiddenLineCount);
    this.hiddenBelow = hiddenLineCount;
    return BOTTOM_BORDER;
  }

  renderMenuSelection(text: string): string {
    const fitted = truncateToWidth(text, this.menuContentWidth, "");
    const rendered = this.selection(fitted + " ".repeat(Math.max(0, this.menuContentWidth - visibleWidth(fitted))));
    this.selectedMenuRow = rendered;
    return rendered;
  }

  render(width: number): string[] {
    this.panel = width >= 8;
    const nativeWidth = this.panel ? width - 2 : Math.max(4, width);
    const nativePadding = Math.min(this.getPaddingX(), Math.max(0, Math.floor((nativeWidth - 1) / 2)));
    this.menuContentWidth = Math.max(1, nativeWidth - nativePadding * 2);
    // Native wrapping cannot fit a two-column glyph into a one-column layout.
    if (!this.panel) return withMenuEllipses(this, () => super.render(Math.max(4, width)))
      .map(line => truncateToWidth(line, Math.max(0, width), ""));

    const innerWidth = width - 2;
    this.selectedMenuRow = undefined;
    const lines = withMenuEllipses(this, () => super.render(innerWidth));
    const bottom = lines.indexOf(BOTTOM_BORDER);
    this.bodyRows = bottom - 1;
    // Explicitly reset the background before the border. Shade only the interior.
    const side = "\x1b[49m" + this.borderColor("┃");
    const row = (text: string) => side + this.shade(text) + "\x1b[49m ";
    const blank = row(" ".repeat(innerWidth));
    const padding = Math.min(this.getPaddingX(), Math.max(0, Math.floor((innerWidth - 1) / 2)));
    const indicators = [
      this.hiddenAbove > 0 ? `↑ ${this.hiddenAbove} more` : "",
      this.hiddenBelow > 0 ? `↓ ${this.hiddenBelow} more` : "",
    ].filter(Boolean).join(" · ");
    const metadata = this.metadata() + (indicators ? ` · ${indicators}` : "");
    const fitted = truncateToWidth(metadata, Math.max(1, innerWidth - padding * 2), "…");
    const modelRow = " ".repeat(padding) + fitted + " ".repeat(Math.max(0, innerWidth - padding - visibleWidth(fitted)));
    // Equal outer padding around the prompt + gap + metadata group. A flat
    // bottom avoids the partial-cell shading caused by the previous half-block lip.
    const result = [blank, ...lines.slice(1, bottom).map(row), blank, row(modelRow), blank];
    // Native menu rows can be shorter than the input. Fill every row to the same
    // interior width, and apply selection across the outer padding as well.
    const menu = lines.slice(bottom + 1);
    result.push(...menu.map(line => {
      const selected = this.selectedMenuRow !== undefined && line.includes(this.selectedMenuRow);
      // Remove the inner selection style before applying one full-row style.
      // Its closing background reset otherwise leaves the last padding cells unshaded.
      const content = selected ? line.replace(/\x1b\[[0-9;]*m/g, "") : line;
      const fitted = truncateToWidth(content, innerWidth, "");
      const filled = fitted + " ".repeat(Math.max(0, innerWidth - visibleWidth(fitted)));
      return side + (selected ? this.selection(filled) : this.shade(filled)) + "\x1b[49m ";
    }));
    if (menu.length) result.push(blank);
    return result;
  }

  handleMouse(event: TuiMouseEvent) {
    if (!this.panel) return super.handleMouse(event);
    const menuStart = this.bodyRows + 4;
    let y = event.y;
    if (y >= menuStart) y -= 2;
    else if (y === 0) y = 1;
    else if (y === this.bodyRows + 1) y = this.bodyRows;
    else if (y > this.bodyRows + 1) y = this.bodyRows + 1;
    return super.handleMouse({
      ...event, x: event.x - 1, y,
      width: Math.max(1, event.width - 2), height: Math.max(1, event.height - 2),
    });
  }
}
