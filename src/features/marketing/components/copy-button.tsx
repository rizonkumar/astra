"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useCopy } from "@/hooks/use-copy";

const onCopyError = () =>
  toast.error("Couldn't copy. Select the command instead.");

/** Copies a shell command; the icon confirms for two seconds. */
export const CopyButton = ({ value }: { value: string }) => {
  const { copied, copy } = useCopy({ resetMs: 2_000, onError: onCopyError });

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      onClick={() => void copy(value)}
      aria-label={copied ? "Copied" : "Copy command"}
    >
      {copied ? <CheckIcon className="text-success" /> : <CopyIcon />}
    </Button>
  );
};
