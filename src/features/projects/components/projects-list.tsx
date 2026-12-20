"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { formatDistanceStrict } from "date-fns";

import { GitBranchIcon } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { useProjectHref } from "@/features/agent/hooks/use-preferred-layout";
import {
  StackMark,
  stackLabel,
} from "@/features/templates/components/stack-mark";

import type { Doc } from "../../../../convex/_generated/dataModel";
import { useProjects } from "../hooks/use-projects";
import { getProjectIcon } from "../utils/get-project-icon";
import { DeleteProjectDialog } from "./delete-project-dialog";
import { ProjectRowActions } from "./project-row-actions";
import { ProjectStatusChip } from "./project-status-chip";
import { RenameProjectDialog } from "./rename-project-dialog";

const ROW_GRID =
  "grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 px-3 md:grid-cols-[minmax(0,1fr)_7rem_8rem_auto]";
/** With a Branch column, shown only once some project is on GitHub. */
const ROW_GRID_BRANCH =
  "grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 px-3 md:grid-cols-[minmax(0,1fr)_7rem_10rem_8rem_auto]";

/** Re-renders every minute so relative times stay honest. */
const useNow = () => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
};

const formatUpdated = (updatedAt: number, now: number) =>
  now - updatedAt < 60_000
    ? "just now"
    : formatDistanceStrict(updatedAt, now, { addSuffix: true });

interface ProjectRowProps {
  project: Doc<"projects">;
  showBranch: boolean;
  now: number;
  onRename: () => void;
  onDelete: () => void;
}

const ProjectRow = ({
  project,
  showBranch,
  now,
  onRename,
  onDelete,
}: ProjectRowProps) => {
  const projectHref = useProjectHref();
  const stack = stackLabel(project.template);
  const imported = project.importStatus !== undefined;
  return (
    <li
      className={`group/row hover:bg-card focus-within:bg-card relative h-12 rounded-sm transition-colors duration-(--duration-fast) pointer-coarse:h-14 ${showBranch ? ROW_GRID_BRANCH : ROW_GRID}`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="bg-sidebar group-hover/row:bg-muted flex size-7 shrink-0 items-center justify-center rounded-sm transition-colors duration-(--duration-fast)">
          {imported ? (
            getProjectIcon(project, "text-foreground size-3.5")
          ) : (
            <StackMark
              template={project.template}
              className="text-foreground size-3.5"
            />
          )}
        </span>
        <Link
          href={projectHref(project._id)}
          className="focus-visible:after:outline-ring truncate text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-sm focus-visible:after:outline-2 focus-visible:after:-outline-offset-2"
        >
          {project.name}
        </Link>
        <ProjectStatusChip
          project={project}
          className="hidden sm:inline-flex"
        />
      </div>
      <span className="text-muted-foreground hidden truncate text-[13px] md:block">
        {stack ?? (imported ? "GitHub" : "Blank")}
      </span>
      {showBranch && (
        <span className="text-faint-foreground hidden min-w-0 items-center gap-1.5 font-mono text-[11.5px] md:flex">
          {project.git ? (
            <>
              <GitBranchIcon
                aria-hidden
                className="size-3.5 shrink-0 stroke-[1.5]"
              />
              <span
                className="truncate"
                title={`${project.git.owner}/${project.git.repo}`}
              >
                {project.git.branch}
              </span>
            </>
          ) : (
            <span className="opacity-0 transition-opacity duration-(--duration-fast) group-hover/row:opacity-100">
              Not on GitHub
            </span>
          )}
        </span>
      )}
      <time
        dateTime={new Date(project.updatedAt).toISOString()}
        title={new Date(project.updatedAt).toLocaleString()}
        className="text-faint-foreground text-right text-xs tabular-nums sm:text-[13px]"
      >
        {formatUpdated(project.updatedAt, now)}
      </time>
      <div className="relative z-10 flex justify-end opacity-100 transition-opacity duration-(--duration-fast) pointer-fine:opacity-0 pointer-fine:group-focus-within/row:opacity-100 pointer-fine:group-hover/row:opacity-100 pointer-fine:has-[[data-state=open]]:opacity-100">
        <ProjectRowActions
          projectName={project.name}
          onRename={onRename}
          onDelete={onDelete}
        />
      </div>
    </li>
  );
};

const ListSkeleton = () => (
  <ul aria-label="Loading projects" className="flex flex-col">
    {[44, 32, 52].map((width) => (
      <li key={width} className={`h-12 ${ROW_GRID}`}>
        <div className="flex items-center gap-3">
          <Skeleton className="size-7" />
          <Skeleton className="h-3.5" style={{ width: `${width}%` }} />
        </div>
        <Skeleton className="hidden h-3 w-14 md:block" />
        <Skeleton className="ml-auto h-3 w-16" />
        <span className="size-7" />
      </li>
    ))}
  </ul>
);

/** Recent projects; renders nothing until there is at least one. */
export const ProjectsList = () => {
  const projects = useProjects();
  const now = useNow();
  const [renaming, setRenaming] = useState<Doc<"projects"> | null>(null);
  const [deleting, setDeleting] = useState<Doc<"projects"> | null>(null);

  if (projects?.length === 0) return null;
  const showBranch = projects?.some((project) => project.git) ?? false;
  const grid = showBranch ? ROW_GRID_BRANCH : ROW_GRID;

  return (
    <section aria-labelledby="projects-heading" className="flex flex-col gap-2">
      <div className={`h-6 ${grid}`}>
        <h2 id="projects-heading" className="label-micro">
          Recent projects
          {projects ? (
            <span className="text-faint-foreground ml-2 tabular-nums">
              {projects.length}
            </span>
          ) : null}
        </h2>
        <span className="label-micro hidden md:block">Stack</span>
        {showBranch && (
          <span className="label-micro hidden md:block">Branch</span>
        )}
        <span className="label-micro text-right">Updated</span>
        <span className="w-7" />
      </div>

      {projects === undefined ? (
        <ListSkeleton />
      ) : (
        <ul className="-mx-0 flex flex-col">
          {projects.map((project) => (
            <ProjectRow
              key={project._id}
              project={project}
              showBranch={showBranch}
              now={now}
              onRename={() => setRenaming(project)}
              onDelete={() => setDeleting(project)}
            />
          ))}
        </ul>
      )}

      <RenameProjectDialog
        project={renaming}
        onOpenChange={(open) => !open && setRenaming(null)}
      />
      <DeleteProjectDialog
        project={deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
      />
    </section>
  );
};
