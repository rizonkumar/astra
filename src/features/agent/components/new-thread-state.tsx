"use client";

import { useQuery } from "convex/react";
import {
  BookOpenIcon,
  CheckIcon,
  ChevronDownIcon,
  FileDiffIcon,
  GitBranchIcon,
  GitBranchPlusIcon,
  GlobeIcon,
  ListChecksIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, type ReactNode } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { CompareModelButton } from "@/features/compare/components/compare-model-button";
import { useProjectThreads } from "@/features/conversations/hooks/use-conversations";
import type { ThreadSummary } from "@/features/conversations/types";
import { prefillAgent } from "@/features/editor/lib/agent-bridge";
import { PullPicker } from "@/features/pull-review/components/pull-picker";
import { PinnedMark } from "@/features/projects/components/pinned-mark";
import { useProjectPins } from "@/features/projects/hooks/use-project-pins";
import { pinnedFirst } from "@/features/projects/lib/pinned-first";
import { useIsEmptyProject } from "@/features/projects/hooks/use-files";
import type { PullSummary } from "@/features/pull-review/lib/pulls";
import { IssuePicker } from "@/features/source-control/components/issue-picker";
import type { IssueSummary } from "@/features/source-control/lib/issues";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import type { ProjectView } from "../../../../convex/projects";
import { useNow } from "../hooks/use-now";
import { useThreadDetails } from "../hooks/use-thread-details";
import { shortRelativeTime } from "../lib/relative-time";
import { agentHref, editorHref } from "../lib/routes";
import {
  fallbackThreadState,
  useIsUnread,
  useThreadBoard,
  type BoardThread,
} from "../lib/thread-state";
import { RowTitle, titleWithDetail } from "./sidebar/primitives";
import { StatusGlyph } from "./thread-status";
import { DASHBOARD_HREF } from "@/lib/routes";

const PLAN_PROMPT =
  "Plan this before changing anything: ask me what's unclear, then write the steps. The idea: ";
const REVIEW_PROMPT =
  "Review the latest changes in this project: look for bugs, missed edge cases and anything that doesn't match the rest of the code. List what to fix, most important first.";
const EXPLAIN_PROMPT =
  "Explain this project: what it does, how it is structured, the main files and how to run it.";

const pickerClass =
  "text-muted-foreground hover:text-foreground data-[state=open]:text-foreground focus-visible:outline-ring flex h-7 max-w-[14rem] min-w-0 items-center gap-1.5 rounded-md px-1.5 text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10 [&_svg]:size-3.5 [&_svg]:shrink-0";

const Picker = ({
  label,
  icon,
  value,
  children,
}: {
  label: string;
  icon: ReactNode;
  value: string;
  children: ReactNode;
}) => (
  <DropdownMenu>
    <DropdownMenuTrigger
      className={pickerClass}
      aria-label={`${label}: ${value}`}
    >
      {icon}
      <span className="truncate">{value}</span>
      <ChevronDownIcon className="text-faint-foreground" />
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" className="w-64">
      <DropdownMenuLabel className="text-faint-foreground text-[11.5px] font-medium">
        {label}
      </DropdownMenuLabel>
      {children}
    </DropdownMenuContent>
  </DropdownMenu>
);

const suggestionClass =
  "text-muted-foreground hover:text-foreground hover:bg-muted/60 focus-visible:outline-ring flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 disabled:pointer-events-none disabled:opacity-50 pointer-coarse:h-10 [&>svg]:size-3.5 [&>svg]:shrink-0 [&>svg]:stroke-[1.5]";

