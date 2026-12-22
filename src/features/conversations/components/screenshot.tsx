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

/** What the agent saw of the app, as a thumbnail that opens full size. */
export const Screenshot = ({
  commandId,
  label,
  width,
  height,
}: {
  commandId: Id<"commands">;
  /** The page, e.g. "/settings". */
  label: string;
  width: number;
  height: number;
}) => {
  const url = useQuery(api.commands.imageUrl, { commandId });
  const [open, setOpen] = useState(false);
  if (url === null) return null;
  // Its box is known before the image is, so the thread doesn't jump.
  const box = {
    aspectRatio: `${width} / ${height}`,
    ...(width > height ? { width: "min(100%, 20rem)" } : { width: "7.5rem" }),
  };
  if (!url) return <Skeleton className="mt-0.5 mb-1.5" style={box} />;
  const alt = `The app at ${label}`;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Enlarge the screenshot of ${label}`}
        className="border-border hover:border-ring focus-visible:outline-ring mt-0.5 mb-1.5 block overflow-hidden rounded-md border bg-white transition-colors duration-(--duration-fast) focus-visible:outline-2"
        style={box}
      >
        {/* Signed Convex storage URL: next/image can't optimize it. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={alt} loading="lazy" className="size-full" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="gap-3 p-3 sm:max-w-[min(90vw,64rem)]">
          <div className="flex min-w-0 items-baseline gap-2 pr-10">
            <DialogTitle className="truncate font-mono text-[13px] font-normal tracking-normal">
              {label}
            </DialogTitle>
            <DialogDescription className="text-[11px] tabular-nums">
              {width} × {height}
            </DialogDescription>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt={alt}
            className="bg-background max-h-[80dvh] w-full rounded-sm object-contain"
          />
        </DialogContent>
      </Dialog>
    </>
  );
};
