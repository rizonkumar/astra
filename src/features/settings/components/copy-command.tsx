"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import { toast } from "sonner";

import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { useCopy } from "@/hooks/use-copy";

/** A one-line shell command with a copy button. */
export const CopyCommand = ({ command }: { command: string }) => {
  const { copied, copy } = useCopy({
    onError: () => toast.error("Couldn't copy to the clipboard"),
  });

  return (
    <div className="bg-muted/40 flex h-8 items-center gap-2 rounded-sm border pr-1 pl-2.5 pointer-coarse:h-11">
      <code className="min-w-0 flex-1 truncate font-mono text-[12px]">
        {command}
      </code>
      <IconButton
        type="button"
        size="icon-xs"
        onClick={() => void copy(command)}
        className="pointer-coarse:size-10"
        label={copied ? "Copied" : `Copy "${command}"`}
      >
        {copied ? (
          <CheckIcon className="text-success size-3.5 stroke-[1.5]" />
        ) : (
          <CopyIcon className="size-3.5 stroke-[1.5]" />
        )}
      </IconButton>
    </div>
  );
};
