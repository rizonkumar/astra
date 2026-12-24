"use client";

import {
  CircleAlertIcon,
  CircleCheckIcon,
  TriangleAlertIcon,
  WrenchIcon,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { EmptyState } from "@/components/empty-state";
import { FileTypeIcon } from "@/components/file-type-icon";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useEditorBranch } from "@/features/branches/store/use-editor-branch";
import { askAgentToFix } from "@/features/editor/lib/agent-bridge";
import {
  useAiFeatures,
  useEditorPreferences,
} from "@/features/editor/store/use-editor-preferences";
import {
  describeProjectCheck,
  isKeptUpToDate,
} from "@/features/intellisense/lib/project-check";
import { useIntelStore } from "@/features/intellisense/store/use-intel-store";
import { useProjectCheckStore } from "@/features/intellisense/store/use-project-check";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";
import { useProjectPaths } from "@/features/workbench/hooks/use-project-paths";
import {
  isDesktopViewport,
  openProjectFile,
} from "@/features/workbench/lib/workspace";

import type { Id } from "../../../../../convex/_generated/dataModel";
import { IconButton } from "../workspace/icon-button";
import {
  fixRequest,
  useListedProblemCounts,
  useListedProblems,
  type Problem,
} from "./problems";

/** Rows shown before asking for more: a broken project can have thousands. */
const PAGE = 300;

/** Beside the tabs: how many problems the list below has. */
export const ProblemsActions = () => {
  const { errors, warnings } = useListedProblemCounts();
  return (
    <span className="text-muted-foreground flex items-center gap-2 px-1 text-[11px] tabular-nums">
      <span className="sr-only">Listed below:</span>
      <span className="flex items-center gap-1">
        <CircleAlertIcon aria-hidden className="size-3 stroke-[1.5]" />
        {errors}
        <span className="sr-only">errors,</span>
      </span>
      <span className="flex items-center gap-1">
        <TriangleAlertIcon aria-hidden className="size-3 stroke-[1.5]" />
        {warnings}
        <span className="sr-only">warnings</span>
      </span>
    </span>
  );
};

/** What the list covers, and the check of every file in the project. */
const CheckBar = ({ projectId }: { projectId: Id<"projects"> }) => {
  const check = useProjectCheckStore();
  const typesLoaded = useIntelStore((store) => store.packagesLoaded);
  const enabled = useEditorPreferences((store) => store.codeIntelligence);
  const { status, checked, total } = check;
  const running = status === "waiting" || status === "checking";

  let text = describeProjectCheck(check, typesLoaded);
  let action = status === "idle" ? "Check all files" : "Check again";
  if (status === "failed") action = "Try again";
  if (running) action = "Stop";
  if (!enabled) {
    text = "Code intelligence is off, so your code isn't checked here.";
    action = "Turn it on";
  }
  const onClick = () => {
    if (!enabled) {
      useEditorPreferences.getState().togglePreference("codeIntelligence");
    } else if (running) check.stop();
    else check.check(projectId);
  };

  return (
    <div className="flex min-h-8 shrink-0 items-center gap-2 border-b py-0.5 pr-1.5 pl-3 text-[12px]">
      {running && <Spinner aria-hidden className="size-3 shrink-0" />}
      <p className="text-muted-foreground min-w-0 flex-1">
        <span role="status">{text}</span>
        {status === "checking" && (
          <span
            role="progressbar"
            aria-label="Files checked"
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={checked}
            className="ml-1.5 tabular-nums"
          >
            {checked.toLocaleString("en")} of {total.toLocaleString("en")}
          </span>
        )}
      </p>
      {/* One button, so the focus stays when what it does changes. */}
      <Button
        variant="ghost"
        size="xs"
        className="text-muted-foreground hover:text-foreground h-7 shrink-0 pointer-coarse:h-10"
        onClick={onClick}
      >
        {action}
      </Button>
    </div>
  );
};

/** What to say when the list is empty: only what was really looked at. */
const useEmptyText = () => {
  const check = useProjectCheckStore();
  const { status, typed, unanswered } = check;
  const outdated = check.outdated && !isKeptUpToDate(check);
  const enabled = useEditorPreferences((store) => store.codeIntelligence);
  const typesPending = useIntelStore(
    (store) => store.session !== null && !store.packagesLoaded,
  );
  // Then nothing looked at the code, the open files included.
  if (!enabled || status === "failed") {
    return "No problems in the dev server's output.";
  }
  if (status === "waiting" || status === "checking") {
    return "No problems so far.";
  }
  if (status === "done" || status === "stopped") {
    return status === "done" && typed && !outdated && unanswered === 0
      ? "No type errors in the project, and no problems in the open files or the dev server's output."
      : "No problems in what was checked.";
  }
  return typesPending
    ? "No problems in the open files. Start the preview or a terminal to check them against your packages' types too."
    : "No problems in the open files or the dev server's output.";
};

const groupByPath = (problems: Problem[]) => {
  const groups = new Map<string, Problem[]>();
  for (const problem of problems) {
    const group = groups.get(problem.path);
    if (group) group.push(problem);
    else groups.set(problem.path, [problem]);
  }
  return groups;
};

