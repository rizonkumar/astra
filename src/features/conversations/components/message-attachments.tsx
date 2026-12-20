"use client";

import { useQuery } from "convex/react";
import { useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { MessageAttachment } from "../types";

const formatBytes = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

interface MessageImagesProps {
  messageId: Id<"messages">;
  attachments: MessageAttachment[];
}

/** A sent message's images as a thumbnail grid; each opens a lightbox. */
export const MessageImages = ({
  messageId,
  attachments,
}: MessageImagesProps) => {
  const urls = useQuery(api.conversations.attachmentUrls, { messageId });
  const [open, setOpen] = useState<MessageAttachment | null>(null);
  const openUrl = open ? urls?.[open.storageId] : null;

  return (
    <>
      <ul aria-label="Attached images" className="flex flex-wrap gap-1.5">
        {attachments.map((attachment) => {
          const url = urls?.[attachment.storageId];
          return (
            <li key={attachment.storageId}>
              {url ? (
                <button
                  type="button"
                  onClick={() => setOpen(attachment)}
                  aria-label={`View ${attachment.name}`}
                  className="border-border hover:border-ring focus-visible:outline-ring block size-20 overflow-hidden rounded-sm border transition-colors duration-(--duration-fast) focus-visible:outline-2"
                >
                  {/* Signed Convex storage URL: next/image can't optimize it. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={url}
                    alt={attachment.name}
                    loading="lazy"
                    className="size-full object-cover"
                  />
                </button>
              ) : urls === undefined ? (
                <Skeleton className="size-20 rounded-sm" />
              ) : (
                <span className="border-border text-muted-foreground flex size-20 items-center justify-center rounded-sm border border-dashed p-1 text-center text-[11px]">
                  Image unavailable
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <Dialog
        open={open !== null}
        onOpenChange={(next) => !next && setOpen(null)}
      >
        <DialogContent className="gap-3 p-3 sm:max-w-[min(90vw,64rem)]">
          <div className="flex min-w-0 items-baseline gap-2 pr-10">
            <DialogTitle className="truncate font-mono text-[13px] font-normal tracking-normal">
              {open?.name}
            </DialogTitle>
            <DialogDescription className="text-[11px] tabular-nums">
              {open && formatBytes(open.size)}
            </DialogDescription>
          </div>
          {openUrl && open && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={openUrl}
              alt={open.name}
              className="bg-background max-h-[80dvh] w-full rounded-sm object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};
