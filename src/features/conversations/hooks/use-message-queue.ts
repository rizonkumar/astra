"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { create } from "zustand";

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

interface QueueStore {
  /** What waits in each thread, also while another one is open. */
  queues: Record<Id<"conversations">, QueuedMessage[] | undefined>;
  /** Threads with a queued message on its way. */
  sending: ReadonlySet<Id<"conversations">>;
}

const useQueueStore = create<QueueStore>(() => ({
  queues: {},
  sending: new Set(),
}));

const NO_MESSAGES: QueuedMessage[] = [];

const changeQueue = (
  thread: Id<"conversations">,
  change: (queue: QueuedMessage[]) => QueuedMessage[],
) =>
  useQueueStore.setState(({ queues }) => ({
    queues: { ...queues, [thread]: change(queues[thread] ?? NO_MESSAGES) },
  }));

const setSending = (thread: Id<"conversations">, isSending: boolean) =>
  useQueueStore.setState(({ sending }) => {
    const next = new Set(sending);
    if (isSending) next.add(thread);
    else next.delete(thread);
    return { sending: next };
  });

/**
 * Messages typed while a reply runs. They go out one at a time once it
 * settles; one the server refuses stays at the head with its text, context
 * and images intact, so it can be retried. The queue is per thread, and
 * waits while another thread is open.
 */
export const useMessageQueue = ({
  threadId,
  running,
  loading,
  onSubmit,
}: {
  threadId: Id<"conversations"> | null;
  running: boolean;
  /** Whether a reply runs isn't known yet. */
  loading: boolean;
  onSubmit: (submission: ComposerSubmission) => Promise<boolean>;
}) => {
  const queue = useQueueStore(
    (store) => (threadId && store.queues[threadId]) || NO_MESSAGES,
  );
  const sending = useQueueStore(
    (store) => threadId !== null && store.sending.has(threadId),
  );
  // The send resolves before the new reply shows here. Until it does, another
  // message would go out at once and stop that reply.
  const awaitingReply = useRef<{
    thread: Id<"conversations">;
  } | null>(null);
  const [waited, setWaited] = useState(0);
  useEffect(() => {
    if (running) awaitingReply.current = null;
  }, [running]);

  useEffect(() => {
    const next = queue[0];
    if (!threadId || loading || running || !next || next.failed) return;
    if (useQueueStore.getState().sending.has(threadId)) return;
    if (awaitingReply.current?.thread === threadId) return;
    const wait = { thread: threadId };
    awaitingReply.current = wait;
    setSending(threadId, true);
    changeQueue(threadId, (current) => current.slice(1));
    void onSubmit(next.submission)
      .catch(() => false)
      .then((sent) => {
        const stopWaiting = () => {
          if (awaitingReply.current !== wait) return;
          awaitingReply.current = null;
          setWaited((count) => count + 1);
        };
        if (sent) setTimeout(stopWaiting, REPLY_WAIT_MS);
        else {
          changeQueue(threadId, (current) => [
            { ...next, failed: true },
            ...current,
          ]);
          stopWaiting();
        }
        setSending(threadId, false);
      });
  }, [running, loading, queue, sending, onSubmit, threadId, waited]);

  const change = useCallback(
    (update: (queue: QueuedMessage[]) => QueuedMessage[]) => {
      if (threadId) changeQueue(threadId, update);
    },
    [threadId],
  );
  const enqueue = useCallback(
    (submission: ComposerSubmission) =>
      change((current) => [...current, { id: ++queuedCount, submission }]),
    [change],
  );
  const remove = useCallback(
    (id: number) =>
      change((current) => current.filter((queued) => queued.id !== id)),
    [change],
  );
  const retry = useCallback(
    (id: number) =>
      change((current) =>
        current.map((queued) =>
          queued.id === id ? { ...queued, failed: false } : queued,
        ),
      ),
    [change],
  );

  return { queue, enqueue, remove, retry };
};