const ProblemList = ({
  projectId,
  problems,
}: {
  projectId: Id<"projects">;
  problems: Problem[];
}) => {
  const [limit, setLimit] = useState(PAGE);
  const listRef = useRef<HTMLUListElement>(null);
  /** The button may be gone after this: the first new row takes the focus. */
  const showMore = () => {
    flushSync(() => setLimit(limit + PAGE));
    listRef.current
      ?.querySelectorAll<HTMLElement>("[data-problem]")
      [limit]?.focus();
  };
  const { canEdit } = useProjectAccess(projectId);
  const canFix = useAiFeatures() && canEdit;
  const onBranch = useEditorBranch(projectId) !== null;
  // Has the files only the branch on show has, which main's list doesn't.
  const session = useIntelStore((store) => store.session);
  const { files } = useProjectPaths(projectId);
  const byPath = useMemo(
    () => new Map(files.map((file) => [file.path, file.id])),
    [files],
  );
  const idOf = (path: string) =>
    session?.fileAt(path) ?? byPath.get(path) ?? null;

  const all = useMemo(() => groupByPath(problems), [problems]);
  const shown = useMemo(
    () => groupByPath([...all.values()].flat().slice(0, limit)),
    [all, limit],
  );

  const open = ({ path, line, column }: Problem) => {
    const fileId = idOf(path);
    if (!fileId) return;
    openProjectFile(projectId, fileId, path, {
      isDesktop: isDesktopViewport(),
      // Problems count columns from 1, the editor from 0.
      target: { line, column: column - 1 },
    });
  };

  return (
    <ul
      ref={listRef}
      aria-label="Problems by file"
      className="min-h-0 flex-1 overflow-y-auto py-1 text-[13px]"
    >
      {[...shown].map(([path, items]) => {
        const name = path.split("/").pop() ?? path;
        const folder = path.slice(0, -name.length - 1);
        const inFile = all.get(path) ?? items;
        const canOpen = idOf(path) !== null;
        return (
          <li key={path}>
            <div className="flex h-7 items-center gap-1.5 pr-1.5 pl-3 pointer-coarse:h-10">
              <FileTypeIcon fileName={name} className="size-4 shrink-0" />
              <span title={path} className="truncate">
                {name}
              </span>
              {folder && (
                <span
                  title={path}
                  className="text-faint-foreground min-w-0 shrink-[99] truncate font-mono text-[11px]"
                >
                  {folder}
                </span>
              )}
              <span
                aria-label={`${inFile.length} ${inFile.length === 1 ? "problem" : "problems"}`}
                className="bg-muted text-muted-foreground ml-1 shrink-0 rounded-full px-1.5 text-[11px] tabular-nums"
              >
                {inFile.length}
              </span>
              {canFix && (
                <IconButton
                  label="Fix with agent"
                  aria-label={`Fix with agent: ${path}`}
                  className="ml-auto size-7 shrink-0 pointer-coarse:size-10"
                  onClick={() =>
                    askAgentToFix(fixRequest(path, inFile, onBranch))
                  }
                >
                  <WrenchIcon className="size-3.5 stroke-[1.5]" />
                </IconButton>
              )}
            </div>
            <ul>
              {items.map((problem, index) => (
                <li
                  key={`${problem.line}:${problem.column}:${problem.source ?? ""}:${problem.message}:${index}`}
                >
                  <button
                    type="button"
                    data-problem=""
                    disabled={!canOpen}
                    onClick={() => open(problem)}
                    className="hover:bg-muted/60 focus-visible:outline-ring flex min-h-7 w-full items-start gap-2 py-1 pr-3 pl-8 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 disabled:cursor-default pointer-coarse:min-h-10"
                  >
                    {problem.severity === "error" ? (
                      <CircleAlertIcon
                        aria-label="Error"
                        className="text-destructive mt-0.5 size-3.5 shrink-0 stroke-[1.5]"
                      />
                    ) : (
                      <TriangleAlertIcon
                        aria-label="Warning"
                        className="text-warning mt-0.5 size-3.5 shrink-0 stroke-[1.5]"
                      />
                    )}
                    <span className="min-w-0 flex-1 break-words">
                      {problem.message}
                      {problem.source && (
                        <span className="text-faint-foreground ml-1.5 font-mono text-[11px]">
                          {problem.source}
                        </span>
                      )}
                    </span>
                    <span className="text-faint-foreground shrink-0 font-mono text-[11px] tabular-nums">
                      [Ln {problem.line}, Col {problem.column}]
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </li>
        );
      })}
      {problems.length > limit && (
        <li className="px-3 py-1.5">
          <Button
            variant="outline"
            size="xs"
            className="h-7 pointer-coarse:h-10"
            onClick={showMore}
          >
            Show more ({(problems.length - limit).toLocaleString("en")} left)
          </Button>
        </li>
      )}
    </ul>
  );
};

export const ProblemsView = ({ projectId }: { projectId: Id<"projects"> }) => {
  const problems = useListedProblems();
  const emptyText = useEmptyText();
  return (
    <div className="flex size-full flex-col">
      <CheckBar projectId={projectId} />
      {problems.length === 0 ? (
        <EmptyState icon={CircleCheckIcon} className="py-4">
          {emptyText}
        </EmptyState>
      ) : (
        <ProblemList projectId={projectId} problems={problems} />
      )}
    </div>
  );
};
