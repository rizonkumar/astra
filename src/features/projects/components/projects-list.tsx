"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useConvex, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { formatDistanceStrict } from "date-fns";
import {
  BotIcon,
  CodeXmlIcon,
  FolderOpenIcon,
  GitBranchIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useProjectHref } from "@/features/agent/hooks/use-preferred-layout";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import { agentHref, editorHref } from "@/features/agent/lib/routes";
import { downloadZipWithToast } from "@/features/folder-sync/lib/download-zip";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { toastError } from "@/features/settings/lib/toast-error";
import { stackLabel } from "@/features/templates/components/stack-mark";
import { formatDateTime, plural } from "@/lib/format";
import { handleRadiogroupKeyDown } from "@/lib/tablist";
import { cn } from "@/lib/utils";
import { openPeopleDialog } from "@/features/members/store/use-people-dialog";
import { PeopleDialog } from "@/features/members/components/lazy-people-dialog";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import type { ProjectView } from "../../../../convex/projects";
import { useProjectPins, useSetProjectPinned } from "../hooks/use-project-pins";
import { useProjects } from "../hooks/use-projects";
import { pinnedFirst } from "../lib/pinned-first";
import { getProjectIcon } from "../utils/get-project-icon";
import { DeleteProjectDialog } from "./delete-project-dialog";
import { PinnedMark } from "./pinned-mark";
import { PICTURE_BOX, ProjectPicture } from "./project-picture";
import { usePictureActions } from "../hooks/use-picture-actions";
import { ProjectRowActions } from "./project-row-actions";
import { ProjectStatusChip } from "./project-status-chip";
import { RenameProjectDialog } from "./rename-project-dialog";

type Sort = "recent" | "name";
type Activity = FunctionReturnType<
  typeof api.dashboard.activity
>[Id<"projects">];

/** Cards shown first, then each "Show more" adds a page (3 columns × 6). */
const FIRST_PAGE = 9;
const PAGE = 18;

/** How often the clock ticks, so relative times stay honest. */
const CLOCK_TICK_MS = 60_000;
/** An edit newer than this reads as "just now". */
const ACTIVE_WINDOW_MS = 60_000;

/** Re-renders every minute so relative times stay honest. */
const useNow = () => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), CLOCK_TICK_MS);
    return () => window.clearInterval(id);
  }, []);
  return now;
};

const formatUpdated = (updatedAt: number, now: number) =>
  now - updatedAt < ACTIVE_WINDOW_MS
    ? "just now"
    : formatDistanceStrict(updatedAt, now, { addSuffix: true });

const basename = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** "Agent edited App.tsx", the latest thread, or nothing yet. */
const activityLine = (activity: Activity | undefined) => {
  if (!activity) return null;
  if (activity.threadStatus === "processing") {
    return `Agent working · ${activity.threadTitle}`;
  }
  if (activity.editedPath) {
    return `Agent edited ${basename(activity.editedPath)}`;
  }
  return activity.threadTitle;
};

const stackLine = (project: Doc<"projects">) => {
  const stack =
    stackLabel(project.template) ?? (project.git ? "GitHub" : "Blank");
  return stack;
};

