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
  /** While disabled, the tooltip says why (a disabled button gets no hover, so it hangs on a wrapper). */
  disabledReason?: string;
  /** For a button that turns something on and off: whether it is on. */
  pressed?: boolean;
  children: ReactNode;
}

/** 28px ghost icon button with a tooltip that doubles as its accessible name. */
export const IconButton = ({
  label,
  shortcut,
  disabledReason,
  pressed,
  className,
  children,
  ...props
}: IconButtonProps) => {
  const explain = Boolean(props.disabled && disabledReason);
  const button = (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      aria-pressed={pressed}
      className={cn(
        "text-muted-foreground hover:text-foreground size-7 rounded-sm [&_svg:not([class*='size-'])]:size-4",
        pressed && "bg-muted text-foreground",
        className,
      )}
      {...props}
    >
      {children}
    </Button>
  );
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {explain ? (
          <span
            tabIndex={0}
            className="inline-flex rounded-sm outline-none focus-visible:outline-2"
          >
            {button}
          </span>
        ) : (
          button
        )}
      </TooltipTrigger>
      <TooltipContent>
        {explain ? (
          <span>
            {label}
            <span className="text-muted-foreground"> · {disabledReason}</span>
          </span>
        ) : (
          label
        )}
        {shortcut && !explain && <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
};
