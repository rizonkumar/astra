"use client";

import { AtSignIcon } from "lucide-react";
import type { ReactNode } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { visibleCount } from "../lib/context-files";

export interface ContextItem {
  key: string;
  chip: ReactNode;
}

interface ContextRowProps {
  items: ContextItem[];
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  /** Icon-only "@" once something is attached, to leave room for chips. */
  compactButton: boolean;
  pickerOpen: boolean;
  onAddContext: () => void;
}

const ROW_CHIP =
  "text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring inline-flex h-6 shrink-0 items-center rounded-md text-[12px] pointer-coarse:h-8 leading-none transition-colors duration-(--duration-fast) focus-visible:outline-2";

/**
 * The composer's context row: "@ Add context" first, then a chip per file,
 * selection and the current file. Past three items it shows two and a
 * "+N more" chip that expands into a wrapping list. Every item is 24px tall,
 * so the row only grows by whole lines.
 */
export const ContextRow = ({
  items,
  expanded,
  onExpandedChange,
  compactButton,
  pickerOpen,
  onAddContext,
}: ContextRowProps) => {
  const shown = visibleCount(items.length, expanded);
  const hidden = items.length - shown;
  const collapsible = items.length > shown || expanded;

  const addButton = (
    <button
      type="button"
      data-context-add
      title="Add context"
      aria-label="Add context"
      aria-haspopup="listbox"
      aria-expanded={pickerOpen}
      onClick={onAddContext}
      className={cn(
        ROW_CHIP,
        "border-border border",
        compactButton
          ? "w-6 justify-center pointer-coarse:w-8"
          : "gap-1 px-1.5",
        pickerOpen && "bg-muted text-foreground",
      )}
    >
      <AtSignIcon aria-hidden className="size-3.5 stroke-[1.75]" />
      {!compactButton && <span>Add context</span>}
    </button>
  );

  return (
    <ul
      aria-label="Attached context"
      className="flex min-w-0 flex-wrap items-center gap-1 px-2.5 pt-2.5"
    >
      <li className="flex">
        {compactButton ? (
          <Tooltip>
            <TooltipTrigger asChild>{addButton}</TooltipTrigger>
            <TooltipContent side="top" sideOffset={8}>
              Add context <span className="text-muted-foreground">@</span>
            </TooltipContent>
          </Tooltip>
        ) : (
          addButton
        )}
      </li>
      {items.slice(0, shown).map((item) => (
        <li key={item.key} className="flex min-w-0">
          {item.chip}
        </li>
      ))}
      {collapsible && (
        <li className="flex">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => onExpandedChange(!expanded)}
            className={cn(ROW_CHIP, "px-1.5 tabular-nums")}
          >
            {expanded ? "Show less" : `+${hidden} more`}
          </button>
        </li>
      )}
    </ul>
  );
};
