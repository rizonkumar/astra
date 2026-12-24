"use client";

import {
  CheckIcon,
  CopyIcon,
  EllipsisIcon,
  EraserIcon,
  SearchIcon,
} from "lucide-react";
import { useRef } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { useShortcutText } from "@/features/workbench/components/keybinding-kbd";
import { useCopy } from "@/hooks/use-copy";
import { cn } from "@/lib/utils";

/** What a toolbar can do with a terminal. */
export interface TerminalControls {
  find: () => void;
  /** Everything it printed. */
  text: () => string;
}

/**
 * Find and Copy all, for the toolbar over a terminal. With `clear` that too,
 * and in a narrow `@container/panel` all of them fold into one menu.
 */
export const TerminalActions = ({
  getControls,
  disabled,
  className,
  clear,
}: {
  getControls: () => TerminalControls | null | undefined;
  disabled?: boolean;
  className?: string;
  clear?: { label: string; disabled?: boolean; onClear: () => void };
}) => {
  const shortcut = useShortcutText("terminal.find");
  const { copied, copy } = useCopy({
    onError: () => toast.error("Couldn't copy. Allow clipboard access."),
  });
  const findsNext = useRef(false);
  const copyAll = () => {
    const text = getControls()?.text();
    if (text) void copy(text);
    else toast("Nothing to copy yet.");
  };
  const buttons = (
    <>
      <IconButton
        label="Find in terminal"
        shortcut={shortcut}
        className={className}
        disabled={disabled}
        onClick={() => getControls()?.find()}
      >
        <SearchIcon className="size-3.5 stroke-[1.5]" />
      </IconButton>
      <IconButton
        label={copied ? "Copied" : "Copy all"}
        className={className}
        disabled={disabled}
        onClick={copyAll}
      >
        {copied ? (
          <CheckIcon className="size-3.5 stroke-[1.5]" />
        ) : (
          <CopyIcon className="size-3.5 stroke-[1.5]" />
        )}
      </IconButton>
      {clear && (
        <IconButton
          label={clear.label}
          className={className}
          disabled={clear.disabled}
          onClick={clear.onClear}
        >
          <EraserIcon className="size-3.5 stroke-[1.5]" />
        </IconButton>
      )}
    </>
  );
  return (
    <>
      {clear ? (
        <>
          <div className="flex items-center gap-0.5 @max-lg/panel:hidden">
            {buttons}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Find, copy or clear"
                title="Find, copy or clear"
                className={cn(
                  "text-muted-foreground hover:text-foreground rounded-sm @lg/panel:hidden",
                  className,
                )}
              >
                <EllipsisIcon className="size-3.5 stroke-[1.5]" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              // Find opens once the menu has let go of focus.
              onCloseAutoFocus={(event) => {
                if (!findsNext.current) return;
                findsNext.current = false;
                event.preventDefault();
                getControls()?.find();
              }}
            >
              <DropdownMenuItem
                disabled={disabled}
                onSelect={() => {
                  findsNext.current = true;
                }}
              >
                <SearchIcon />
                Find in terminal
              </DropdownMenuItem>
              <DropdownMenuItem disabled={disabled} onSelect={copyAll}>
                <CopyIcon />
                Copy all
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={clear.disabled}
                onSelect={clear.onClear}
              >
                <EraserIcon />
                {clear.label}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      ) : (
        buttons
      )}
      <span role="status" className="sr-only">
        {copied ? "Copied" : ""}
      </span>
    </>
  );
};
