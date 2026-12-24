"use client";

import {
  CheckIcon,
  ChevronRightIcon,
  CircleDashedIcon,
  ExternalLinkIcon,
  MessageSquareIcon,
  RefreshCwIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { ErrorState } from "@/components/error-state";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useSendToThread } from "@/features/conversations/hooks/use-send-to-thread";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { usePullFeedback } from "../hooks/use-pull-feedback";
import {
  checksSummary,
  suggestedIds,
  type CheckState,
  type PullCheck,
  type PullComment,
} from "../lib/pull-feedback";

const CHECK_ICON: Record<CheckState, ReactNode> = {
  failed: <XIcon className="text-destructive" />,
  pending: <Spinner className="text-muted-foreground" />,
  passed: <CheckIcon className="text-success" />,
  skipped: <CircleDashedIcon className="text-faint-foreground" />,
};

const CHECK_LABEL: Record<CheckState, string> = {
  failed: "Failed",
  pending: "Running",
  passed: "Passed",
  skipped: "Skipped",
};

/** One line of the list: a tick box when it can be fixed, its text and a link. */
const Row = ({
  icon,
  title,
  detail,
  url,
  checked,
  onCheck,
}: {
  icon: ReactNode;
  title: string;
  detail: string | null;
  url: string | null;
  checked: boolean;
  /** Absent for rows the agent has nothing to do for. */
  onCheck?: () => void;
}) => (
  <li className="flex min-h-7 items-start gap-2 py-1 pointer-coarse:min-h-10">
    <label className="flex min-w-0 flex-1 items-start gap-2">
      <span className="flex h-5 w-4 shrink-0 items-center">
        {onCheck && (
          <Checkbox
            checked={checked}
            onCheckedChange={onCheck}
            aria-label={`Fix: ${title}`}
          />
        )}
      </span>
      <span
        aria-hidden
        className="text-muted-foreground flex h-5 shrink-0 items-center [&_svg]:size-3.5"
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1 text-[12.5px] leading-5">
        <span className="block truncate" title={title}>
          {title}
        </span>
        {detail && (
          <span className="text-muted-foreground line-clamp-2 text-xs leading-4.5 break-words">
            {detail}
          </span>
        )}
      </span>
    </label>
    {url && (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Open ${title} on GitHub`}
        className="text-faint-foreground hover:text-foreground focus-visible:outline-ring flex size-5 shrink-0 items-center justify-center rounded-sm focus-visible:outline-2 pointer-coarse:size-9"
      >
        <ExternalLinkIcon className="size-3.5" />
      </a>
    )}
  </li>
);

const commentTitle = ({ author, path, line }: PullComment) => {
  if (!path) return author;
  const name = path.slice(path.lastIndexOf("/") + 1);
  return `${author} on ${name}${line ? `:${line}` : ""}`;
};

/**
 * An open pull request's checks and comments, with "Fix with agent" for the
 * ticked ones and "Update pull request" once the branch has moved on.
 */
export const PullFeedbackSection = ({
  branchId,
  conversationId,
  running,
  unpushed,
  updating,
  onUpdate,
}: {
  branchId: Id<"branches">;
  conversationId: Id<"conversations"> | null;
  /** The agent is working on this branch. */
  running: boolean;
  /** The branch has changes the pull request doesn't. */
  unpushed: boolean;
  updating: boolean;
  onUpdate: () => void;
}) => {
  const { data, error, loading, refresh, writePrompt } =
    usePullFeedback(branchId);
  const { send, sending } = useSendToThread(conversationId);
  const [expanded, setExpanded] = useState<boolean | null>(null);
  /** What the user ticked or unticked; the rest follows the suggestion. */
  const [picks, setPicks] = useState<Record<string, boolean>>({});

  const failed = data?.checks.filter((check) => check.state === "failed") ?? [];
  const comments = data?.comments ?? [];
  const suggested = new Set(data ? suggestedIds(data) : []);
  const isPicked = (id: string) => picks[id] ?? suggested.has(id);
  const fixable = [...failed, ...comments].map((item) => item.id);
  const picked = fixable.filter(isPicked);
  // Opens by itself when there is something to do.
  const open = expanded ?? suggested.size > 0;

  const toggle = (id: string) =>
    setPicks((current) => ({ ...current, [id]: !isPicked(id) }));

  const fix = async () => {
    const sent = await send(() => writePrompt(picked));
    if (sent) setExpanded(false);
    else void refresh();
  };

  const summary = data
    ? [
        checksSummary(data.checks) || "No checks",
        comments.length > 0 && plural(comments.length, "comment"),
      ]
        .filter(Boolean)
        .join(" · ")
    : null;

  const checkRow = (check: PullCheck) => (
    <Row
      key={check.id}
      icon={CHECK_ICON[check.state]}
      title={check.name}
      detail={check.summary ?? CHECK_LABEL[check.state]}
      url={check.url}
      checked={isPicked(check.id)}
      onCheck={check.state === "failed" ? () => toggle(check.id) : undefined}
    />
  );

  return (
    <section aria-label="Pull request" className="shrink-0 border-b">
      <div className="flex min-h-9 items-center gap-1 pr-1.5 pl-3">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setExpanded(!open)}
          className="focus-visible:outline-ring flex min-w-0 flex-1 items-center gap-1.5 self-stretch rounded-xs text-left text-[12.5px] focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:min-h-10"
        >
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "text-faint-foreground size-3.5 shrink-0 transition-transform duration-(--duration-fast)",
              open && "rotate-90",
            )}
          />
          <span className="shrink-0 font-medium">Pull request</span>
          {summary ? (
            <span
              title={summary}
              className="text-muted-foreground min-w-0 truncate tabular-nums"
            >
              {summary}
            </span>
          ) : (
            !error && <Skeleton className="h-3 w-24" />
          )}
        </button>
        <IconButton
          type="button"
          size="icon-xs"
          label="Check GitHub again"
          disabled={loading}
          onClick={() => void refresh()}
        >
          {loading ? <Spinner /> : <RefreshCwIcon />}
        </IconButton>
      </div>

      {open && (
        <div className="max-h-56 overflow-y-auto px-3 pb-2">
          {error && !data && (
            <ErrorState
              size="inline"
              title="Couldn't read the pull request"
              onRetry={() => void refresh()}
              retrying={loading}
              className="px-0"
            >
              {error}
            </ErrorState>
          )}
          {data && data.checks.length + comments.length === 0 && (
            <p className="text-muted-foreground py-1 text-xs">
              No checks or comments yet. They show up here as they come in.
            </p>
          )}
          {data && data.checks.length + comments.length > 0 && (
            <ul>
              {data.checks.map(checkRow)}
              {comments.map((comment) => (
                <Row
                  key={comment.id}
                  icon={<MessageSquareIcon />}
                  title={commentTitle(comment)}
                  detail={comment.body}
                  url={comment.url}
                  checked={isPicked(comment.id)}
                  onCheck={() => toggle(comment.id)}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      {((open && fixable.length > 0) || unpushed) && (
        <div className="flex flex-wrap items-center gap-2 px-3 pb-2">
          <span className="text-faint-foreground min-w-0 flex-1 text-[11.5px]">
            {running
              ? "The agent is working on this branch"
              : unpushed
                ? "Changes not pushed yet"
                : `${picked.length} picked`}
          </span>
          {open && fixable.length > 0 && conversationId && (
            <Button
              type="button"
              variant={unpushed ? "ghost" : "secondary"}
              size="xs"
              disabled={picked.length === 0 || running || sending}
              onClick={() => void fix()}
            >
              {sending ? (
                <Spinner className="size-3.5" />
              ) : (
                <WrenchIcon className="size-3.5" />
              )}
              Fix with agent
            </Button>
          )}
          {unpushed && (
            <Button
              type="button"
              variant="secondary"
              size="xs"
              disabled={running || updating}
              onClick={onUpdate}
            >
              {updating && <Spinner className="size-3.5" />}
              Update pull request
            </Button>
          )}
        </div>
      )}
    </section>
  );
};
