"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

/** A one-line shell command with a copy button. */
export const CopyCommand = ({ command }: { command: string }) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timeout);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
    } catch {
      toast.error("Couldn't copy to the clipboard");
    }
  };

  return (
    <div className="bg-muted/40 flex h-8 items-center gap-2 rounded-sm border pr-1 pl-2.5 pointer-coarse:h-11">
      <code className="min-w-0 flex-1 truncate font-mono text-[12px]">
        {command}
      </code>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        onClick={copy}
        className="pointer-coarse:size-10"
        aria-label={copied ? "Copied" : `Copy "${command}"`}
      >
        {copied ? (
          <CheckIcon className="text-success size-3.5 stroke-[1.5]" />
        ) : (
          <CopyIcon className="size-3.5 stroke-[1.5]" />
        )}
      </Button>
    </div>
  );
};
