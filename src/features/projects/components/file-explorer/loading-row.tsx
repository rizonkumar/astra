import { Skeleton } from "@/components/ui/skeleton";

import { getRowPadding } from "./constants";

/** Name widths for placeholder rows, so they read like a real folder. */
const NAME_WIDTHS = [72, 56, 96, 64, 84, 48];

/**
 * Placeholder rows while a folder's entries load: an icon and a name in the
 * row's real place, so nothing shifts when they arrive. The root shows a
 * handful; an opened folder shows one.
 */
export const LoadingRow = ({
  level,
  rows = 1,
}: {
  level: number;
  rows?: number;
}) => (
  <div aria-hidden>
    {Array.from({ length: rows }, (_, index) => (
      <div
        key={index}
        className="flex h-(--tree-row) items-center gap-1.5"
        style={{ paddingLeft: getRowPadding(level, true) }}
      >
        <Skeleton className="size-3.5 shrink-0" />
        <Skeleton
          className="h-3"
          style={{ width: NAME_WIDTHS[index % NAME_WIDTHS.length] }}
        />
      </div>
    ))}
  </div>
);