interface ProjectCardProps {
  project: ProjectView;
  activity: Activity | undefined;
  now: number;
  pinned: boolean;
  onTogglePin: () => void;
  onRename: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

const ProjectCard = ({
  project,
  activity,
  now,
  pinned,
  onTogglePin,
  onRename,
  onDuplicate,
  onDelete,
}: ProjectCardProps) => {
  const convex = useConvex();
  const router = useRouter();
  const projectHref = useProjectHref();
  const aiFeatures = useAiFeatures();
  const line = activityLine(activity);
  const updatedAt = Math.max(project.updatedAt, activity?.threadUpdatedAt ?? 0);
  const picture = useQuery(api.projectPictures.get, { id: project._id });
  const pictures = usePictureActions(project);

  return (
    <li className="group/card bg-card edge-paper hover:bg-muted/40 focus-within:bg-muted/40 active:bg-muted/60 relative flex min-w-0 overflow-hidden rounded-lg transition-colors duration-(--duration-fast) sm:flex-col">
      <ProjectPicture
        url={picture?.url}
        loading={picture === undefined}
        icon={getProjectIcon(project, "text-faint-foreground size-6")}
      />
      <div className="flex min-h-24 min-w-0 flex-1 flex-col gap-4 p-3.5">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-px">
            <Link
              href={projectHref(project._id)}
              title={project.name}
              className="focus-visible:after:outline-ring/70 truncate text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:-outline-offset-2"
            >
              {project.name}
            </Link>
            <span className="text-faint-foreground flex min-w-0 items-center gap-1.5 font-mono text-[11px]">
              {pinned && <PinnedMark />}
              <span className="shrink-0">{stackLine(project)}</span>
              {project.role !== "owner" && (
                <span className="truncate" title="Shared with you">
                  · Shared by {project.ownerName ?? "someone"}
                </span>
              )}
              {project.git ? (
                <>
                  <span aria-hidden>·</span>
                  <GitBranchIcon
                    aria-hidden
                    className="size-3 shrink-0 stroke-[1.5]"
                  />
                  <span
                    className="truncate"
                    title={`${project.git.owner}/${project.git.repo}`}
                  >
                    {project.git.branch}
                  </span>
                </>
              ) : null}
            </span>
          </div>
          {/* With a mouse the actions float over the name's end on hover, so the
            name gets the card's full width at rest. Their patch has the hovered
            card's colour. */}
          <div className="relative z-10 shrink-0 pointer-fine:-ml-3 pointer-fine:w-0">
            <div className="-mt-1 -mr-1 flex items-center rounded-md opacity-100 transition-opacity duration-(--duration-fast) pointer-fine:absolute pointer-fine:top-0 pointer-fine:right-0 pointer-fine:m-0 pointer-fine:bg-[color-mix(in_oklab,var(--background)_60%,var(--muted))] pointer-fine:opacity-0 pointer-fine:group-focus-within/card:opacity-100 pointer-fine:group-hover/card:opacity-100 pointer-fine:before:pointer-events-none pointer-fine:before:absolute pointer-fine:before:inset-y-0 pointer-fine:before:-left-6 pointer-fine:before:w-6 pointer-fine:before:bg-linear-to-r pointer-fine:before:from-transparent pointer-fine:before:to-[color-mix(in_oklab,var(--background)_60%,var(--muted))] pointer-fine:has-[[data-state=open]]:opacity-100">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    asChild
                    variant="ghost"
                    size="icon-sm"
                    className="text-muted-foreground hover:text-foreground max-sm:hidden"
                  >
                    <Link
                      href={editorHref(project._id)}
                      aria-label={`Open ${project.name} in Editor`}
                    >
                      <CodeXmlIcon />
                    </Link>
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Open in Editor</TooltipContent>
              </Tooltip>
              {aiFeatures && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      asChild
                      variant="ghost"
                      size="icon-sm"
                      className="text-muted-foreground hover:text-foreground max-sm:hidden"
                    >
                      <Link
                        href={agentHref(project._id)}
                        aria-label={`Open ${project.name} in Agent`}
                      >
                        <BotIcon />
                      </Link>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Open in Agent</TooltipContent>
                </Tooltip>
              )}
              <ProjectRowActions
                projectName={project.name}
                onOpenEditor={() => router.push(editorHref(project._id))}
                onOpenAgent={
                  aiFeatures
                    ? () => router.push(agentHref(project._id))
                    : undefined
                }
                pinned={pinned}
                onTogglePin={onTogglePin}
                isOwner={project.role === "owner"}
                onRename={onRename}
                onDuplicate={onDuplicate}
                onPeople={() => openPeopleDialog(project._id)}
                onDownload={() =>
                  void downloadZipWithToast(convex, project._id, project.name)
                }
                onDelete={onDelete}
                onRemovePicture={
                  picture?.url && project.role !== "viewer"
                    ? pictures.remove
                    : undefined
                }
                picturesOff={picture?.off}
                onPicturesOff={pictures.setOff}
              />
            </div>
          </div>
        </div>

        <div className="mt-auto flex h-5 min-w-0 items-center gap-3 text-xs">
          {project.importStatus === "importing" ||
          project.importStatus === "failed" ||
          (project.importStatus === "completed" && project.importError) ||
          project.exportStatus ? (
            <ProjectStatusChip project={project} />
          ) : (
            <span
              className={cn(
                "min-w-0 flex-1 truncate",
                line ? "text-muted-foreground" : "text-faint-foreground",
              )}
              title={line ?? undefined}
            >
              {line ?? "No threads yet"}
            </span>
          )}
          <time
            dateTime={new Date(updatedAt).toISOString()}
            title={formatDateTime(updatedAt)}
            className="text-faint-foreground ml-auto shrink-0 tabular-nums"
          >
            {formatUpdated(updatedAt, now)}
          </time>
        </div>
      </div>
    </li>
  );
};

