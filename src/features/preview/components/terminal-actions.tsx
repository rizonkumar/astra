"use client";

import { CheckIcon, CopyIcon, SearchIcon } from "lucide-react";
import { toast } from "sonner";

import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { useShortcutText } from "@/features/workbench/components/keybinding-kbd";
import { useCopy } from "@/hooks/use-copy";

/** What a toolbar can do with a terminal. */
export interface TerminalControls {
  find: () => void;
  /** Everything it printed. */
  text: () => string;
}

/** Find and Copy all, for the toolbar over a terminal. */
export const TerminalActions = ({
  getControls,
  disabled,
  className,
}: {
  getControls: () => TerminalControls | null | undefined;
  disabled?: boolean;
  className?: string;
}) => {
  const shortcut = useShortcutText("terminal.find");
  const { copied, copy } = useCopy({
    onError: () => toast.error("Couldn't copy. Allow clipboard access."),
  });
  return (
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
        onClick={() => {
          const text = getControls()?.text();
          if (text) void copy(text);
          else toast("Nothing to copy yet.");
        }}
      >
        {copied ? (
          <CheckIcon className="size-3.5 stroke-[1.5]" />
        ) : (
          <CopyIcon className="size-3.5 stroke-[1.5]" />
        )}
      </IconButton>
      <span role="status" className="sr-only">
        {copied ? "Copied" : ""}
      </span>
    </>
  );
};
