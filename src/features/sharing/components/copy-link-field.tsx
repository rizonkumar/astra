"use client";

import { CheckIcon, CopyIcon, ExternalLinkIcon } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { IconButton } from "@/features/projects/components/workspace/icon-button";

const COPIED_MS = 1600;

/** A share link to copy or open. */
export const CopyLinkField = ({
  url,
  openLabel,
}: {
  url: string;
  openLabel: string;
}) => {
  const fieldId = useId();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(id);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      toast.error("Couldn't copy. Select the link and copy it.");
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={fieldId} className="sr-only">
        Share link
      </Label>
      <div className="flex gap-1.5">
        <Input
          id={fieldId}
          readOnly
          value={url}
          onFocus={(event) => event.currentTarget.select()}
          className="font-mono text-xs md:text-xs"
        />
        <IconButton
          type="button"
          variant="outline"
          className="size-8 pointer-coarse:size-10"
          label={copied ? "Link copied" : "Copy link"}
          onClick={() => void copy()}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
        </IconButton>
      </div>
      <span aria-live="polite" className="sr-only">
        {copied ? "Link copied" : ""}
      </span>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-muted-foreground hover:text-foreground focus-visible:outline-ring inline-flex w-fit items-center gap-1 rounded-sm text-xs underline-offset-2 hover:underline focus-visible:outline-2 pointer-coarse:min-h-10"
      >
        <ExternalLinkIcon className="size-3.5" aria-hidden />
        {openLabel}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    </div>
  );
};