const GRID = "grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3";

const GridSkeleton = () => (
  <ul aria-label="Loading projects" className={GRID}>
    {[0, 1, 2].map((key) => (
      <li
        key={key}
        className="bg-card edge-paper flex min-w-0 overflow-hidden rounded-lg sm:flex-col"
      >
        <div className={PICTURE_BOX} />
        <div className="flex min-h-24 min-w-0 flex-1 flex-col gap-4 p-3.5">
          {/* The heights of a card's lines, so nothing moves once it loads. */}
          <div className="flex flex-col gap-0.5 pt-px">
            <div className="flex h-5 items-center">
              <Skeleton className="h-3.5 w-1/2" />
            </div>
            <div className="flex h-[16.5px] items-center">
              <Skeleton className="h-2.5 w-1/4" />
            </div>
          </div>
          <div className="mt-auto flex h-5 items-center">
            <Skeleton className="h-3 w-2/3" />
          </div>
        </div>
      </li>
    ))}
  </ul>
);

interface ProjectsListProps {
  onOpenLocal: () => void;
  /** Getting started is on screen (or loading): the zero state stays out of its way. */
  onboarding: boolean;
}

/** Recent projects as cards, with search, sort and per-card actions. */
export const ProjectsList = ({
  onOpenLocal,
  onboarding,
}: ProjectsListProps) => {
  const loaded = useProjects();
  const { pins, isLoading: pinsLoading } = useProjectPins();
  const setPinned = useSetProjectPinned();
  // Together, so that cards don't change places once the pins are there.
  const projects = pinsLoading ? undefined : loaded;
  const activity = useQuery(api.dashboard.activity);
  const duplicate = useMutation(api.dashboard.duplicate);
  const now = useNow();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const [limit, setLimit] = useState(FIRST_PAGE);
  const filterRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [renaming, setRenaming] = useState<Doc<"projects"> | null>(null);
  const [deleting, setDeleting] = useState<Doc<"projects"> | null>(null);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const matched = (projects ?? []).filter(
      (project) =>
        !needle ||
        project.name.toLowerCase().includes(needle) ||
        (stackLabel(project.template) ?? "").toLowerCase().includes(needle),
    );
    return pinnedFirst(matched, pins, (a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : b.updatedAt - a.updatedAt,
    );
  }, [projects, pins, query, sort]);

  // Every pinned project shows, however many there are.
  const pinnedCount = visible.filter(({ _id }) => pins.has(_id)).length;
  const shown = query
    ? visible
    : visible.slice(0, Math.max(limit, pinnedCount));
  const remaining = visible.length - shown.length;

  const clearFilter = () => {
    setQuery("");
    filterRef.current?.focus();
  };

  /** Shows more cards, with focus on the first new one. */
  const showUpTo = (count: number) => {
    const first = shown.length;
    setLimit(count);
    requestAnimationFrame(() =>
      listRef.current?.children[first]?.querySelector("a")?.focus(),
    );
  };

  const handleDuplicate = (project: Doc<"projects">) => {
    duplicate({ id: project._id })
      .then(() => toast.success(`Duplicating ${project.name}`))
      .catch((error: unknown) =>
        toastError(
          getMutationErrorMessage(error, "Couldn't duplicate the project"),
        ),
      );
  };

  if (projects?.length === 0) {
    // Getting started already offers every way in; say nothing more.
    if (onboarding) return null;
    return (
      <section aria-label="Projects" className="border-t pt-2">
        <EmptyState
          icon={FolderOpenIcon}
          title="No projects yet"
          action={
            <Button variant="outline" size="sm" onClick={onOpenLocal}>
              <FolderOpenIcon />
              Open a folder
            </Button>
          }
        >
          Describe an app above, pick a starter, or open code you already have.
        </EmptyState>
      </section>
    );
  }

  return (
    <section aria-labelledby="projects-heading" className="flex flex-col gap-3">
      <PeopleDialog />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 id="projects-heading" className="label-micro">
          Projects
          {projects ? (
            <span className="text-faint-foreground ml-2 tabular-nums">
              {projects.length}
            </span>
          ) : null}
        </h2>
        <div className="flex items-center gap-2 max-sm:w-full sm:ml-auto">
          <div className="relative min-w-0 flex-1">
            <SearchIcon
              aria-hidden
              className="text-faint-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 stroke-[1.5]"
            />
            <input
              ref={filterRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter projects"
              aria-label="Filter projects"
              className="bg-card edge-paper placeholder:text-faint-foreground focus-visible:outline-ring h-8 w-full rounded-sm pr-7 pl-8 text-[13px] outline-none focus-visible:outline-2 focus-visible:outline-offset-1 sm:w-52 pointer-coarse:h-10 pointer-coarse:text-base [&::-webkit-search-cancel-button]:hidden"
            />
            {query ? (
              <button
                type="button"
                title="Clear filter"
                aria-label="Clear filter"
                onClick={clearFilter}
                className="text-faint-foreground hover:text-foreground absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded-xs pointer-coarse:right-0 pointer-coarse:size-10"
              >
                <XIcon className="size-3.5" />
              </button>
            ) : null}
          </div>
          <div
            role="radiogroup"
            aria-label="Sort projects"
            onKeyDown={handleRadiogroupKeyDown}
            className="bg-sidebar flex h-8 shrink-0 items-center rounded-sm p-0.5 pointer-coarse:h-11"
          >
            {(["recent", "name"] as const).map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={sort === option}
                tabIndex={sort === option ? 0 : -1}
                onClick={() => setSort(option)}
                className={cn(
                  "h-7 rounded-xs px-2.5 text-xs transition-colors duration-(--duration-fast) pointer-coarse:h-10 pointer-coarse:px-3",
                  sort === option
                    ? "bg-card text-foreground shadow-[0_1px_2px_oklch(0_0_0/0.12)]"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option === "recent" ? "Recent" : "Name"}
              </button>
            ))}
          </div>
        </div>
      </div>

      <p role="status" className="sr-only">
        {query.trim() && visible.length > 0
          ? plural(visible.length, "project matches", "projects match")
          : ""}
        {query.trim() && projects && visible.length === 0
          ? "No projects match"
          : ""}
      </p>

      {projects === undefined && <GridSkeleton />}
      {projects !== undefined && shown.length === 0 && (
        <EmptyState
          icon={SearchIcon}
          className="py-8"
          action={
            <Button variant="ghost" size="sm" onClick={clearFilter}>
              Clear filter
            </Button>
          }
        >
          No projects match “{query.trim()}”.
        </EmptyState>
      )}
      {projects !== undefined && shown.length > 0 && (
        <ul ref={listRef} className={GRID}>
          {shown.map((project) => (
            <ProjectCard
              key={project._id}
              project={project}
              activity={activity?.[project._id]}
              now={now}
              pinned={pins.has(project._id)}
              onTogglePin={() => setPinned(project._id, !pins.has(project._id))}
              onRename={() => setRenaming(project)}
              onDuplicate={() => handleDuplicate(project)}
              onDelete={() => setDeleting(project)}
            />
          ))}
        </ul>
      )}
      {!query && remaining > 0 ? (
        <div className="-ml-2.5 flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground hover:text-foreground"
            onClick={() => showUpTo(shown.length + PAGE)}
          >
            Show {Math.min(PAGE, remaining)} more
          </Button>
          {remaining > PAGE ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-faint-foreground hover:text-foreground"
              onClick={() => showUpTo(visible.length)}
            >
              Show all {visible.length}
            </Button>
          ) : null}
        </div>
      ) : null}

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
