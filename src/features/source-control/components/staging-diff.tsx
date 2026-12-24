"use client";

import { useMutation, useQuery } from "convex/react";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { WrapButton } from "@/features/agent/components/diff-parts";
import { LineText } from "@/features/agent/components/line-text";
import { useDiffTokens } from "@/features/agent/hooks/use-diff-tokens";
import { useDiffPreferences } from "@/features/agent/store/use-diff-preferences";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import type { DiffLine } from "@/lib/diff";
import { lineChanges } from "@/lib/diff-words";
import { isSecretFile } from "@/lib/secret-paths";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useGitRequest } from "../hooks/use-git-request";
import {
  fileHunks,
  showLine,
  stageHunk,
  unstageHunk,
  type FileHunk,
} from "../lib/hunks";
import { stagedText } from "../lib/staging";
import type { GitChange } from "../lib/types";

type BaseBlob = { binary: true } | { binary: false; content: string };

/** Changes and lines of one change shown at first, so a huge diff can't stall. */
const HUNK_LIMIT = 100;
const LINE_LIMIT = 400;

const STYLES = {
  add: "bg-diff-add/10",
  del: "bg-diff-del/10",
  context: "",
} as const;
const SIGN = { add: "+", del: "−", context: " " } as const;
const SIGN_LABEL = {
  add: "added",
  del: "removed",
  context: undefined,
} as const;

const ENDING = { crlf: "CRLF", lf: "LF", none: "no newline" } as const;

const shownText = (line: DiffLine) => showLine(line.text).text;

type Tokens = ReturnType<typeof useDiffTokens>;

const HunkLines = ({ rows, tokens }: { rows: DiffLine[]; tokens: Tokens }) => {
  const wrap = useDiffPreferences((store) => store.wrap);
  const [all, setAll] = useState(false);
  const { marks } = useMemo(() => lineChanges(rows, shownText), [rows]);
  // Line breaks are named only when they are part of what changed.
  const endings = new Set(
    rows.flatMap((line) =>
      line.type === "context" ? [] : [showLine(line.text).ending],
    ),
  );
  return (
    <>
      <div className="overflow-x-auto">
        <div className={cn(!wrap && "w-max min-w-full")}>
          {(all ? rows : rows.slice(0, LINE_LIMIT)).map((line, index) => {
            const { text, ending } = showLine(line.text);
            return (
              <div key={index} className={cn("flex", STYLES[line.type])}>
                <span className="text-muted-foreground w-10 shrink-0 pr-1 text-right tabular-nums select-none">
                  {line.newNo ?? line.oldNo}
                </span>
                <span
                  role={SIGN_LABEL[line.type] ? "img" : undefined}
                  aria-label={SIGN_LABEL[line.type]}
                  className={cn(
                    "w-4 shrink-0 text-center select-none",
                    line.type === "add" && "text-diff-add",
                    line.type === "del" && "text-diff-del",
                  )}
                >
                  {SIGN[line.type]}
                </span>
                <span
                  className={
                    wrap
                      ? "min-w-0 flex-1 pr-2 [overflow-wrap:anywhere] whitespace-pre-wrap"
                      : "pr-4 whitespace-pre"
                  }
                >
                  <LineText
                    text={text}
                    type={line.type}
                    marks={marks.get(line)}
                    tokens={
                      line.type === "del"
                        ? tokens.before?.[(line.oldNo ?? 0) - 1]
                        : tokens.after?.[(line.newNo ?? 0) - 1]
                    }
                  />
                </span>
                {line.type !== "context" &&
                  (endings.size > 1 || ending === "none") && (
                    <span className="text-muted-foreground shrink-0 pr-3 text-[10px] select-none">
                      {ENDING[ending]}
                    </span>
                  )}
              </div>
            );
          })}
        </div>
      </div>
      {!all && rows.length > LINE_LIMIT && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="m-2 font-sans"
          onClick={() => setAll(true)}
        >
          Show {rows.length - LINE_LIMIT} more lines
        </Button>
      )}
    </>
  );
};

