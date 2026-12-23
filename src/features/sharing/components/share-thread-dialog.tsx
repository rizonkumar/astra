"use client";

import { useMutation, useQuery } from "convex/react";
import { CheckIcon, ChevronRightIcon, LockIcon } from "lucide-react";
import ky from "ky";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { getApiErrorMessage } from "@/features/projects/utils/api-error";
import { errorText } from "@/lib/error-text";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { threadShareUrl } from "../lib/share-url";
import { useShareThreadDialog } from "../store/use-share-thread-dialog";
import { CopyLinkField } from "./copy-link-field";

/** The route's own limit (`maxDuration`), and a little for the way back. */
const PUBLISH_TIMEOUT_MS = 130_000;

const PUBLIC = [
  "The title, every prompt and every reply, also prompts other people wrote",
  "Plans, and a short list of what the agent did",
  "The files it changed, line by line",
];
const PRIVATE = [
  "Files that may hold secrets, like .env, and the values Flint knows from them",
  "Attachments, screenshots, command output, database rows and tool results",
  "Who wrote what, emails, costs, the model's thinking, review comments and drafts",
];

const List = ({
  title,
  items,
  icon,
}: {
  title: string;
  items: string[];
  icon: ReactNode;
}) => (
  <section className="flex flex-col gap-1.5">
    <h3 className="text-[13px] font-medium">{title}</h3>
    <ul className="flex flex-col gap-1.5">
      {items.map((item) => (
        <li
          key={item}
          className="text-muted-foreground flex gap-2 text-[13px] leading-[18px] [&_svg]:mt-0.5 [&_svg]:size-3.5 [&_svg]:shrink-0"
        >
          {icon}
          {item}
        </li>
      ))}
    </ul>
  </section>
);

const WhatIsShared = () => (
  <div className="flex flex-col gap-4 rounded-md border p-3">
    <List
      title="Anyone with the link will see"
      items={PUBLIC}
      icon={<CheckIcon aria-hidden />}
    />
    <List
      title="Never on the page"
      items={PRIVATE}
      icon={<LockIcon aria-hidden />}
    />
  </div>
);

const formatDate = (timestamp: number) =>
  new Date(timestamp).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

type Pending = "publish" | "disable" | null;

