"use client";

import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  EllipsisIcon,
} from "lucide-react";
import { type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useSeenThreads, type BoardThread } from "../../lib/thread-state";
import type { ColumnId } from "../../lib/thread-state";
import { useSettleThreads } from "../thread-actions";

const LANE_ICONS: Record<ColumnId, ReactNode> = {
  running: <CircleDashedIcon aria-hidden />,
  review: <CircleDotIcon aria-hidden />,
  done: <CircleCheckIcon aria-hidden />,
};

const LANE_EMPTY: Record<ColumnId, string> = {
  running: "Nothing running",
  review: "Nothing needs you",
  done: "Nothing done yet",
};

/**
 * One board lane: a quiet rounded surface with its own scroll, a header with
 * the lane's icon, count and ⋯ menu, then its cards.
 */
export const BoardLane = ({
  id,
  label,
  threads,
  solo,
  onSolo,
  children,
}: {
  id: ColumnId;
  label: string;
  threads: BoardThread[];
  /** The board shows only this lane. */
  solo: boolean;
  onSolo: (solo: boolean) => void;
  children: ReactNode;
}) => {
  const markManySeen = useSeenThreads((store) => store.markManySeen);
  const settleThreads = useSettleThreads();
  const settleable = threads.filter((thread) => thread.settleable);
  const settleAll = () => settleThreads(settleable.map((thread) => thread._id));
  return (
    <section
      aria-label={label}
      className="bg-sidebar flex min-h-0 min-w-0 flex-col rounded-xl md:max-h-full"
    >
      <header className="flex h-10 shrink-0 items-center gap-2 pr-1.5 pl-3">
        <span className="text-muted-foreground flex size-4 items-center justify-center [&_svg]:size-3.5 [&_svg]:stroke-[1.75]">
          {LANE_ICONS[id]}
        </span>
        <h2
          className={cn(
            "text-[13px] font-medium",
            threads.length === 0 && "max-md:text-muted-foreground",
          )}
        >
          {label}
        </h2>
        <span className="text-faint-foreground font-mono text-[12px] tabular-nums">
          {threads.length}
        </span>
        <span className="flex-1" />
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`${label} options`}
                  className="text-faint-foreground hover:text-foreground data-[state=open]:bg-muted size-7 pointer-coarse:size-10"
                >
                  <EllipsisIcon />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>Lane options</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onSelect={() => onSolo(!solo)}>
              {solo ? "Show all lanes" : `Show only ${label.toLowerCase()}`}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={threads.length === 0}
              onSelect={() =>
                markManySeen(
                  threads.map((thread) => ({
                    threadId: thread._id,
                    at: thread.updatedAt,
                  })),
                )
              }
            >
              Mark all as read
            </DropdownMenuItem>
            {settleable.length > 0 && (
              <DropdownMenuItem onSelect={settleAll}>
                Settle all {settleable.length}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      {threads.length === 0 ? (
        // Stacked on a phone an empty lane is only its header; side by side
        // it keeps a line so the column doesn't read as broken.
        <p className="text-faint-foreground flex h-24 items-center justify-center text-[12.5px] max-md:hidden">
          {LANE_EMPTY[id]}
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {children}
        </div>
      )}
    </section>
  );
};
