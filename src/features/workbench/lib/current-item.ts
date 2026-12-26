import type { OutlineItem } from "@/features/editor/lib/editor-commands";

/** The innermost item the line is in: the last to start whose end isn't past. */
export const currentItem = (items: OutlineItem[], line: number) =>
  items.findLast(
    (item) =>
      item.line <= line && (item.endLine === undefined || line <= item.endLine),
  ) ?? null;
