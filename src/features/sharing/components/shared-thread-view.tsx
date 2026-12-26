"use client";

import { usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";

import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";

import { api } from "../../../../convex/_generated/api";
import type { SharedTurn as Turn } from "../../../../convex/lib/threadShares";
import { TURNS_PER_PAGE } from "../lib/shared-page";
import { InactiveLink } from "./inactive-link";
import { SharedTurn } from "./shared-turn";

type Shared = NonNullable<
  FunctionReturnType<typeof api.threadSharing.getShared>
>;

/** The same on the server and in every browser, so the page doesn't jump. */
const formatDay = (timestamp: number) =>
  new Date(timestamp).toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

const TurnsSkeleton = () => (
  <div role="status" className="flex flex-col gap-6">
    <span className="sr-only">Loading the thread</span>
    <Skeleton className="h-10 w-3/5 self-end rounded-2xl" />
    <div className="flex flex-col gap-2.5 pl-6">
      <Skeleton className="h-3 w-full" />
      <Skeleton className="h-3 w-4/5" />
      <Skeleton className="h-3 w-3/5" />
    </div>
  </div>
);

/**
 * Public, read-only page of a thread. The first turns come with the page;
 * the live query only tells when the link is turned off or updated.
 */
export const SharedThreadView = ({
  token,
  initial,
  initialTurns,
}: {
  token: string;
  initial: Shared;
  initialTurns: { order: number; turn: Turn }[];
}) => {
  const live = useQuery(api.threadSharing.getShared, { token });
  const shared = live ?? initial;
  const { version } = shared;
  const { results, status, loadMore } = usePaginatedQuery(
    api.threadSharing.listTurns,
    live === null ? "skip" : { token, version },
    { initialNumItems: TURNS_PER_PAGE },
  );

  if (live === null) {
    return (
      <InactiveLink
        label="Shared thread"
        text="This thread isn't shared anymore. Ask its owner for a new link."
      />
    );
  }

  const isLoading = status === "LoadingFirstPage";
  const turns =
    isLoading && version === initial.version ? initialTurns : results;

  return (
    <div className="bg-background text-foreground flex min-h-dvh flex-col">
      <header className="bg-sidebar sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b px-2 pointer-fine:sm:h-10">
        <Link
          href="/"
          aria-label="Open Flint"
          className="hover:bg-muted focus-visible:outline-ring flex size-7 shrink-0 items-center justify-center rounded-sm transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:size-10"
        >
          <LogoMark className="size-4.5" />
        </Link>
        <span aria-hidden className="text-muted-foreground/60 select-none">
          /
        </span>
        <p
          className="min-w-0 truncate text-[13px] font-medium"
          title={shared.title}
        >
          {shared.title}
        </p>
        <span className="label-micro shrink-0 rounded-sm border px-1.5 py-1">
          Read-only
        </span>
      </header>

      <main className="mx-auto flex w-full max-w-3xl min-w-0 flex-1 flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-2xl leading-tight font-semibold tracking-[-0.02em] wrap-anywhere">
            {shared.title}
          </h1>
          <p className="text-muted-foreground text-[13px]">
            Shared as it was on{" "}
            <time dateTime={new Date(shared.publishedAt).toISOString()}>
              {formatDay(shared.publishedAt)}
            </time>
          </p>
        </div>

        {isLoading && turns.length === 0 ? (
          <TurnsSkeleton />
        ) : (
          <div className="flex min-w-0 flex-col gap-8">
            {turns.map(({ order, turn }) => (
              <SharedTurn
                key={`${version}-${order}`}
                token={token}
                version={version}
                order={order}
                turn={turn}
              />
            ))}
          </div>
        )}

        {(status === "CanLoadMore" || status === "LoadingMore") && (
          <Button
            type="button"
            variant="outline"
            disabled={status === "LoadingMore"}
            onClick={() => loadMore(TURNS_PER_PAGE)}
            className="self-center"
          >
            {status === "LoadingMore" && <Spinner />}
            {status === "LoadingMore" ? "Loading…" : "Show more"}
          </Button>
        )}
        {status === "Exhausted" && shared.truncated && (
          <p className="text-muted-foreground text-center text-[13px]">
            This thread is very long. The rest of it isn&apos;t on this page.
          </p>
        )}
      </main>

      <footer className="text-muted-foreground flex justify-center border-t px-4 py-6 text-xs">
        <Link
          href="/"
          className="hover:text-foreground focus-visible:outline-ring inline-flex items-center gap-1.5 rounded-sm transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:min-h-10"
        >
          <LogoMark className="size-3.5" />
          Made with Flint
        </Link>
      </footer>
    </div>
  );
};
