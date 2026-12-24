import type { ReactNode, Ref } from "react";

import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** A small icon action in a message footer, with a tooltip. */
export const FooterAction = ({
  label,
  onClick,
  pressed,
  disabled,
  children,
  ...data
}: {
  "data-edit-prompt"?: string;
  ref?: Ref<HTMLButtonElement>;
  label: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        {...data}
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          "text-faint-foreground hover:text-foreground size-6 rounded-md pointer-coarse:size-10",
          pressed && "text-foreground bg-muted",
        )}
      >
        {children}
      </Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
);
