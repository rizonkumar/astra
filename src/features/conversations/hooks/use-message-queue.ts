"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { ComposerSubmission } from "../types";

/** A message sent while a reply was running, sent when it settles. */
export interface QueuedMessage {
  id: number;
  submission: ComposerSubmission;
  /** The send was refused; it waits at the head until retried or removed. */
  failed?: boolean;
}

/**
 * How long a sent message's reply may take to show as running here. A reply
 * that came and went unseen only holds the queue up for this long.
 */
const REPLY_WAIT_MS = 5_000;

/** Counts queued messages, so two in the same millisecond still differ. */
let queuedCount = 0;

/**
 * Messages typed while a reply runs. They go out one at a time once it
 * settles; one the server refuses stays at the head with its text, context
 * and images intact, so it can be retried. The queue is per thread.
 */
export const useMessageQueue = ({
  threadId,
  running,
  onSubmit,
}: {
  threadId: Id<"conversations"> | null;
  running: boolean;
  onSubmit: (submission: ComposerSubmission) => Promise<boolean>;
}) => {
  const [queue, setQueue] = useState<QueuedMessage[]>([]);
  const [queueThread, setQueueThread] = useState(threadId);
  if (queueThread !== threadId) {
    setQueueThread(threadId);
    setQueue([]);
  }

  const dispatching = useRef(false);
  // Bumped when a send settles, so a queue that was blocked by it (a message
  // queued on another thread meanwhile) gets another turn to dispatch.
  const [settled, setSettled] = useState(0);
  // The send resolves before the new reply shows here. Until it does, another
  // message would go out at once and stop that reply.
  const awaitingReply = useRef(false);
  useEffect(() => {
    if (running) awaitingReply.current = false;
  }, [running]);
  const latestThread = useRef(threadId);
  useEffect(() => {
    latestThread.current = threadId;
  }, [threadId]);
  useEffect(() => {
    const next = queue[0];
    if (running || !next || next.failed) return;
    if (dispatching.current || awaitingReply.current) return;
    dispatching.current = true;
    awaitingReply.current = true;
    const sentFrom = threadId;
    setQueue((current) => current.slice(1));
    void onSubmit(next.submission)
      .catch(() => false)
      .then((sent) => {
        if (!sent || latestThread.current !== sentFrom) {
          awaitingReply.current = false;
        } else if (awaitingReply.current) {
          setTimeout(() => {
            awaitingReply.current = false;
            setSettled((count) => count + 1);
          }, REPLY_WAIT_MS);
        }
        // A thread opened meanwhile has its own queue; this one is gone.
        if (!sent && latestThread.current === sentFrom) {
          setQueue((current) => [{ ...next, failed: true }, ...current]);
        }
      })
      .finally(() => {
        dispatching.current = false;
        setSettled((count) => count + 1);
      });
  }, [running, queue, onSubmit, threadId, settled]);

  const enqueue = useCallback((submission: ComposerSubmission) => {
    setQueue((current) => [...current, { id: ++queuedCount, submission }]);
  }, []);

  const remove = useCallback((id: number) => {
    setQueue((current) => current.filter((queued) => queued.id !== id));
  }, []);

  const retry = useCallback((id: number) => {
    setQueue((current) =>
      current.map((queued) =>
        queued.id === id ? { ...queued, failed: false } : queued,
      ),
    );
  }, []);

  return { queue, enqueue, remove, retry };
};
