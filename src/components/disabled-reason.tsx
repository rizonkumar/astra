"use client";

import type { ReactNode } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * Says why a control is disabled. A disabled button gets no pointer or focus
 * events, so the tooltip hangs on a focusable wrapper instead. With no
 * reason, the control renders as is.
 */
export const DisabledReason = ({
  reason,
  children,
  side,
}: {
  /** Why it can't be used right now, or null/undefined when it can. */
  reason: string | null | undefined | false;
  children: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
}) => {
  if (!reason) return children;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          className="focus-visible:outline-ring inline-flex rounded-sm outline-none focus-visible:outline-2"
        >
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent side={side}>{reason}</TooltipContent>
    </Tooltip>
  );
};
