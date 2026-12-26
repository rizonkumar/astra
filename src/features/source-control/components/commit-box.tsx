"use client";

import { SparklesIcon } from "lucide-react";
import { useId } from "react";

import { DisabledReason } from "@/components/disabled-reason";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useModifierKey } from "@/hooks/use-modifier-key";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useCommitDraft, useCommitDrafts } from "../store/use-commit-drafts";

interface CommitBoxProps {
  projectId: Id<"projects">;
  branch: string;
  stagedCount: number;
  /** A staged file both sides changed, still to settle. */
  conflict: string | undefined;
  generating: boolean;
  committing: boolean;
  /** A sync is running, so nothing can be committed right now. */
  busy: boolean;
  onGenerate: () => void;
  onCommit: () => void;
}

/**
 * Message box with AI "Generate" (while AI features are on) and "Commit and push"
 * (⌘↵). It reads the message itself, so typing renders this box and not the
 * list of changes under it.
 */
export const CommitBox = ({
  projectId,
  branch,
  stagedCount,
  conflict,
  generating,
  committing,
  busy,
  onGenerate,
  onCommit,
}: CommitBoxProps) => {
  // `aiWritten`: written by AI and not edited since (tide styling).
  const { message, aiWritten } = useCommitDraft(projectId);
  const write = useCommitDrafts((store) => store.write);
  const fieldId = useId();
  const aiFeatures = useAiFeatures();
  const canCommit =
    stagedCount > 0 &&
    !conflict &&
    message.trim().length > 0 &&
    !busy &&
    !committing;
  let blockedBy: string | null = null;
  if (committing) blockedBy = null;
  else if (busy) blockedBy = "Wait for the current push or pull to finish";
  else if (stagedCount === 0) blockedBy = "Stage at least one change";
  else if (conflict)
    blockedBy = `Settle the conflict in ${conflict.split("/").pop()} first`;
  else if (message.trim().length === 0) blockedBy = "Write a commit message";
  const modifier = useModifierKey();
  const touch = useMediaQuery("(pointer: coarse)");
  const shortcut = modifier === "⌘" ? "⌘↵" : "Ctrl↵";

  return (
    <form
      className="flex flex-col gap-2 border-b px-3 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (canCommit) onCommit();
      }}
    >
      <label htmlFor={fieldId} className="sr-only">
        Commit message
      </label>
      <div className="relative">
        <Textarea
          id={fieldId}
          value={message}
          rows={3}
          disabled={generating}
          placeholder={
            touch
              ? `Message to commit on "${branch}"`
              : `Message (${shortcut} to commit on "${branch}")`
          }
          aria-describedby={aiWritten ? `${fieldId}-ai` : undefined}
          onChange={(event) => write(projectId, event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              if (canCommit) onCommit();
            }
          }}
          className={cn(
            "max-h-48 min-h-18 resize-none font-mono text-xs",
            aiFeatures && "pr-9 pointer-coarse:pr-10",
            aiWritten && "text-ai",
          )}
        />
        {aiFeatures && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="text-ai hover:text-ai absolute top-1.5 right-1.5 pointer-coarse:top-0 pointer-coarse:right-0 pointer-coarse:size-10"
                aria-label="Generate commit message with AI"
                disabled={generating || stagedCount === 0}
                onClick={onGenerate}
              >
                {generating ? (
                  <Spinner className="size-3.5" />
                ) : (
                  <SparklesIcon />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              Generate message from staged changes
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      {aiWritten && (
        <p id={`${fieldId}-ai`} className="text-ai text-[11px]">
          Written by AI. Review it before committing.
        </p>
      )}
      <DisabledReason reason={blockedBy}>
        <Button
          type="submit"
          size="sm"
          disabled={!canCommit}
          className="w-full"
        >
          {committing && <Spinner />}
          Commit and push
          {stagedCount > 0 && (
            <span className="font-mono tabular-nums opacity-70">
              {stagedCount}
            </span>
          )}
          <Kbd className="bg-primary-foreground/10 text-primary-foreground/70 ml-auto border-transparent pointer-coarse:hidden">
            {shortcut}
          </Kbd>
        </Button>
      </DisabledReason>
    </form>
  );
};
