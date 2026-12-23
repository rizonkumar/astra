"use client";

import { useQuery } from "convex/react";
import { FileTextIcon } from "lucide-react";
import { useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  isImageMimeType,
  shownAttachments,
} from "../../../../convex/lib/attachments";
import { formatBytes } from "../lib/format-bytes";
import type { MessageAttachment } from "../types";

interface MessageAttachmentsProps {
  messageId: Id<"messages">;
  attachments: MessageAttachment[];
}

/** A Figma frame goes by its own name, not its file's. */
const nameOf = ({ name, figma }: MessageAttachment) =>
  figma ? `Figma frame ${figma.name}` : name;

/**
 * A sent message's files: images as a thumbnail grid that opens a lightbox,
 * text files and PDFs as chips that open in a new tab.
 */
export const MessageAttachments = ({
  messageId,
  attachments,
}: MessageAttachmentsProps) => {
  const urls = useQuery(api.conversations.attachmentUrls, { messageId });
  const [open, setOpen] = useState<MessageAttachment | null>(null);
  const openUrl = open ? urls?.[open.storageId] : null;
  const shown = shownAttachments(attachments);
  const images = shown.filter((a) => isImageMimeType(a.mimeType));
  const files = shown.filter((a) => !isImageMimeType(a.mimeType));

  return (
    <>
      {files.length > 0 && (
        <ul
          aria-label="Attached files"
          className="flex max-w-[85%] flex-wrap justify-end gap-1.5"
        >
          {files.map((file) => {
            const url = urls?.[file.storageId];
            const body = (
              <>
                <FileTextIcon
                  aria-hidden
                  className="text-muted-foreground size-4 shrink-0 stroke-[1.5]"
                />
                <span className="truncate">{nameOf(file)}</span>
                <span className="text-faint-foreground shrink-0 text-[11px] tabular-nums">
                  {urls !== undefined && !url
                    ? "Unavailable"
                    : formatBytes(file.size)}
                </span>
              </>
            );
            const chip =
              "border-border flex h-9 max-w-full min-w-0 items-center gap-2 rounded-sm border px-2.5 text-[12px]";
            return (
              <li key={file.storageId} className="min-w-0">
                {url ? (
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open ${nameOf(file)} in a new tab`}
                    title={nameOf(file)}
                    className={cn(
                      chip,
                      "hover:border-ring focus-visible:outline-ring transition-colors duration-(--duration-fast) focus-visible:outline-2",
                    )}
                  >
                    {body}
                  </a>
                ) : (
                  <span title={nameOf(file)} className={chip}>
                    {body}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {images.length > 0 && (
        <ul aria-label="Attached images" className="flex flex-wrap gap-1.5">
          {images.map((attachment) => {
            const url = urls?.[attachment.storageId];
            return (
              <li key={attachment.storageId}>
                {url ? (
                  <button
                    type="button"
                    onClick={() => setOpen(attachment)}
                    aria-label={`View ${nameOf(attachment)}`}
                    title={nameOf(attachment)}
                    className="border-border hover:border-ring focus-visible:outline-ring block size-20 overflow-hidden rounded-sm border transition-colors duration-(--duration-fast) focus-visible:outline-2"
                  >
                    {/* Signed Convex storage URL: next/image can't optimize it. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={url}
                      alt={nameOf(attachment)}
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
      )}
      <Dialog
        open={open !== null}
        onOpenChange={(next) => !next && setOpen(null)}
      >
        <DialogContent className="gap-3 p-3 sm:max-w-[min(90vw,64rem)]">
          <div className="flex min-w-0 items-baseline gap-2 pr-10">
            <DialogTitle className="truncate font-mono text-[13px] font-normal tracking-normal">
              {open && nameOf(open)}
            </DialogTitle>
            <DialogDescription className="text-[11px] tabular-nums">
              {open && formatBytes(open.size)}
            </DialogDescription>
          </div>
          {openUrl && open && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={openUrl}
              alt={nameOf(open)}
              className="bg-background max-h-[80dvh] w-full rounded-sm object-contain"
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};
