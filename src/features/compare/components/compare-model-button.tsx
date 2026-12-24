"use client";

import { ColumnsIcon, XIcon } from "lucide-react";
import { useState } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ModelPicker } from "@/features/settings/components/model-picker";
import { cn } from "@/lib/utils";

/**
 * Next to a new thread's branch: gives the task to a second model too. Off,
 * it is one quiet button; on, the second model with a way to take it out.
 */
export const CompareModelButton = ({
  chatModel,
  value,
  onChange,
  className,
}: {
  chatModel: string;
  value: string | null;
  onChange: (modelRef: string | null) => void;
  className: string;
}) => {
  const [open, setOpen] = useState(false);

  if (value === null) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => {
              // Starts as the same model, with the list open to pick another.
              onChange(chatModel);
              setOpen(true);
            }}
            className={className}
          >
            <ColumnsIcon />
            <span className="truncate">Compare models</span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-64">
          Give the task to two models at once, each on its own branch. Compare
          the results and keep one.
        </TooltipContent>
      </Tooltip>
    );
  }

  return (
    <span
      role="group"
      aria-label="Second model"
      className="bg-muted/60 flex h-7 min-w-0 items-center rounded-md pointer-coarse:h-10"
    >
      <span className="text-muted-foreground flex shrink-0 items-center gap-1.5 pr-0.5 pl-1.5 text-[13px]">
        <ColumnsIcon aria-hidden className="size-3.5" />
        vs
      </span>
      <ModelPicker
        purpose="chat"
        plain
        value={value}
        onChange={onChange}
        open={open}
        onOpenChange={setOpen}
        className="text-foreground rounded-md px-1.5 text-[13px]"
      />
      <button
        type="button"
        title="Use one model"
        aria-label="Use one model"
        onClick={() => onChange(null)}
        className={cn(
          "text-muted-foreground hover:text-foreground focus-visible:outline-ring flex h-full w-7 shrink-0 items-center justify-center rounded-md focus-visible:outline-2 pointer-coarse:w-10",
        )}
      >
        <XIcon className="size-3.5" />
      </button>
    </span>
  );
};
