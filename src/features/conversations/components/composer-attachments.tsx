"use client";

import { EyeOffIcon, FileTextIcon, WrenchIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getModelLabel, NO_TOOLS_MESSAGE } from "@/lib/ai/model-ref";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

import type { ComposerFile } from "../hooks/use-attachments";

interface ComposerFilesProps {
  files: ComposerFile[];
  onRemove: (key: string) => void;
}

/**
 * The files about to be sent, with upload progress: thumbnails for images,
 * named chips for the rest. Each is removable with its button, or with
 * Backspace / Delete while focused.
 */
export const ComposerFiles = ({ files, onRemove }: ComposerFilesProps) => (
  <ul aria-label="Attached files" className="flex flex-wrap gap-1.5 px-2 pt-2">
    {files.map((file) => {
      const uploading = !file.ready;
      const image = file.kind === "image";
      return (
        <li
          key={file.key}
          tabIndex={0}
          title={file.name}
          aria-label={`${file.name}${uploading ? `, uploading ${Math.round(file.progress * 100)}%` : ""}. Press Delete to remove.`}
          onKeyDown={(event) => {
            if (event.key === "Backspace" || event.key === "Delete") {
              event.preventDefault();
              onRemove(file.key);
            }
          }}
          className={cn(
            "group border-border focus-visible:outline-ring relative h-14 overflow-hidden rounded-sm border focus-visible:outline-2",
            image
              ? "w-14"
              : "hover:bg-muted/40 flex w-44 max-w-full items-center gap-2 pr-6 pl-2.5 max-sm:w-[calc(50%-0.1875rem)] pointer-coarse:pr-10",
          )}
        >
          {image ? (
            <>
              {file.url ? (
                // Local or signed URL: next/image can't optimize it.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={file.url}
                  alt={file.name}
                  className={cn(
                    "size-full object-cover transition-opacity duration-(--duration-fast)",
                    uploading && "opacity-50",
                  )}
                />
              ) : (
                <Skeleton className="size-full rounded-none" />
              )}
            </>
          ) : (
            <>
              <FileTextIcon
                aria-hidden
                className="text-muted-foreground size-4 shrink-0 stroke-[1.5]"
              />
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-[12px]">{file.name}</span>
                <span className="text-faint-foreground text-[11px] tabular-nums">
                  {uploading ? "Uploading…" : formatBytes(file.size)}
                </span>
              </span>
            </>
          )}
          {uploading && (
            <div
              aria-hidden
              className="bg-background/60 absolute inset-x-1 bottom-1 h-1 overflow-hidden rounded-full"
            >
              <div
                className="bg-foreground h-full origin-left transition-transform duration-(--duration-fast)"
                style={{
                  transform: `scaleX(${Math.max(file.progress, 0.05)})`,
                }}
              />
            </div>
          )}
          <button
            type="button"
            tabIndex={-1}
            onClick={() => onRemove(file.key)}
            title="Remove"
            aria-label={`Remove ${file.name}`}
            // On touch it takes taps further out than it is drawn.
            className="group/remove absolute top-0 right-0 flex items-start justify-end p-0.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:size-10 pointer-coarse:opacity-100"
          >
            <span className="bg-background/80 text-foreground group-hover/remove:bg-background flex size-5 items-center justify-center rounded-xs pointer-coarse:size-6">
              <XIcon aria-hidden className="size-3" />
            </span>
          </button>
        </li>
      );
    })}
  </ul>
);

interface VisionWarningProps {
  /** A vision model to offer instead, if any is available. */
  fallbackRef: string | null;
  onSwitch: (modelRef: string) => void;
}

/** Shown while images are attached but the selected model can't see them. */
export const VisionWarning = ({
  fallbackRef,
  onSwitch,
  message = "This model can't see images.",
}: VisionWarningProps & { message?: string }) => (
  <div
    role="status"
    className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 px-3 pt-2 text-[12px]"
  >
    <EyeOffIcon aria-hidden className="text-warning size-3.5 shrink-0" />
    <span>{message}</span>
    {fallbackRef && (
      <Button
        type="button"
        variant="outline"
        size="xs"
        onClick={() => onSwitch(fallbackRef)}
      >
        Switch to {getModelLabel(fallbackRef)}
      </Button>
    )}
  </div>
);

/** The chosen model can't call tools, which Agent and Plan mode need. */
export const ToolsWarning = ({
  fallbackRef,
  onSwitch,
  onAskMode,
}: VisionWarningProps & { onAskMode: () => void }) => (
  <div
    role="status"
    className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 px-3 pt-2 text-[12px]"
  >
    <WrenchIcon aria-hidden className="text-warning size-3.5 shrink-0" />
    <span>{NO_TOOLS_MESSAGE}</span>
    <Button type="button" variant="outline" size="xs" onClick={onAskMode}>
      Use Ask mode
    </Button>
    {fallbackRef && (
      <Button
        type="button"
        variant="outline"
        size="xs"
        onClick={() => onSwitch(fallbackRef)}
      >
        Switch to {getModelLabel(fallbackRef)}
      </Button>
    )}
  </div>
);
