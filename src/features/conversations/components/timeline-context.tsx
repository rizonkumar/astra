"use client";

import type { FunctionReturnType } from "convex/server";
import { createContext, useContext } from "react";

import type { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { ProjectFilePath } from "@/features/workbench/hooks/use-project-paths";

import type { AgentMode, Message } from "../types";

export type TimelineDensity = "compact" | "roomy";

/** Files one reply changed, with line counts (see `checkpoints.filesByConversation`). */
export type ChangedFile = FunctionReturnType<
  typeof api.checkpoints.filesByConversation
>[string][number];

/** A branch thread's runs and the files each changed on its branch. */
export type BranchRuns = NonNullable<
  FunctionReturnType<typeof api.branches.runChanges>
>;

export type PullReview = NonNullable<
  FunctionReturnType<typeof api.pullReviews.list>
>;

interface TimelineContextValue {
  density: TimelineDensity;
  /** The project's files, loaded once for every reply's code links. */
  projectFiles: {
    files: ProjectFilePath[];
    isLoading: boolean;
    /** Asks for them: a reply that is still streaming shows code. */
    load: () => void;
  };
  /** Changed files per reply id; undefined while loading. */
  filesByMessage: Record<string, ChangedFile[]> | undefined;
  /** On a branch thread: files each reply changed on the branch. */
  branchRuns?: BranchRuns | null;
  /** On a thread that reviews a pull request: the comments each reply drafted. */
  pullReview?: PullReview | null;
  /** The newest reply: the only one offered Retry, and its footer stays visible. */
  latestReplyId: Id<"messages"> | null;
  /** A reply is running in this thread. */
  running: boolean;
  retryingId: Id<"messages"> | null;
  /** Runs a reply again; `mode` switches it, e.g. to Ask. */
  onRetry: (messageId: Id<"messages">, mode?: AgentMode) => void;
  /** Opens the review of a reply's changes, optionally on one file. */
  onReview?: (messageId: Id<"messages">, fileId?: Id<"checkpoints">) => void;
  /** The reply whose changes are open in the review panel. */
  reviewingId?: Id<"messages"> | null;
  /** False for people who only view the project. */
  canEdit: boolean;
  /** Who a message is from; null when it is the reader. */
  authorOf: (message: Message) => string | null;
  /** Opens the reader's own prompt for editing; sending goes to a new thread. */
  onEdit?: (message: Message) => void;
  /** The prompt being edited in place. */
  editingId: Id<"messages"> | null;
  /** The thread's changes stay on a branch of its own. */
  onBranch: boolean;
  /** Restores the project to before a user message and refills the composer. */
  onGoBackTo?: (message: Message) => void;
  /** Starts a new thread with everything up to a message. */
  onFork?: (message: Message) => void;
  /** The message a fork is being made from right now. */
  forkingId?: Id<"messages"> | null;
}

const TimelineContext = createContext<TimelineContextValue | null>(null);

export const TimelineProvider = TimelineContext.Provider;

export const useTimeline = () => {
  const value = useContext(TimelineContext);
  if (!value) throw new Error("useTimeline must be used in a ThreadTimeline");
  return value;
};