const ShareThread = ({
  conversationId,
  pending,
  setPending,
}: {
  conversationId: Id<"conversations">;
  pending: Pending;
  setPending: (pending: Pending) => void;
}) => {
  const status = useQuery(api.threadSharing.getStatus, { conversationId });
  const disable = useMutation(api.threadSharing.disable);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<"created" | "updated" | null>(null);
  const updated = done === "updated";

  const run = async (
    kind: Exclude<Pending, null>,
    work: () => Promise<unknown>,
    describe: (cause: unknown) => string,
  ) => {
    setPending(kind);
    setError(null);
    setDone(null);
    try {
      await work();
      return true;
    } catch (cause) {
      setError(describe(cause));
      return false;
    } finally {
      setPending(null);
    }
  };

  const publish = async (isUpdate: boolean) => {
    const published = await run(
      "publish",
      () =>
        ky.post("/api/threads/share", {
          json: { conversationId },
          timeout: PUBLISH_TIMEOUT_MS,
          retry: 0,
        }),
      (cause) =>
        getApiErrorMessage(
          cause,
          isUpdate
            ? "Couldn't update the link. Try again."
            : "Couldn't create the link. Try again.",
        ),
    );
    if (published) setDone(isUpdate ? "updated" : "created");
  };

  const turnOff = () =>
    run(
      "disable",
      () => disable({ conversationId }),
      (cause) => errorText(cause, "Couldn't turn off the link. Try again."),
    );

  if (status === undefined) {
    return (
      <div className="flex flex-col gap-3" role="status">
        <span className="sr-only">Loading</span>
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-8 w-full" />
      </div>
    );
  }
  if (status === null) {
    return (
      <p className="text-muted-foreground text-[13px]">
        This thread can&apos;t be shared. It was deleted, or it isn&apos;t in a
        project you own.
      </p>
    );
  }

  const { link } = status;
  const failure = error && (
    <p role="alert" className="text-destructive text-[13px]">
      {error}
    </p>
  );

  if (!link) {
    return (
      <>
        <WhatIsShared />
        <p className="text-muted-foreground text-[13px] leading-relaxed">
          Flint takes out the keys and passwords it recognises, but it
          can&apos;t recognise every secret. Read through the thread first.
        </p>
        {failure}
        <DialogFooter>
          <Button
            type="button"
            disabled={pending !== null}
            onClick={() => void publish(false)}
          >
            {pending === "publish" && <Spinner />}
            {pending === "publish" ? "Creating link…" : "Create public link"}
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <CopyLinkField
        url={threadShareUrl(link.token)}
        openLabel="Open shared page"
      />
      <div className="text-muted-foreground flex flex-col gap-1 text-[13px] leading-relaxed">
        <p>
          Shows the thread as it was on{" "}
          <span className="text-foreground">
            {formatDate(link.publishedAt)}
          </span>
          .
          {link.outdated &&
            " It changed since. Update the link to share the changes too."}
        </p>
        {link.truncated && (
          <p>The thread is very long, so the page leaves out its last part.</p>
        )}
      </div>
      <details className="group text-[13px]">
        <summary className="text-muted-foreground hover:text-foreground focus-visible:outline-ring flex w-fit cursor-pointer list-none items-center gap-1 rounded-sm focus-visible:outline-2 pointer-coarse:py-2.5 [&::-webkit-details-marker]:hidden">
          <ChevronRightIcon
            aria-hidden
            className="size-3.5 transition-transform duration-(--duration-fast) group-open:rotate-90"
          />
          What&apos;s on the page
        </summary>
        <div className="mt-2">
          <WhatIsShared />
        </div>
      </details>
      {failure}
      <p role="status" className="sr-only">
        {done ? `Link ${done}` : ""}
      </p>
      <DialogFooter className="sm:justify-between">
        <Button
          type="button"
          variant="outline"
          disabled={pending !== null}
          onClick={() => void turnOff()}
        >
          {pending === "disable" && <Spinner />}
          {pending === "disable" ? "Turning off…" : "Turn off link"}
        </Button>
        <Button
          type="button"
          variant={link.outdated ? "default" : "outline"}
          disabled={pending !== null}
          onClick={() => void publish(true)}
        >
          {pending === "publish" ? (
            <Spinner />
          ) : (
            updated && <CheckIcon aria-hidden />
          )}
          {pending === "publish"
            ? "Updating…"
            : updated
              ? "Updated"
              : "Update link"}
        </Button>
      </DialogFooter>
      <p className="text-muted-foreground border-t pt-3 text-xs">
        Turning the link off stops it at once, for everyone. Sharing again makes
        a new link.
      </p>
    </>
  );
};

/** A thread's public link: says what it shows, makes, updates and ends it. */
export const ShareThreadDialog = () => {
  const { conversationId, close } = useShareThreadDialog();
  const [pending, setPending] = useState<Pending>(null);
  // Kept while the dialog fades out, so it doesn't shrink first.
  const [shownId, setShownId] = useState(conversationId);
  if (conversationId && conversationId !== shownId) setShownId(conversationId);

  return (
    <Dialog
      open={conversationId !== null}
      // A link that is being made stays in sight until it is there.
      onOpenChange={(open) => !open && pending === null && close()}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-md">
        <DialogHeader className="pr-8">
          <DialogTitle>Share this thread</DialogTitle>
          <DialogDescription>
            A read-only page for anyone with the link. It is a snapshot:
            messages you send later stay private until you choose Update link.
          </DialogDescription>
        </DialogHeader>
        {shownId && (
          <ShareThread
            key={shownId}
            conversationId={shownId}
            pending={pending}
            setPending={setPending}
          />
        )}
      </DialogContent>
    </Dialog>
  );
};
