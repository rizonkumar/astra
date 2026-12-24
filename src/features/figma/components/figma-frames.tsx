"use client";

import { CircleAlertIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { FaFigma } from "react-icons/fa";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import type { ComposerFrame } from "@/features/conversations/hooks/use-attachments";
import { openSettings } from "@/features/settings/store/use-settings-dialog";
import { cn } from "@/lib/utils";

import { NEEDS_TOKEN } from "../lib/errors";
import { isReading, type FrameRead } from "../store/use-frame-reads";
import { useFigmaToken } from "./figma-settings";

const Card = ({
  label,
  title,
  status,
  thumbnail,
  onRemove,
}: {
  label: string;
  title: string;
  status: string;
  thumbnail: ReactNode;
  onRemove: () => void;
}) => (
  <li
    tabIndex={0}
    title={title}
    aria-label={`${label}, ${status}. Press Delete to remove.`}
    onKeyDown={(event) => {
      if (event.key === "Backspace" || event.key === "Delete") {
        event.preventDefault();
        onRemove();
      }
    }}
    className="group border-border hover:bg-muted/40 focus-visible:outline-ring relative flex h-14 w-52 max-w-full items-center gap-2.5 overflow-hidden rounded-sm border pr-6 transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:pr-9"
  >
    <span className="bg-muted/50 flex h-full w-14 shrink-0 items-center justify-center overflow-hidden border-r">
      {thumbnail}
    </span>
    <span className="flex min-w-0 flex-col">
      <span className="truncate text-[12px]">{title}</span>
      <span className="text-faint-foreground truncate text-[11px]">
        {status}
      </span>
    </span>
    <button
      type="button"
      tabIndex={-1}
      onClick={onRemove}
      title="Remove"
      aria-label={`Remove ${label}`}
      className="bg-background/80 text-foreground hover:bg-background absolute top-0.5 right-0.5 flex size-5 items-center justify-center rounded-xs opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:size-7 pointer-coarse:opacity-100"
    >
      <XIcon aria-hidden className="size-3" />
    </button>
  </li>
);

const Glyph = () => (
  <FaFigma aria-hidden className="text-muted-foreground size-4" />
);

const Picture = ({ url }: { url: ComposerFrame["url"] }) => {
  if (url === null) return <Glyph />;
  if (!url) return <Skeleton className="size-full rounded-none" />;
  return (
    // A signed storage URL: next/image can't optimize it.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="size-full object-cover object-top" />
  );
};

/** A link that couldn't be read: why, and the way on. Never blocks sending. */
const Failed = ({
  read,
  onRetry,
  onRemove,
}: {
  read: FrameRead;
  onRetry: () => void;
  onRemove: () => void;
}) => {
  const token = useFigmaToken();
  const needsToken = read.code !== undefined && NEEDS_TOKEN.has(read.code);
  const canRetry = !read.final && (read.code !== "no_token" || Boolean(token));
  return (
    <li className="text-muted-foreground flex items-start gap-2 text-[12px] leading-relaxed">
      <CircleAlertIcon
        aria-hidden
        className="text-warning mt-[3px] size-3.5 shrink-0 stroke-[1.5]"
      />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 break-words" title={read.url}>
          {read.message}
        </span>
        {needsToken && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => openSettings("providers", "figma")}
            className="pointer-coarse:h-9"
          >
            Open settings
          </Button>
        )}
        {canRetry && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={onRetry}
            className="pointer-coarse:h-9"
          >
            Retry
          </Button>
        )}
      </div>
      <button
        type="button"
        onClick={onRemove}
        title="Dismiss the Figma message"
        aria-label="Dismiss the Figma message"
        className="text-faint-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring flex size-5 shrink-0 items-center justify-center rounded-sm transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:size-9"
      >
        <XIcon aria-hidden className="size-3" />
      </button>
    </li>
  );
};

interface FigmaFramesProps {
  frames: ComposerFrame[];
  reads: FrameRead[];
  /** The message goes out once the frames are read. */
  waiting: boolean;
  onRemoveFrame: (frame: ComposerFrame) => void;
  onRemoveRead: (key: string) => void;
  onRetry: (read: FrameRead) => void;
}

/** The Figma frames of a draft: being read, ready to send, or refused. */
export const FigmaFrames = ({
  frames,
  reads,
  waiting,
  onRemoveFrame,
  onRemoveRead,
  onRetry,
}: FigmaFramesProps) => {
  const loading = reads.filter(isReading);
  const failed = reads.filter((read) => !isReading(read));
  return (
    <>
      {frames.length + loading.length > 0 && (
        <ul
          aria-label="Figma frames"
          className="flex flex-wrap gap-1.5 px-2 pt-2"
        >
          {frames.map((frame) => (
            <Card
              key={frame.key}
              label={`Figma frame ${frame.name}`}
              title={frame.name}
              status={frame.url === null ? "Figma, no picture" : "Figma frame"}
              thumbnail={<Picture url={frame.url} />}
              onRemove={() => onRemoveFrame(frame)}
            />
          ))}
          {loading.map((read) => (
            <Card
              key={read.key}
              label="Figma frame"
              title="Figma frame"
              status="Reading…"
              thumbnail={<Spinner className="size-4" />}
              onRemove={() => onRemoveRead(read.key)}
            />
          ))}
        </ul>
      )}
      <div
        role="status"
        className={cn(!waiting && failed.length === 0 && "sr-only")}
      >
        {waiting && (
          <p className="text-muted-foreground px-3 pt-2 text-[12px]">
            Sends when the frame is ready. Press send again to send without it.
          </p>
        )}
        {failed.length > 0 && (
          <ul
            aria-label="Figma links that can't be used"
            className="flex flex-col gap-1.5 px-3 pt-2"
          >
            {failed.map((read) => (
              <Failed
                key={read.key}
                read={read}
                onRetry={() => onRetry(read)}
                onRemove={() => onRemoveRead(read.key)}
              />
            ))}
          </ul>
        )}
        {!waiting && frames.length > 0 && (
          <span className="sr-only">
            {frames.length === 1
              ? "Figma frame ready"
              : `${frames.length} Figma frames ready`}
          </span>
        )}
      </div>
    </>
  );
};
