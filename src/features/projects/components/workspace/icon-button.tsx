"use client";

import type { ComponentProps, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface IconButtonProps extends Omit<
  ComponentProps<typeof Button>,
  "children"
> {
  label: string;
  shortcut?: string;
  children: ReactNode;
}

/** 28px ghost icon button with a tooltip that doubles as its accessible name. */
export const IconButton = ({
  label,
  shortcut,
  className,
  children,
  ...props
}: IconButtonProps) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        className={cn(
          "text-muted-foreground hover:text-foreground size-7 rounded-sm [&_svg:not([class*='size-'])]:size-4",
          className,
        )}
        {...props}
      >
        {children}
      </Button>
    </TooltipTrigger>
    <TooltipContent>
      {label}
      {shortcut && <Kbd>{shortcut}</Kbd>}
    </TooltipContent>
  </Tooltip>
);
