"use client";

import { Columns2Icon, WrapTextIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { CommandKbd } from "@/features/workbench/components/keybinding-kbd";
import { cn } from "@/lib/utils";

import { useDiffPreferences } from "../store/use-diff-preferences";

/** A small icon button above a diff. */
export const HeaderButton = ({
  label,
  command,
  onClick,
  disabled,
  pressed,
  children,
}: {
  label: string;
  /** A keybinding command whose current keys show in the tooltip. */
  command?: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  children: ReactNode;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={label}
        aria-pressed={pressed}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          "text-muted-foreground size-6 pointer-coarse:size-10 [&_svg]:size-3.5",
          pressed && "bg-muted text-foreground",
        )}
      >
        {children}
      </Button>
    </TooltipTrigger>
    <TooltipContent className="flex items-center gap-2">
      {label}
      {command && <CommandKbd id={command} />}
    </TooltipContent>
  </Tooltip>
);

/** Wraps long lines in every diff, or lets them scroll sideways. */
export const WrapButton = () => {
  const wrap = useDiffPreferences((store) => store.wrap);
  const setWrap = useDiffPreferences((store) => store.setWrap);
  return (
    <HeaderButton
      label="Wrap long lines"
      pressed={wrap}
      onClick={() => setWrap(!wrap)}
    >
      <WrapTextIcon />
    </HeaderButton>
  );
};

/** Shows the old and the new lines next to each other, in every diff with room. */
export const SplitButton = () => {
  const split = useDiffPreferences((store) => store.split);
  const setSplit = useDiffPreferences((store) => store.setSplit);
  return (
    <HeaderButton
      label="Side by side"
      pressed={split}
      onClick={() => setSplit(!split)}
    >
      <Columns2Icon />
    </HeaderButton>
  );
};
