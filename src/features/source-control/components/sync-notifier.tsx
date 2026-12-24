"use client";

import { useConvexAuth, useQueries } from "convex/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

import { api } from "../../../../convex/_generated/api";
import { useOpenSourceControl } from "../hooks/use-open-source-control";
import {
  runningTitle,
  SYNC_TIMEOUT_MS,
  syncOutcome,
  type SyncOutcome,
} from "../lib/sync-outcome";
import {
  endSync,
  resumeSyncs,
  useStartedSyncs,
  type StartedSync,
} from "../store/use-started-syncs";

type Statuses = Record<string, Parameters<typeof syncOutcome>[1]>;

/** Long enough to read why, and to reach for the button. */
const FAILURE_MS = 12_000;

const tell = (
  { id, projectId }: StartedSync,
  outcome: Exclude<SyncOutcome, { state: "running" }>,
  openSourceControl: (projectId: StartedSync["projectId"]) => void,
) => {
  if (outcome.state === "gone") {
    toast.dismiss(id);
  } else if (outcome.state === "failed") {
    toast.error(outcome.title, {
      id,
      description: outcome.error,
      duration: FAILURE_MS,
      action: {
        label: "Source control",
        onClick: () => openSourceControl(projectId),
      },
    });
  } else {
    toast.success(outcome.title, {
      id,
      description: outcome.note,
      action: outcome.url && (
        <Button
          asChild
          size="sm"
          variant="outline"
          className="ml-auto pointer-coarse:h-10"
        >
          <a href={outcome.url} target="_blank" rel="noopener noreferrer">
            View commit
            <span className="sr-only"> on GitHub (opens in a new tab)</span>
          </a>
        </Button>
      ),
    });
  }
};

/**
 * Says how the pushes and pulls this tab asked for go: one toast each, from
 * "Pushing" to "Pushed". Mounted on every page, since the panel that asked
 * may be closed by then.
 */
export const SyncNotifier = () => {
  const { isAuthenticated } = useConvexAuth();
  const started = useStartedSyncs((store) => store.started);
  const mine = useStartedSyncs((store) => store.mine);
  const syncs = useMemo(
    () => Object.values(started).filter(({ id }) => mine[id]),
    [started, mine],
  );
  const queries = useMemo(
    () =>
      Object.fromEntries(
        isAuthenticated
          ? syncs.map(({ id, projectId }) => [
              id,
              { query: api.git.status, args: { projectId } },
            ])
          : [],
      ),
    [syncs, isAuthenticated],
  );
  const statuses = useQueries(queries) as Statuses;

  const openSourceControl = useOpenSourceControl();
  const openRef = useRef(openSourceControl);
  useEffect(() => {
    openRef.current = openSourceControl;
  });

  useEffect(() => void resumeSyncs(), []);

  /** Syncs whose running toast was shown: once dismissed, it stays away. */
  const shown = useRef(new Set<string>());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    for (const sync of syncs) {
      const outcome = syncOutcome(sync, statuses[sync.id], now);
      if (outcome.state !== "running") {
        shown.current.delete(sync.id);
        if (endSync(sync.id)) {
          tell(sync, outcome, (projectId) => openRef.current(projectId));
        }
      } else if (
        !shown.current.has(sync.id) &&
        // After a reload it may have ended: wait to hear before saying so.
        (statuses[sync.id] || sync.startedAt > now)
      ) {
        shown.current.add(sync.id);
        toast.loading(runningTitle(sync), { id: sync.id });
      }
    }
  }, [syncs, statuses, now]);

  // Looks again when the oldest one has taken too long.
  const oldest = Math.min(...syncs.map(({ startedAt }) => startedAt));
  useEffect(() => {
    if (!Number.isFinite(oldest)) return;
    const wait = Math.max(oldest + SYNC_TIMEOUT_MS - Date.now(), 0);
    const timer = setTimeout(() => setNow(Date.now()), wait);
    return () => clearTimeout(timer);
  }, [oldest]);

  return null;
};
