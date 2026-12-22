"use client";

import { useMutation, useQuery } from "convex/react";
import { PopoverClose } from "@radix-ui/react-popover";
import {
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  ExternalLinkIcon,
  Link2Icon,
  UsersIcon,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { openPeopleDialog } from "@/features/members/store/use-people-dialog";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { shareUrl } from "../lib/share-url";

const COPIED_MS = 1600;

const CopyLinkField = ({ token }: { token: string }) => {
  const fieldId = useId();
  const [copied, setCopied] = useState(false);
  const url = shareUrl(token);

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
    <div className="flex flex-col gap-1.5">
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
        <Button
          type="button"
          size="icon-sm"
          variant="outline"
          className="size-8"
          aria-label={copied ? "Link copied" : "Copy link"}
          onClick={() => void copy()}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
        </Button>
      </div>
      <span aria-live="polite" className="sr-only">
        {copied ? "Link copied" : ""}
      </span>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-1 text-xs underline-offset-2 hover:underline"
      >
        <ExternalLinkIcon className="size-3.5" aria-hidden />
        Open shared view
      </a>
    </div>
  );
};

/**
 * Toggles a project's read-only public link, with copy and open actions.
 * Turning the link off revokes it; turning it on again issues a new one.
 */
export const SharePopover = ({ projectId }: { projectId: Id<"projects"> }) => {
  const switchId = useId();
  const status = useQuery(api.sharing.getStatus, { projectId });
  const enable = useMutation(api.sharing.enable);
  const disable = useMutation(api.sharing.disable);
  const [isSaving, setIsSaving] = useState(false);

  const token = status?.token ?? null;

  const setShared = async (shared: boolean) => {
    setIsSaving(true);
    try {
      if (shared) await enable({ projectId });
      else await disable({ projectId });
    } catch {
      toast.error(
        shared ? "Couldn't create a link" : "Couldn't turn off the link",
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-foreground h-7 gap-1.5 px-2 text-xs pointer-coarse:h-10"
          aria-label={token ? "Share (link is on)" : "Share"}
        >
          <Link2Icon className="size-3.5" aria-hidden />
          <span className="max-sm:sr-only">Share</span>
          {token ? (
            <span
              aria-hidden
              className="bg-success size-1.5 rounded-full"
              title="Link is on"
            />
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-80 flex-col gap-4">
        <PopoverClose asChild>
          <button
            type="button"
            onClick={() => openPeopleDialog(projectId)}
            className="hover:bg-muted/60 focus-visible:outline-ring -mx-2 -mt-2 -mb-1 flex items-center gap-2.5 rounded-md px-2 py-2 text-left transition-colors duration-(--duration-fast) focus-visible:outline-2"
          >
            <UsersIcon
              aria-hidden
              className="text-muted-foreground size-4 shrink-0"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">Invite people</span>
              <span className="text-muted-foreground block text-xs">
                Work on this project together
              </span>
            </span>
            <ChevronRightIcon
              aria-hidden
              className="text-faint-foreground size-4 shrink-0"
            />
          </button>
        </PopoverClose>
        <div className="flex flex-col gap-1 border-t pt-3">
          <p className="text-sm font-medium">Share a read-only link</p>
          <p className="text-muted-foreground text-xs">
            Anyone with the link can browse the files and clone a copy. They
            can&apos;t change this project, and files that may hold secrets,
            like .env, are never shown.
          </p>
        </div>

        {status === undefined ? (
          <Skeleton className="h-5 w-full" />
        ) : (
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor={switchId} className="text-[13px]">
              Link sharing
            </Label>
            <Switch
              id={switchId}
              checked={token !== null}
              disabled={isSaving}
              onCheckedChange={(checked) => void setShared(checked)}
            />
          </div>
        )}

        {token ? (
          <>
            <CopyLinkField token={token} />
            <p className="text-muted-foreground border-t pt-3 text-xs">
              Turning the link off revokes it. Turning it on again makes a new
              link.
            </p>
          </>
        ) : null}
      </PopoverContent>
    </Popover>
  );
};
