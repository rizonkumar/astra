"use client";

import { InboxIcon } from "lucide-react";
import { useId, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  rowBase,
  rowIdle,
} from "@/features/agent/components/sidebar/primitives";
import { cn } from "@/lib/utils";

import { useOpenActivity, useUnreadActivity } from "../hooks/use-activity";
import { ActivityList, moveActivityFocus } from "./activity-list";

const labelFor = (unread: number) =>
  unread > 0 ? `Activity, ${unread} unread` : "Activity";

const ActivityPopover = ({
  side = "bottom",
  align = side === "right" ? "start" : "end",
  onNavigate,
  children,
}: {
  side?: "bottom" | "right";
  align?: "start" | "end";
  onNavigate?: () => void;
  children: ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const openActivity = useOpenActivity();
  /** Opened something: focus belongs there, not back on the button. */
  const left = useRef(false);

  return (
    // Modal, so it also scrolls over the sidebar's sheet on a phone.
    <Popover open={open} onOpenChange={setOpen} modal>
      {children}
      <PopoverContent
        side={side}
        align={align}
        aria-labelledby={titleId}
        className="flex max-h-[min(32rem,var(--radix-popover-content-available-height))] w-[min(24rem,calc(100vw-1rem))] flex-col overflow-hidden p-0"
        onKeyDown={moveActivityFocus}
        onCloseAutoFocus={(event) => {
          if (left.current) event.preventDefault();
          left.current = false;
        }}
      >
        <ActivityList
          titleId={titleId}
          onOpen={(item) => {
            left.current = true;
            setOpen(false);
            onNavigate?.();
            openActivity(item);
          }}
        />
      </PopoverContent>
    </Popover>
  );
};

/** What happened while the user was away, behind an icon with an unread dot. */
export const ActivityButton = ({
  side,
  className,
}: {
  side?: "bottom" | "right";
  className?: string;
}) => {
  const unread = useUnreadActivity();
  return (
    <ActivityPopover side={side}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={labelFor(unread)}
              className={cn(
                "text-muted-foreground hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground",
                className,
              )}
            >
              <span className="relative">
                <InboxIcon className="size-4 stroke-[1.5]" />
                {unread > 0 && (
                  <span
                    aria-hidden
                    className="bg-foreground ring-sidebar absolute -top-0.5 -right-0.5 size-1.5 rounded-full ring-2"
                  />
                )}
              </span>
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side={side}>
          {unread > 0 ? `Activity · ${unread} unread` : "Activity"}
        </TooltipContent>
      </Tooltip>
    </ActivityPopover>
  );
};

/** The same as a row of the Agent sidebar. */
export const ActivityNavRow = ({ onNavigate }: { onNavigate: () => void }) => {
  const unread = useUnreadActivity();
  return (
    <ActivityPopover align="start" onNavigate={onNavigate}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={labelFor(unread)}
          className={cn(
            rowBase,
            rowIdle,
            "data-[state=open]:bg-muted data-[state=open]:text-foreground h-8 w-full gap-2.5 px-2 text-left text-[13.5px] pointer-coarse:h-10",
          )}
        >
          <span className="flex size-4 shrink-0 items-center justify-center">
            <InboxIcon className="size-4" />
          </span>
          <span className="min-w-0 flex-1 truncate">Activity</span>
          {unread > 0 && (
            <span className="text-foreground font-mono text-[11px] tabular-nums">
              {unread}
            </span>
          )}
        </button>
      </PopoverTrigger>
    </ActivityPopover>
  );
};
