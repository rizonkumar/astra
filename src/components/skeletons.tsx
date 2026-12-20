import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Fixed widths, so placeholders look like real names and never jump between renders. */
const WIDTHS = [62, 44, 78, 52, 36, 70, 48, 58];

const widthAt = (index: number) => `${WIDTHS[index % WIDTHS.length]}%`;

interface ListSkeletonProps {
  /** How many rows; match the usual count so the list doesn't jump. */
  rows?: number;
  /** A square placeholder before each row, for rows that start with an icon. */
  icon?: boolean;
  /** A second, shorter line under each row (a path, a time). */
  meta?: boolean;
  /** Row height: 28px IDE rows by default. */
  rowClassName?: string;
  className?: string;
  label?: string;
}

/**
 * Loading placeholder for lists of rows (files, commits, threads, branches,
 * settings rows): the shape of the final list, so nothing shifts when it
 * arrives.
 */
export const ListSkeleton = ({
  rows = 4,
  icon = false,
  meta = false,
  rowClassName,
  className,
  label = "Loading",
}: ListSkeletonProps) => (
  <div
    role="status"
    aria-label={label}
    aria-busy="true"
    className={cn("flex flex-col", className)}
  >
    {Array.from({ length: rows }, (_, index) => (
      <div
        key={index}
        className={cn(
          "flex min-w-0 items-center gap-2",
          meta ? "h-11" : "h-7",
          rowClassName,
        )}
      >
        {icon && <Skeleton className="size-3.5 shrink-0" />}
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Skeleton className="h-3" style={{ width: widthAt(index) }} />
          {meta && (
            <Skeleton
              className="h-2.5"
              style={{ width: widthAt(index + 3), maxWidth: "40%" }}
            />
          )}
        </div>
      </div>
    ))}
  </div>
);

/** Loading placeholder for a paragraph or a block of code. */
export const TextSkeleton = ({
  lines = 3,
  className,
  label = "Loading",
}: {
  lines?: number;
  className?: string;
  label?: string;
}) => (
  <div
    role="status"
    aria-label={label}
    aria-busy="true"
    className={cn("flex flex-col gap-2.5", className)}
  >
    {Array.from({ length: lines }, (_, index) => (
      <Skeleton key={index} className="h-3" style={{ width: widthAt(index) }} />
    ))}
  </div>
);