const Side = ({
  title,
  path,
  before,
  after,
  tools,
  hunks,
  action,
  pendingKey,
  disabled,
  onAction,
  children,
}: {
  title: string;
  path: string;
  before: string;
  after: string;
  /** Beside the title. */
  tools?: ReactNode;
  hunks: FileHunk[];
  action: "Stage" | "Unstage";
  /** The change being saved, as `action:index`. */
  pendingKey: string | null;
  disabled: boolean;
  onAction: (hunk: FileHunk) => void;
  /** Said instead of the changes when there are none. */
  children?: ReactNode;
}) => {
  const [all, setAll] = useState(false);
  const tokens = useDiffTokens(path, before, after);
  return (
    <section aria-label={title} className="[&+section]:border-t">
      <div className="bg-popover sticky top-0 z-10 flex min-h-8 items-center gap-2 border-b pr-2 pl-3">
        <h3 className="label-micro flex min-w-0 flex-1 items-center gap-2">
          <span className="truncate">{title}</span>
          <span className="text-muted-foreground font-mono tabular-nums">
            {hunks.length}
          </span>
        </h3>
        {tools}
      </div>
      {hunks.length === 0 ? (
        <p className="text-muted-foreground px-3 py-2 text-xs">{children}</p>
      ) : (
        <ul className="font-mono text-[12px] leading-5">
          {(all ? hunks : hunks.slice(0, HUNK_LIMIT)).map((hunk) => (
            <li key={hunk.index} className="border-b last:border-b-0">
              <div className="bg-muted/40 flex items-center gap-2 py-1 pr-2 pl-3 font-sans">
                <span className="text-muted-foreground min-w-0 flex-1 truncate text-[11px] tabular-nums">
                  Change {hunk.index + 1} of {hunks.length} · line{" "}
                  {hunk.newStart + 1}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  className="pointer-coarse:h-10"
                  disabled={disabled}
                  aria-label={`${action} change ${hunk.index + 1} of ${hunks.length}`}
                  onClick={() => onAction(hunk)}
                >
                  {pendingKey === `${action}:${hunk.index}` && (
                    <Spinner className="size-3.5" />
                  )}
                  {action}
                </Button>
              </div>
              <HunkLines rows={hunk.rows} tokens={tokens} />
            </li>
          ))}
        </ul>
      )}
      {!all && hunks.length > HUNK_LIMIT && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="m-2"
          onClick={() => setAll(true)}
        >
          Show {hunks.length - HUNK_LIMIT} more changes
        </Button>
      )}
    </section>
  );
};

/**
 * One changed file as what is staged and what is not, with a button to move
 * each change across. Files that can't be staged in part (binary, deleted
 * whole, too long) show `fallback`.
 */
export const StagingDiff = ({
  projectId,
  change,
  stagedWhole,
  busy,
  fallback,
}: {
  projectId: Id<"projects">;
  change: GitChange;
  stagedWhole: boolean;
  busy: boolean;
  fallback: ReactNode;
}) => {
  const local = useQuery(api.git.fileDiff, { projectId, path: change.path });
  const stageContent = useMutation(api.git.stageContent);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [announced, setAnnounced] = useState("");
  const baseSha = local?.baseSha ?? null;
  const blob = useGitRequest<BaseBlob>(
    "blob",
    baseSha ? { projectId, sha: baseSha } : null,
  );

  const part =
    local?.staged && !local.staged.stale ? local.staged.content : null;
  const base = baseSha
    ? blob.data && !blob.data.binary
      ? blob.data.content
      : null
    : "";
  const working = local?.current ?? null;
  const index = stagedText({
    part: local?.staged ?? null,
    stagedWhole,
    working,
    base,
  });

  const sides = useMemo(() => {
    if (base === null || index === null) return null;
    const staged = fileHunks(base, index);
    const unstaged = working === null ? [] : fileHunks(index, working);
    return staged && unstaged ? { staged, unstaged } : null;
  }, [base, index, working]);

  if (local === undefined || blob.loading) {
    return (
      <div className="flex flex-col gap-2 p-3" aria-busy="true">
        <Skeleton className="h-3 w-1/2" />
        <Skeleton className="h-3 w-4/5" />
        <Skeleton className="h-3 w-3/5" />
      </div>
    );
  }
  // A deletion can only be staged whole, unless part was staged before it.
  if (
    !sides ||
    local.binary ||
    (working === null && part === null) ||
    index === null
  ) {
    return <>{fallback}</>;
  }
  // An empty new file, or line for line the same: nothing to move across.
  if (sides.staged.length === 0 && sides.unstaged.length === 0) {
    return <>{fallback}</>;
  }

  const move = async (action: "Stage" | "Unstage", hunk: FileHunk) => {
    const content =
      action === "Stage" ? stageHunk(index, hunk) : unstageHunk(index, hunk);
    if (content === null) return;
    setPendingKey(`${action}:${hunk.index}`);
    try {
      await stageContent({
        projectId,
        path: change.path,
        content,
        baseSha,
        previous: part,
      });
      setAnnounced(`Change ${hunk.index + 1} ${action.toLowerCase()}d.`);
    } catch (error) {
      toast.error(getMutationErrorMessage(error, "Couldn't update staging."));
    } finally {
      setPendingKey(null);
    }
  };
  const disabled = busy || pendingKey !== null;

  return (
    <>
      <p aria-live="polite" className="sr-only">
        {announced}
      </p>
      {sides.staged.length === 0 && isSecretFile(change.path) && (
        <p className="text-warning border-b px-3 py-2 text-xs">
          This file can hold secrets. It stays out of commits until you stage
          it.
        </p>
      )}
      <Side
        title="Staged"
        path={change.path}
        before={base ?? ""}
        after={index}
        tools={<WrapButton />}
        hunks={sides.staged}
        action="Unstage"
        pendingKey={pendingKey}
        disabled={disabled}
        onAction={(hunk) => void move("Unstage", hunk)}
      >
        Nothing from this file is staged.
      </Side>
      <Side
        title="Not staged"
        path={change.path}
        before={index}
        after={working ?? index}
        hunks={sides.unstaged}
        action="Stage"
        pendingKey={pendingKey}
        disabled={disabled}
        onAction={(hunk) => void move("Stage", hunk)}
      >
        {working === null
          ? "The file was deleted here. Stage it under Changes to commit the deletion."
          : "Every change in this file is staged."}
      </Side>
    </>
  );
};