/** A quiet text button under the composer. */
const Suggestion = ({
  icon,
  label,
  disabled,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className={suggestionClass}
  >
    {icon}
    {label}
  </button>
);

const RECENT_COUNT = 5;

const RecentThreadRow = ({
  thread,
  detail,
  boardThread,
  now,
}: {
  thread: ThreadSummary;
  /** What tells it from another thread with its title. */
  detail?: string;
  boardThread: BoardThread | undefined;
  now: number;
}) => {
  const state = boardThread?.state ?? fallbackThreadState(thread.status);
  const unread = useIsUnread(
    { _id: thread._id, updatedAt: thread.updatedAt, state },
    null,
  );
  return (
    <li>
      <Link
        href={agentHref(thread.projectId, { thread: thread._id })}
        title={titleWithDetail(thread.title, detail)}
        className={cn(
          "hover:bg-muted/60 focus-visible:outline-ring flex h-8 min-w-0 items-center gap-2.5 rounded-md px-2 text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10",
          unread
            ? "text-foreground"
            : "text-muted-foreground hover:text-foreground",
        )}
      >
        <StatusGlyph state={state} unread={unread} />
        <RowTitle detail={detail} className="flex-1">
          {thread.title}
        </RowTitle>
        <time
          dateTime={new Date(thread.updatedAt).toISOString()}
          className="text-faint-foreground shrink-0 font-mono text-[11px] tabular-nums"
        >
          {shortRelativeTime(thread.updatedAt, now)}
        </time>
      </Link>
    </li>
  );
};

/** The project's latest threads, one click to reopen; a hint when there are none. */
const RecentThreads = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { results, status, loadMore } = useProjectThreads(
    projectId,
    RECENT_COUNT,
    { unarchived: true },
  );
  // Archiving or deleting some of them makes room for the next ones.
  const isShort = status === "CanLoadMore" && results.length < RECENT_COUNT;
  useEffect(() => {
    if (isShort) loadMore(RECENT_COUNT);
  }, [isShort, loadMore]);
  const board = useThreadBoard();
  const now = useNow();
  const boardById = useMemo(
    () => new Map((board ?? []).map((thread) => [thread._id, thread])),
    [board],
  );
  const recent = useMemo(() => results.slice(0, RECENT_COUNT), [results]);
  const details = useThreadDetails(recent, boardById);

  if (status === "LoadingFirstPage") {
    return (
      <div aria-hidden className="flex flex-col gap-px pt-13">
        {[72, 56, 64].map((width) => (
          <div key={width} className="flex h-8 items-center gap-2.5 px-2">
            <Skeleton className="size-3.5 rounded-full" />
            <Skeleton className="h-3" style={{ width: `${width}%` }} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <section aria-labelledby="recent-threads" className="flex flex-col pt-6">
      <div className="flex h-7 items-center justify-between px-2">
        <h2 id="recent-threads" className="label-micro text-faint-foreground">
          Recent in this project
        </h2>
        {status !== "Exhausted" && (
          <Link
            href="/agent"
            className="text-faint-foreground hover:text-foreground focus-visible:outline-ring rounded-sm text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2"
          >
            All threads
          </Link>
        )}
      </div>
      {results.length === 0 && status === "Exhausted" ? (
        <p className="text-faint-foreground px-2 py-1.5 text-[13px]">
          No open threads in this project. Start one above and it shows up here.
        </p>
      ) : (
        <ul className="flex flex-col gap-px">
          {recent.map((thread) => (
            <RecentThreadRow
              key={thread._id}
              thread={thread}
              detail={details.get(thread._id)}
              boardThread={boardById.get(thread._id)}
              now={now}
            />
          ))}
        </ul>
      )}
    </section>
  );
};

/** The page heading: the project's name, which also switches projects. */
const ProjectHeading = ({
  project,
}: {
  project: Doc<"projects"> | null | undefined;
}) => {
  const router = useRouter();
  const projects = useQuery(api.projects.get);
  const { pins } = useProjectPins();

  if (project === undefined) {
    return <Skeleton className="mx-1 h-7 w-48" />;
  }

  return (
    <h1 className="min-w-0">
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`Project: ${project?.name ?? "none"}. Switch project`}
          title={project?.name}
          className="group/heading hover:bg-muted/60 data-[state=open]:bg-muted/60 focus-visible:outline-ring -mx-1 flex max-w-full min-w-0 items-center gap-1.5 rounded-md px-2 py-0.5 transition-colors duration-(--duration-fast) focus-visible:outline-2"
        >
          <span className="font-display truncate text-[22px] font-semibold tracking-[-0.02em] sm:text-[27px]">
            {project?.name ?? "Project not found"}
          </span>
          <ChevronDownIcon className="text-faint-foreground group-hover/heading:text-muted-foreground size-4 shrink-0 stroke-[1.5] transition-colors duration-(--duration-fast)" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuLabel className="text-faint-foreground text-[11.5px] font-medium">
            Project
          </DropdownMenuLabel>
          {pinnedFirst(projects ?? [], pins).map((item) => (
            <DropdownMenuItem
              key={item._id}
              onSelect={() => router.push(agentHref(item._id))}
            >
              <span className="min-w-0 flex-1 truncate" title={item.name}>
                {item.name}
              </span>
              {pins.has(item._id) && <PinnedMark />}
              {item._id === project?._id && <CheckIcon />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link href={DASHBOARD_HREF}>New project…</Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </h1>
  );
};

/**
 * A new thread (T3 Code / Cursor style): the project as the heading, branch
 * and environment beside it, the composer a little above centre, quiet
 * suggestions, then the project's latest threads.
 */
export const NewThreadState = ({
  project,
  canEdit,
  composer,
  onSend,
  onIssue,
  onPull,
  onBranch,
  onBranchChange,
  chatModel,
  compareWith,
  onCompareWithChange,
}: {
  project: ProjectView | null | undefined;
  /** False for people who only view: the project and its threads, no more. */
  canEdit: boolean;
  /** The composer, placed by the workspace. */
  composer: ReactNode;
  /** Sends a prompt right away (read-only "Ask" mode). */
  onSend: (prompt: string) => void;
  /** Starts the agent on a GitHub issue. */
  onIssue: (issue: IssueSummary) => void;
  /** Has the agent review a GitHub pull request. */
  onPull: (pull: PullSummary) => void;
  /** The new thread works on its own branch instead of main. */
  onBranch: boolean;
  onBranchChange: (onBranch: boolean) => void;
  chatModel: string;
  /** A second model that gets the same task, on a branch of its own. */
  compareWith: string | null;
  onCompareWithChange: (modelRef: string | null) => void;
}) => {
  let branchLabel = onBranch ? "New branch" : "Work on main";
  if (compareWith) branchLabel = "Two new branches";
  const plan = () => prefillAgent(PLAN_PROMPT);
  const emptyProject = useIsEmptyProject(project?._id);

  return (
    <div className="flex min-h-full w-full flex-col items-center px-3 sm:px-6">
      {/* Uneven spacers sit the prompt a little above centre. */}
      <div aria-hidden className="min-h-8 flex-[2]" />
      <div className="flex w-full max-w-3xl flex-col">
        <div className="flex min-w-0 flex-col gap-1 px-1 pb-3">
          <ProjectHeading project={project} />
          {canEdit && (
            <div className="-mx-0.5 flex min-w-0 flex-wrap items-center gap-x-1">
              <Picker
                label="Base branch"
                icon={<GitBranchIcon />}
                value={project?.git?.branch ?? "main"}
              >
                {project?.git ? (
                  <DropdownMenuItem disabled>
                    <span className="min-w-0 flex-1 truncate font-mono text-xs">
                      {project.git.owner}/{project.git.repo} ·{" "}
                      {project.git.branch}
                    </span>
                    <CheckIcon />
                  </DropdownMenuItem>
                ) : (
                  <p className="text-muted-foreground px-2 pb-1.5 text-xs">
                    The project&apos;s main files. Not on GitHub: connect a
                    repository in Source control to start threads from issues
                    and open pull requests from branches.
                  </p>
                )}
                {project && (
                  <DropdownMenuItem asChild>
                    <Link href={editorHref(project._id)}>
                      Source control in the Editor
                    </Link>
                  </DropdownMenuItem>
                )}
              </Picker>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-pressed={onBranch || compareWith !== null}
                    disabled={compareWith !== null}
                    onClick={() => onBranchChange(!onBranch)}
                    className={cn(
                      pickerClass,
                      (onBranch || compareWith) &&
                        "bg-muted/60 text-foreground",
                    )}
                  >
                    <GitBranchPlusIcon />
                    <span className="truncate">{branchLabel}</span>
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-64">
                  {onBranch
                    ? "The thread works on its own branch, flint/…, so several threads can run at once. Review it, then merge it into main."
                    : "The thread edits the main files directly."}
                </TooltipContent>
              </Tooltip>
              <CompareModelButton
                chatModel={chatModel}
                value={compareWith}
                onChange={onCompareWithChange}
                className={pickerClass}
              />
              <Picker label="Environment" icon={<GlobeIcon />} value="Browser">
                <DropdownMenuItem
                  disabled
                  className="flex-col items-start gap-0.5"
                >
                  <span className="flex w-full items-center gap-2">
                    <span className="flex-1">Browser</span>
                    <CheckIcon />
                  </span>
                  <span className="text-muted-foreground text-xs">
                    Commands and the dev server run in this tab (WebContainer).
                  </span>
                </DropdownMenuItem>
              </Picker>
            </div>
          )}
        </div>

        {composer}

        {canEdit && (
          <div
            role="group"
            aria-label="Suggestions"
            className="flex flex-wrap items-center gap-x-0.5 gap-y-1 pt-2"
          >
            <Suggestion
              icon={<ListChecksIcon />}
              label="Plan a new idea"
              disabled={!project}
              onClick={plan}
            />
            {/* An empty project has nothing to review or explain. */}
            {!emptyProject && (
              <>
                <Suggestion
                  icon={<FileDiffIcon />}
                  label="Review changes"
                  disabled={!project}
                  onClick={() => prefillAgent(REVIEW_PROMPT)}
                />
                <Suggestion
                  icon={<BookOpenIcon />}
                  label="Explain this project"
                  disabled={!project}
                  onClick={() => onSend(EXPLAIN_PROMPT)}
                />
              </>
            )}
            {project?.git && project.role === "owner" && (
              <>
                <IssuePicker
                  projectId={project._id}
                  onPick={onIssue}
                  className={suggestionClass}
                />
                <PullPicker
                  projectId={project._id}
                  onPick={onPull}
                  className={suggestionClass}
                />
              </>
            )}
          </div>
        )}

        {project && <RecentThreads projectId={project._id} />}
      </div>
      <div aria-hidden className="min-h-10 flex-[3]" />
    </div>
  );
};
