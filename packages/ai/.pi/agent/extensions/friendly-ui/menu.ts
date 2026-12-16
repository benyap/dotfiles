import { sliceByColumn, visibleWidth, type SelectItem } from "@earendil-works/pi-tui";

/** Keep truncation dots inside the surrounding text style, without ANSI resets. */
export function truncateMenuText(text: string, width: number): string {
  if (width <= 0) return "";
  if (visibleWidth(text) <= width) return text;
  const dots = ".".repeat(Math.min(3, width));
  return sliceByColumn(text, 0, width - dots.length, true) + dots;
}

/** Fit display text to the native SelectList column budgets, not completion values. */
export function fitMenuItem(item: SelectItem, width: number, description: string | undefined, primaryColumnWidth: number) {
  const label = item.label || item.value;
  if (description && width > 40) {
    const columnWidth = Math.max(1, Math.min(primaryColumnWidth, width - 6));
    const fitted = truncateMenuText(label, Math.max(1, columnWidth - 2));
    const spacing = Math.max(1, columnWidth - visibleWidth(fitted));
    const descriptionWidth = width - 2 - visibleWidth(fitted) - spacing - 2;
    if (descriptionWidth > 10) {
      return { item: { ...item, label: fitted }, description: truncateMenuText(description, descriptionWidth) };
    }
  }
  return { item: { ...item, label: truncateMenuText(label, Math.max(0, width - 4)) }, description: undefined };
}

/** Scoped compatibility adapter for Pi 1.10's private list renderer. */
export function withMenuEllipses<T>(editor: object, render: () => T): T {
  // Pi exposes no editor option for description truncation. Adapt only this
  // editor's active list during rendering, leaving native input and items intact.
  const list = Reflect.get(editor, "autocompleteList");
  const original = list && Reflect.get(list, "renderItem");
  if (typeof original !== "function") return render();
  const hadOwn = Object.hasOwn(list, "renderItem");
  Reflect.set(list, "renderItem", function (item: SelectItem, selected: boolean, width: number, description: string | undefined, primaryColumnWidth: number) {
    const fitted = fitMenuItem(item, width, description, primaryColumnWidth);
    return original.call(list, fitted.item, selected, width, fitted.description, primaryColumnWidth);
  });
  try {
    return render();
  } finally {
    if (hadOwn) Reflect.set(list, "renderItem", original);
    else Reflect.deleteProperty(list, "renderItem");
  }
}
