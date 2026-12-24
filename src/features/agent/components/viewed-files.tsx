"use client";

import { EyeIcon, SquareCheckIcon, SquareIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { CommandKbd } from "@/features/workbench/components/keybinding-kbd";
import { cn } from "@/lib/utils";

/** Says the reader is done with the file above whose diff it is. */
export const ViewedButton = ({
  on,
  onToggle,
}: {
  on: boolean;
  onToggle: () => void;
}) => {
  const Icon = on ? SquareCheckIcon : SquareIcon;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-pressed={on}
          onClick={onToggle}
          className={cn(
            "text-muted-foreground pointer-coarse:h-10",
            on && "bg-muted text-foreground",
          )}
        >
          <Icon className="size-3.5" />
          Viewed
        </Button>
      </TooltipTrigger>
      <TooltipContent className="flex items-center gap-2">
        {on ? "Mark as not viewed" : "Mark as viewed and fold it"}
        <CommandKbd id="diff.toggleViewed" />
      </TooltipContent>
    </Tooltip>
  );
};

/** Beside a viewed file in the list of changed files. */
export const ViewedMark = () => (
  <span
    title="Viewed"
    className="text-faint-foreground flex shrink-0 items-center"
  >
    <EyeIcon aria-hidden className="size-3.5 stroke-[1.5]" />
    <span className="sr-only">Viewed</span>
  </span>
);

/** "3 of 8 viewed", above the list of changed files. */
export const ViewedProgress = ({
  count,
  total,
}: {
  count: number;
  total: number;
}) => (
  <p
    role="status"
    className="text-faint-foreground shrink-0 px-3 pt-1.5 text-[11px] tabular-nums"
  >
    {count} of {total} viewed
  </p>
);
