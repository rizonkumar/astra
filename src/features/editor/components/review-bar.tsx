"use client";

import { useMutation, useQuery } from "convex/react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  FileDiffIcon,
  SkipForwardIcon,
  Undo2Icon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useModifierKey } from "@/hooks/use-modifier-key";
import { errorText } from "@/lib/error-text";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import type { ReviewSummary } from "../extensions/review";
import { useGroupActions } from "../hooks/use-editor";
import { useFileSaver } from "../hooks/use-file-saver";
import { markRevealFirstChange } from "../hooks/use-file-review";
import { goToReviewHunk, undoAllReviewHunks } from "../lib/editor-bridge";
import type { GroupIndex } from "../store/use-editor-store";

const Keys = ({ keys }: { keys: string[] }) => (
  <KbdGroup className="hidden pointer-fine:inline-flex">
    {keys.map((key) => (
      <Kbd key={key}>{key}</Kbd>
    ))}
  </KbdGroup>
);

const Hint = ({
  label,
  keys,
  children,
}: {
  label: string;
  keys?: string[];
  children: ReactNode;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent className="flex items-center gap-2">
      {label}
      {keys && <Keys keys={keys} />}
    </TooltipContent>
  </Tooltip>
);

interface ReviewBarProps {
  projectId: Id<"projects">;
  group: GroupIndex;
  fileId: Id<"files">;
  review: {
    checkpointId: Id<"checkpoints">;
    path: string;
    createdFile: boolean;
    running: boolean;
  };
  /** Null until the editor has placed the run's hunks. */
  summary: ReviewSummary | null;
}

/**
 * Above a file with agent changes: "Review 3 of 7 changes", previous / next
 * change (⌥↑ / ⌥↓), Undo all and Keep all for the file, and Next file
 * through the project's other files awaiting review.
 */
export const ReviewBar = ({
  projectId,
  group,
  fileId,
  review,
  summary,
}: ReviewBarProps) => {
  const mod = useModifierKey();
  const pendingFiles = useQuery(api.checkpoints.pendingFiles, { projectId });
  const acceptFile = useMutation(api.checkpoints.acceptFile);
  const { flush } = useFileSaver();
  const { openFile } = useGroupActions(projectId, group);
  const [busy, setBusy] = useState<"keep" | "undo" | null>(null);

  const others = (pendingFiles ?? []).filter((file) => file.fileId !== fileId);
  const here = (pendingFiles ?? []).findIndex((file) => file.fileId === fileId);
  const nextFile =
    others.length === 0
      ? null
      : ((pendingFiles ?? [])
          .slice(here + 1)
          .find((file) => file.fileId !== fileId) ?? others[0]);

  const { count, active, kept, undone } = summary ?? {
    count: 0,
    active: -1,
    kept: 0,
    undone: 0,
  };
  const hasChanges = count > 0;
  const disabled = review.running || busy !== null;

  const step = (direction: 1 | -1) => goToReviewHunk(direction, { group });

  const keepAll = () => {
    setBusy("keep");
    flush(fileId)
      .then(() => acceptFile({ checkpointId: review.checkpointId }))
      .catch((error: unknown) => toast.error(errorText(error)))
      .finally(() => setBusy(null));
  };

  const undoAll = () => {
    // One edit in the editor, so ⌘Z brings the changes back. Lines the user
    // changed since the run stay as they are.
    const result = undoAllReviewHunks(group);
    if (result && result.edited > 0) {
      toast.info(
        result.edited === 1
          ? "One change has lines you edited after the agent, so it was left as it is."
          : `${result.edited} changes have lines you edited after the agent, so they were left as they are.`,
      );
    }
  };

  const goNextFile = () => {
    if (!nextFile) return;
    markRevealFirstChange(nextFile.fileId);
    openFile(nextFile.fileId, true);
  };

  const fileCount = pendingFiles?.length ?? 0;
  const resolved = [
    kept > 0 && `${kept} kept`,
    undone > 0 && `${undone} undone`,
  ].filter(Boolean);

  return (
    <div className="@container/review shrink-0">
      <div
        role="toolbar"
        aria-label="Review agent changes"
        className="bg-sidebar flex min-h-9 items-center gap-1 border-b px-2 @max-[18rem]/review:flex-wrap @max-[18rem]/review:py-0.5 pointer-coarse:min-h-11"
      >
        <FileDiffIcon
          aria-hidden
          className="text-faint-foreground ml-1 size-3.5 shrink-0"
        />
        <p
          aria-live="polite"
          className="flex min-w-12 flex-1 items-baseline gap-2 truncate text-[12.5px]"
        >
          {review.running ? (
            <span className="text-muted-foreground">
              The agent is still editing this file
            </span>
          ) : hasChanges ? (
            <span className="shrink-0 tabular-nums">
              <span className="@max-lg/review:hidden">Review </span>
              {active + 1} of {count}
              <span className="@max-lg/review:hidden">
                {count === 1 ? " change" : " changes"}
              </span>
            </span>
          ) : summary ? (
            <span className="text-muted-foreground">No changes left</span>
          ) : (
            <span className="text-muted-foreground">Comparing…</span>
          )}
          {resolved.length > 0 && (
            <span className="text-faint-foreground truncate text-[11.5px] tabular-nums @max-lg/review:hidden">
              {resolved.join(" · ")}
            </span>
          )}
        </p>

        <div className="flex shrink-0 items-center gap-0.5">
          <Hint label="Previous change" keys={["⌥", "↑"]}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Previous change"
              disabled={!hasChanges}
              onClick={() => step(-1)}
            >
              <ChevronUpIcon />
            </Button>
          </Hint>
          <Hint label="Next change" keys={["⌥", "↓"]}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Next change"
              disabled={!hasChanges}
              onClick={() => step(1)}
            >
              <ChevronDownIcon />
            </Button>
          </Hint>
        </div>
        <span
          aria-hidden
          className="bg-border mx-1 h-4 w-px @max-[18rem]/review:hidden"
        />
        <div className="flex shrink-0 items-center gap-0.5 @max-[18rem]/review:w-full @max-[18rem]/review:justify-end">
          <Hint
            label={
              review.createdFile
                ? "Remove this new file"
                : "Undo every change left in this file"
            }
          >
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled || !hasChanges}
              onClick={undoAll}
            >
              {busy === "undo" ? <Spinner /> : <Undo2Icon />}
              <span className="@max-lg/review:sr-only">Undo all</span>
            </Button>
          </Hint>
          <Hint label="Keep every change left in this file">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={disabled}
              onClick={keepAll}
            >
              {busy === "keep" ? <Spinner /> : <CheckIcon />}
              <span className="@max-lg/review:sr-only">Keep all</span>
            </Button>
          </Hint>

          {fileCount > 1 && nextFile && (
            <Hint
              label={`Next file to review: ${nextFile.path} (${fileCount} files)`}
            >
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={goNextFile}
                aria-label={`Next file to review: ${nextFile.path}`}
              >
                <span className="@max-lg/review:sr-only">Next file</span>
                <SkipForwardIcon />
              </Button>
            </Hint>
          )}
        </div>
        <span className="sr-only">
          Keep the current change with {mod}+Shift+Enter, undo it with {mod}
          +Shift+Backspace.
        </span>
      </div>
    </div>
  );
};
