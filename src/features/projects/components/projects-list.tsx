"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { formatDistanceStrict } from "date-fns";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useProjectHref } from "@/features/agent/hooks/use-preferred-layout";

import type { Doc } from "../../../../convex/_generated/dataModel";
import { useProjects } from "../hooks/use-projects";
import { getProjectIcon } from "../utils/get-project-icon";
import { DeleteProjectDialog } from "./delete-project-dialog";
import { ProjectRowActions } from "./project-row-actions";
import { ProjectStatusChip } from "./project-status-chip";
import { RenameProjectDialog } from "./rename-project-dialog";

const ROW_GRID =
  "grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 px-3 sm:grid-cols-[minmax(0,1fr)_8rem_auto]";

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
  now: number;
  onRename: () => void;
  onDelete: () => void;
}

const ProjectRow = ({ project, now, onRename, onDelete }: ProjectRowProps) => {
  const projectHref = useProjectHref();
  return (
    <li
      className={`group/row hover:bg-muted/60 focus-within:bg-muted/60 relative h-11 transition-colors duration-(--duration-fast) pointer-coarse:h-14 ${ROW_GRID}`}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        {getProjectIcon(project)}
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
      <time
        dateTime={new Date(project.updatedAt).toISOString()}
        title={new Date(project.updatedAt).toLocaleString()}
        className="text-muted-foreground text-right text-xs tabular-nums sm:text-[13px]"
      >
        {formatUpdated(project.updatedAt, now)}
      </time>
      <div className="relative z-10 flex justify-end">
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
  <ul aria-label="Loading projects" className="divide-y">
    {[64, 48, 72, 40, 56].map((width) => (
      <li key={width} className={`h-11 ${ROW_GRID}`}>
        <div className="flex items-center gap-2.5">
          <Skeleton className="size-4" />
          <Skeleton className="h-3.5" style={{ width: `${width}%` }} />
        </div>
        <Skeleton className="ml-auto h-3 w-16" />
        <span className="size-7" />
      </li>
    ))}
  </ul>
);

const EmptyState = ({ onNewProject }: { onNewProject: () => void }) => (
  <div className="flex flex-col items-start gap-3 px-3 py-14">
    <h2 className="font-display text-xl font-semibold tracking-[-0.02em]">
      No projects yet
    </h2>
    <p className="text-muted-foreground max-w-sm text-sm leading-relaxed">
      Start blank, describe an app for the agent to build, or bring in a GitHub
      repository.
    </p>
    <Button className="mt-2" onClick={onNewProject}>
      New project
    </Button>
  </div>
);

interface ProjectsListProps {
  onNewProject: () => void;
}

export const ProjectsList = ({ onNewProject }: ProjectsListProps) => {
  const projects = useProjects();
  const now = useNow();
  const [renaming, setRenaming] = useState<Doc<"projects"> | null>(null);
  const [deleting, setDeleting] = useState<Doc<"projects"> | null>(null);

  return (
    <section aria-labelledby="projects-heading" className="flex flex-col">
      <div className={`h-8 border-b ${ROW_GRID}`}>
        <h2 id="projects-heading" className="label-micro">
          Projects
          {projects ? (
            <span className="text-muted-foreground/70 ml-2 tabular-nums">
              {projects.length}
            </span>
          ) : null}
        </h2>
        <span className="label-micro text-right">Updated</span>
        <span className="w-7" />
      </div>

      {projects === undefined ? (
        <ListSkeleton />
      ) : projects.length === 0 ? (
        <EmptyState onNewProject={onNewProject} />
      ) : (
        <ul className="divide-y">
          {projects.map((project) => (
            <ProjectRow
              key={project._id}
              project={project}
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
