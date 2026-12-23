"use client";

import {
  FIGMA_FRAME_FILES,
  MAX_ATTACHMENTS,
} from "../../../../convex/lib/attachments";
import type { Id } from "../../../../convex/_generated/dataModel";
import { usedSlots } from "@/features/conversations/hooks/use-attachments";
import { useDraftStore } from "@/features/conversations/store/use-draft-store";
import type { MessageAttachment } from "@/features/conversations/types";

import { useFigmaToken } from "../components/figma-settings";
import { NO_TOKEN_MESSAGE, type FigmaErrorCode } from "../lib/errors";
import { findFigmaLinks, frameKey, parseFigmaLink } from "../lib/figma-url";
import {
  dropReads,
  isReading,
  putRead,
  readsOf,
  takeRead,
  useFrameReads,
  type FrameRead,
} from "../store/use-frame-reads";

/** Longer than the route may take, so its own answer comes first. */
const READ_TIMEOUT_MS = 125_000;
/** Links of one paste that are read; Figma allows few reads a month. */
const MAX_LINKS = 2;

const UNREACHABLE =
  "Couldn't read this frame. Check your connection and try again.";

interface Failure {
  message: string;
  code?: FigmaErrorCode;
}

/** Asks the server to read a frame; never throws. */
const requestFrame = async (
  projectId: Id<"projects">,
  url: string,
): Promise<{ files: MessageAttachment[] } | Failure> => {
  try {
    const response = await fetch("/api/figma/frame", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId, url }),
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    const body = (await response.json().catch(() => null)) as {
      files?: MessageAttachment[];
      error?: string;
      code?: FigmaErrorCode;
    } | null;
    if (response.ok && body?.files) return { files: body.files };
    return { message: body?.error ?? UNREACHABLE, code: body?.code };
  } catch {
    return { message: UNREACHABLE };
  }
};

/** Whether the draft has this frame already, read or being read. */
const hasFrame = (draft: string, url: string) => {
  const parsed = parseFigmaLink(url);
  if (!parsed.ok) return readsOf(draft).some((read) => read.url === url);
  const key = frameKey(parsed.link);
  const attached = useDraftStore.getState().drafts[draft]?.attachments ?? [];
  return (
    attached.some(({ figma }) => figma && frameKey(figma) === key) ||
    readsOf(draft).some((read) => {
      const other = parseFigmaLink(read.url);
      return other.ok && frameKey(other.link) === key;
    })
  );
};

/**
 * Figma links pasted into a draft: each is read on the server and becomes
 * files of the draft. The link stays in the text, and nothing here stops the
 * message from being sent.
 */
export const useFigmaFrames = (projectId: Id<"projects">, draft: string) => {
  const token = useFigmaToken();
  const all = useFrameReads((store) => store.reads);
  const reads = all.filter((read) => read.draft === draft);

  const read = async ({ key, url, draft: into }: FrameRead) => {
    const fail = (failure: Failure & { final?: boolean }) => {
      // Gone when the chip was removed; its draft may have a new name.
      const current = useFrameReads.getState().reads.find((r) => r.key === key);
      if (current) putRead({ ...current, ...failure, status: "error" });
    };
    putRead({ key, url, draft: into, status: "loading" });
    const parsed = parseFigmaLink(url);
    if (!parsed.ok) return fail({ message: parsed.reason, final: true });
    if (token === null) {
      return fail({ message: NO_TOKEN_MESSAGE, code: "no_token" });
    }
    // This read has taken its own slots by now.
    if (usedSlots(into) > MAX_ATTACHMENTS) {
      return fail({
        message: `A frame takes ${FIGMA_FRAME_FILES} of the ${MAX_ATTACHMENTS} files a message can have. Remove a file, then try again.`,
      });
    }
    const result = await requestFrame(projectId, url);
    if (!("files" in result)) return fail(result);
    const done = takeRead(key);
    if (!done) return;
    const uploadedAt = Date.now();
    useDraftStore.getState().update(done.draft, (current) => ({
      ...current,
      attachments: [
        ...current.attachments,
        ...result.files.map((file) => ({ ...file, uploadedAt })),
      ],
    }));
  };

  return {
    reads,
    loading: reads.some(isReading),
    /** Reads the frames linked to in a pasted text. */
    addFrom: (text: string) => {
      for (const url of findFigmaLinks(text).slice(0, MAX_LINKS)) {
        if (hasFrame(draft, url)) continue;
        void read({ key: crypto.randomUUID(), draft, url, status: "loading" });
      }
    },
    retry: (item: FrameRead) => void read(item),
    remove: (key: string) => void takeRead(key),
    /** Stops waiting for frames still being read. */
    skipLoading: () => dropReads(draft, isReading),
    /** Forgets links that couldn't be read, once their message is sent. */
    clearFailed: () => dropReads(draft, (item) => !isReading(item)),
  };
};
