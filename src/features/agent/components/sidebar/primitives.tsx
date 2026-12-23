"use client";

import Link from "next/link";
import { type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { shortRelativeTime } from "../../lib/relative-time";

/** Thread links the ↑/↓ keys move between. */
export const THREAD_LINK = "data-thread-link";

export const rowBase =
  "focus-visible:outline-ring flex min-w-0 items-center rounded-md transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2";
export const rowIdle =
  "text-muted-foreground hover:bg-muted/60 hover:text-foreground";
export const rowActive = "bg-muted text-foreground";

export const NavRow = ({
  icon,
  label,
  active,
  href,
  onClick,
  trailing,
}: {
  icon: ReactNode;
  label: string;
  active?: boolean;
  href?: string;
  onClick?: () => void;
  trailing?: ReactNode;
}) => {
  const className = cn(
    rowBase,
    "group/nav h-8 w-full gap-2.5 px-2 text-left text-[13.5px] pointer-coarse:h-10 [&_svg.lucide]:size-4",
    active ? rowActive : rowIdle,
  );
  const body = (
    <>
      <span className="flex size-4 shrink-0 items-center justify-center">
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {trailing}
    </>
  );
  return href ? (
    <Link
      href={href}
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={className}
    >
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={className}>
      {body}
    </button>
  );
};

export const GroupLabel = ({
  children,
  count,
}: {
  children: ReactNode;
  count?: number;
}) => (
  <h3 className="text-faint-foreground flex h-7 items-center gap-1.5 px-2 text-[11.5px] font-medium">
    {children}
    {count !== undefined && (
      <span className="font-mono tabular-nums">{count}</span>
    )}
  </h3>
);

/**
 * A thread's title on one line, with what tells it from another thread of the
 * same name. A long title gives way first, so the detail can be read.
 */
export const RowTitle = ({
  detail,
  className,
  children,
}: {
  detail?: string;
  className?: string;
  children: ReactNode;
}) =>
  detail ? (
    <span className={cn("flex min-w-0", className)}>
      <span className="min-w-0 truncate">{children}</span>
      <span className="text-faint-foreground max-w-[60%] shrink-0 truncate font-normal whitespace-pre">
        {` · ${detail}`}
      </span>
    </span>
  ) : (
    <span className={cn("min-w-0 truncate", className)}>{children}</span>
  );

/** "Fix login · on a phone", for a row's tooltip. */
export const titleWithDetail = (title: string, detail?: string) =>
  detail ? `${title} · ${detail}` : title;

/** Time on a row; hidden while the row's ⋯ button shows in its place. */
export const RowTime = ({ at, now }: { at: number; now: number }) => (
  <time
    dateTime={new Date(at).toISOString()}
    className="text-faint-foreground shrink-0 text-right font-mono text-[11px] tabular-nums group-data-[menu-open]/row:opacity-0 group-focus-within/row:pointer-fine:opacity-0 group-hover/row:pointer-fine:opacity-0"
  >
    {shortRelativeTime(at, now)}
  </time>
);
