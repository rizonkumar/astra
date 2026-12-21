"use client";

import { EyeOffIcon, WrenchIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { getModelLabel, NO_TOOLS_MESSAGE } from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";

import type { PendingImage } from "../hooks/use-image-attachments";

interface ComposerImagesProps {
  images: PendingImage[];
  onRemove: (key: string) => void;
}

/**
 * Thumbnails of the images about to be sent, with upload progress. Each is
 * removable with its button, or with Backspace / Delete while focused.
 */
export const ComposerImages = ({ images, onRemove }: ComposerImagesProps) => (
  <ul aria-label="Attached images" className="flex flex-wrap gap-1.5 px-2 pt-2">
    {images.map((image) => {
      const uploading = !image.attachment;
      return (
        <li
          key={image.key}
          tabIndex={0}
          aria-label={`${image.name}${uploading ? `, uploading ${Math.round(image.progress * 100)}%` : ""}. Press Delete to remove.`}
          onKeyDown={(event) => {
            if (event.key === "Backspace" || event.key === "Delete") {
              event.preventDefault();
              onRemove(image.key);
            }
          }}
          className="group border-border focus-visible:outline-ring relative size-14 overflow-hidden rounded-sm border focus-visible:outline-2"
        >
          {/* Local object URL: next/image can't optimize it. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={image.previewUrl}
            alt={image.name}
            className={cn(
              "size-full object-cover transition-opacity duration-(--duration-fast)",
              uploading && "opacity-50",
            )}
          />
          {uploading && (
            <div
              aria-hidden
              className="bg-background/60 absolute inset-x-1 bottom-1 h-1 overflow-hidden rounded-full"
            >
              <div
                className="bg-foreground h-full origin-left transition-transform duration-(--duration-fast)"
                style={{
                  transform: `scaleX(${Math.max(image.progress, 0.05)})`,
                }}
              />
            </div>
          )}
          <button
            type="button"
            tabIndex={-1}
            onClick={() => onRemove(image.key)}
            aria-label={`Remove ${image.name}`}
            className="bg-background/80 text-foreground hover:bg-background absolute top-0.5 right-0.5 flex size-5 items-center justify-center rounded-xs opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:size-7 pointer-coarse:opacity-100"
          >
            <XIcon aria-hidden className="size-3" />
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
}: VisionWarningProps) => (
  <div
    role="status"
    className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 px-3 pt-2 text-[12px]"
  >
    <EyeOffIcon aria-hidden className="text-warning size-3.5 shrink-0" />
    <span>This model can&apos;t see images.</span>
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
