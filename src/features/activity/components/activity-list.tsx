"use client";

import {
  CheckIcon,
  CircleAlertIcon,
  CircleHelpIcon,
  CirclePauseIcon,
  InboxIcon,
} from "lucide-react";
import { useRef, type KeyboardEvent } from "react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useNow } from "@/features/agent/hooks/use-now";
import { shortRelativeTime } from "@/features/agent/lib/relative-time";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

import { useActivity } from "../hooks/use-activity";
import type { ActivityItem } from "../lib/activity";

const GLYPHS = {
  waiting: <CircleHelpIcon className="text-warning" />,
  completed: <CheckIcon className="text-muted-foreground" />,
  failed: <CircleAlertIcon className="text-destructive" />,
  interrupted: <CirclePauseIcon className="text-muted-foreground" />,
  budget: <CirclePauseIcon className="text-muted-foreground" />,
};

const Row = ({
  item,
  now,
  onOpen,
}: {
  item: ActivityItem;
  now: number;
  onOpen: () => void;
}) => (
  <li>
    <button
      type="button"
      onClick={onOpen}
      className="hover:bg-muted/60 focus-visible:outline-ring flex w-full min-w-0 items-start gap-2.5 rounded-md px-2 py-2 text-left transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2"
    >
      <span
        aria-hidden
        className="flex h-5 shrink-0 items-center [&_svg]:size-4 [&_svg]:stroke-[1.75]"
      >
        {GLYPHS[item.kind]}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2 text-[13px] leading-5">
          <span
            title={item.title}
            className={cn(
              "min-w-0 flex-1 truncate",
              item.unread ? "font-medium" : "text-muted-foreground",
            )}
          >
            {item.title}
          </span>
          <time
            dateTime={new Date(item.happenedAt).toISOString()}
            title={formatDateTime(item.happenedAt)}
            className="text-faint-foreground shrink-0 text-[11px] tabular-nums"
          >
            {shortRelativeTime(item.happenedAt, now)}
          </time>
          {/* The place is kept, so read and unread rows line up. */}
          <span className="flex size-1.5 shrink-0">
            {item.unread && (
              <span
                role="img"
                aria-label="Unread"
                className="bg-foreground size-1.5 rounded-full"
              />
            )}
          </span>
        </span>
        <span className="text-muted-foreground truncate text-xs leading-5">
          {[item.label, item.scheduled && "Scheduled", item.projectName]
            .filter(Boolean)
            .join(" · ")}
        </span>
        {item.summary && (
          <span className="text-faint-foreground line-clamp-2 text-xs leading-[1.45] wrap-anywhere">
            {item.summary}
          </span>
        )}
      </span>
    </button>
  </li>
);

const Loading = () => (
  <div role="status" aria-label="Loading activity" className="p-1">
    {["w-2/3", "w-1/2", "w-3/5"].map((width) => (
      <div key={width} className="flex items-start gap-2.5 px-2 py-2.5">
        <Skeleton className="size-4 rounded-full" />
        <div className="flex flex-1 flex-col gap-2 pt-0.5">
          <Skeleton className={cn("h-3", width)} />
          <Skeleton className="h-2.5 w-1/3" />
        </div>
      </div>
    ))}
  </div>
);

/**
 * ↑/↓, Home and End move between the rows. For the popover around the list:
 * the focus starts on it, as the rows load after it opens.
 */
export const moveActivityFocus = (event: KeyboardEvent<HTMLElement>) => {
  const rows = [
    ...event.currentTarget.querySelectorAll<HTMLElement>("li > button"),
  ];
  const at = rows.indexOf(document.activeElement as HTMLElement);
  const target = {
    ArrowDown: at + 1,
    ArrowUp: at - 1,
    Home: 0,
    End: rows.length - 1,
  }[event.key];
  if (target === undefined) return;
  event.preventDefault();
  rows[target]?.focus();
};

/** The content of the Activity popover. */
export const ActivityList = ({
  titleId,
  onOpen,
}: {
  titleId: string;
  onOpen: (item: ActivityItem) => void;
}) => {
  const { items, markSeen } = useActivity();
  const now = useNow();
  const listRef = useRef<HTMLUListElement>(null);
  const unread = items?.filter((item) => item.unread) ?? [];

  return (
    <>
      <div className="flex h-10 shrink-0 items-center gap-2 border-b pr-1.5 pl-3">
        <h2 id={titleId} className="flex-1 text-[13px] font-medium">
          Activity
        </h2>
        {unread.length > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="text-muted-foreground pointer-coarse:h-9"
            onClick={() => {
              markSeen(unread);
              // This button goes away: focus stays in the list.
              listRef.current?.querySelector("button")?.focus();
            }}
          >
            Mark all as read
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {items === undefined ? (
          <Loading />
        ) : items.length === 0 ? (
          <EmptyState icon={InboxIcon}>
            Nothing yet. Runs that finish, fail or need you show up here.
          </EmptyState>
        ) : (
          <ul
            ref={listRef}
            aria-labelledby={titleId}
            className="flex flex-col gap-px p-1"
          >
            {items.map((item) => (
              <Row
                key={item.key}
                item={item}
                now={now}
                onOpen={() => {
                  markSeen([item]);
                  onOpen(item);
                }}
              />
            ))}
          </ul>
        )}
      </div>
    </>
  );
};
