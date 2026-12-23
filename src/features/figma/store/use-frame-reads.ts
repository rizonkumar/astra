import { create } from "zustand";

import { FIGMA_FRAME_FILES } from "../../../../convex/lib/attachments";
import type { FigmaErrorCode } from "../lib/errors";

/** A Figma link in a draft that is being read, or couldn't be. */
export interface FrameRead {
  key: string;
  /** The draft it goes into, also when another thread is open meanwhile. */
  draft: string;
  url: string;
  status: "loading" | "error";
  /** Why it failed, for the user. */
  message?: string;
  code?: FigmaErrorCode;
  /** The link itself can't be used: trying again won't help. */
  final?: boolean;
}

/** Module state like the uploads: reads outlive a thread switch. */
export const useFrameReads = create<{ reads: FrameRead[] }>(() => ({
  reads: [],
}));

export const isReading = (read: FrameRead) => read.status === "loading";

export const readsOf = (draft: string) =>
  useFrameReads.getState().reads.filter((read) => read.draft === draft);

export const putRead = (read: FrameRead) =>
  useFrameReads.setState(({ reads }) => ({
    reads: reads.some(({ key }) => key === read.key)
      ? reads.map((other) => (other.key === read.key ? read : other))
      : [...reads, read],
  }));

/** Takes a read out; undefined when it was removed meanwhile. */
export const takeRead = (key: string) => {
  const found = useFrameReads.getState().reads.find((r) => r.key === key);
  useFrameReads.setState(({ reads }) => ({
    reads: reads.filter((read) => read.key !== key),
  }));
  return found;
};

export const dropReads = (
  draft: string,
  matches: (read: FrameRead) => boolean,
) =>
  useFrameReads.setState(({ reads }) => ({
    reads: reads.filter((read) => read.draft !== draft || !matches(read)),
  }));

/** Reads under way for draft `from` go into `to` instead. */
export const moveReads = (from: string, to: string) =>
  useFrameReads.setState(({ reads }) => ({
    reads: reads.map((read) =>
      read.draft === from ? { ...read, draft: to } : read,
    ),
  }));

/** Attachment slots that frames still being read will take. */
export const reservedSlots = (draft: string) =>
  readsOf(draft).filter(isReading).length * FIGMA_FRAME_FILES;

/** Resolves once nothing in the draft is being read. */
export const whenRead = (draft: string) =>
  new Promise<void>((resolve) => {
    if (!readsOf(draft).some(isReading)) return resolve();
    const stop = useFrameReads.subscribe(() => {
      if (readsOf(draft).some(isReading)) return;
      stop();
      resolve();
    });
  });
