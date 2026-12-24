"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertCircleIcon,
  CloudCheckIcon,
  InfoIcon,
  Loader2Icon,
} from "lucide-react";
import { useMutation } from "convex/react";
import { toast } from "sonner";

import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ThemeToggle } from "@/components/theme-toggle";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { UserMenu } from "@/features/auth/components/user-menu";
import { ActivityButton } from "@/features/activity/components/activity-button";
import { LayoutSwitch } from "@/features/agent/components/layout-switch";
import { DeployButton } from "@/features/deploy/components/deploy-button";
import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import { DeployDialog } from "@/features/deploy/components/deploy-dialog";
import { DatabaseDialog } from "@/features/database/components/database-dialog";
import { EnvDialog } from "@/features/env/components/env-dialog";
import { SchedulesDialog } from "@/features/schedules/components/schedules-dialog";
import { PresentPeople } from "@/features/members/components/present-people";
import { SettingsButton } from "@/features/settings/components/settings-button";
import { SharePopover } from "@/features/sharing/components/share-popover";
import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { errorText } from "@/lib/error-text";
import { formatAgo } from "@/lib/format";
import { DASHBOARD_HREF } from "@/lib/routes";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { useProject, useRenameProject } from "../hooks/use-projects";
import { getProjectActivity } from "../lib/project-status";
import { ProjectMenu } from "./project-menu";
import type { ProjectView } from "../../../../convex/projects";

const ProjectName = ({ project }: { project: ProjectView }) => {
  const renameProject = useRenameProject();
  const [draft, setDraft] = useState<string | null>(null);

  const commit = () => {
    if (draft === null) return;
    const name = draft.trim();
    setDraft(null);
    if (!name || name === project.name) return;
    renameProject({ id: project._id, name }).catch((error: unknown) => {
      toast.error(errorText(error, "Couldn't rename the project. Try again."));
      // Back in the field with what was typed.
      setDraft(name);
    });
  };

  if (project.role !== "owner") {
    return (
      <h1
        title={project.name}
        className="flex h-7 max-w-[min(16rem,45vw)] items-center px-1.5 text-[13px] font-medium"
      >
        <span className="truncate">{project.name}</span>
      </h1>
    );
  }
  if (draft !== null) {
    return (
      <input
        autoFocus
        aria-label="Project name"
        value={draft}
        maxLength={100}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={commit}
        onKeyDown={(event) => {
          if (isComposingKey(event.nativeEvent)) return;
          if (event.key === "Enter") commit();
          if (event.key === "Escape") setDraft(null);
        }}
        className="border-ring bg-background h-7 w-[min(16rem,45vw)] rounded-sm border px-1.5 text-[13px] font-medium focus-visible:outline-none"
      />
    );
  }

  return (
    <h1 className="flex min-w-0">
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => setDraft(project.name)}
            className="hover:bg-muted h-7 max-w-[min(16rem,45vw)] truncate rounded-sm px-1.5 text-[13px] font-medium transition-colors duration-(--duration-fast) pointer-coarse:h-10"
          >
            {project.name}
          </button>
        </TooltipTrigger>
        <TooltipContent>Rename</TooltipContent>
      </Tooltip>
    </h1>
  );
};

const getSaveStatus = (project: Doc<"projects">) => {
  switch (getProjectActivity(project)) {
    case "importing":
      return {
        icon: <Loader2Icon className="animate-spin" />,
        label: "Importing from GitHub…",
      };
    case "import-failed":
      return {
        icon: <AlertCircleIcon className="text-destructive" />,
        label: project.importError ?? "Import failed",
      };
    case "exporting":
      return {
        icon: <Loader2Icon className="animate-spin" />,
        label: "Exporting to GitHub…",
      };
    default:
      return {
        icon: <CloudCheckIcon />,
        label: `Saved ${formatAgo(project.updatedAt)}`,
      };
  }
};

/**
 * A finished import that left files out (too large, past the limit). Not an
 * error: a neutral note whose popover explains it and lets the user dismiss it.
 */
const PartialImportNote = ({
  project,
  note,
}: {
  project: Doc<"projects">;
  note: string;
}) => {
  const dismissNote = useMutation(api.localImport.dismissNote);
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`Partial import: ${note}`}
              className="text-muted-foreground hover:text-foreground hover:bg-muted data-[state=open]:bg-muted flex size-7 items-center justify-center rounded-sm transition-colors duration-(--duration-fast) [&_svg]:size-4 [&_svg]:stroke-[1.5]"
            >
              <InfoIcon />
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Partial import · details</TooltipContent>
      </Tooltip>
      <PopoverContent align="start" className="w-72 text-[13px]">
        <p className="font-medium">Partial import</p>
        <p className="text-muted-foreground mt-1">{note}</p>
        <p className="text-muted-foreground mt-2">
          Everything else was imported. Skipped files stay in the source; add
          them yourself if you need them.
        </p>
        <div className="mt-3 flex justify-end">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setOpen(false);
              dismissNote({ projectId: project._id }).catch(() =>
                toast.error("Couldn't dismiss the note. Try again."),
              );
            }}
          >
            Dismiss
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
};

const SaveStatus = ({ project }: { project: Doc<"projects"> }) => {
  if (getProjectActivity(project) === "partial-import" && project.importError) {
    return <PartialImportNote project={project} note={project.importError} />;
  }
  const status = getSaveStatus(project);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          role="status"
          className="text-muted-foreground flex size-7 items-center justify-center rounded-sm [&_svg]:size-4 [&_svg]:stroke-[1.5]"
        >
          {status.icon}
          <span className="sr-only">{status.label}</span>
        </span>
      </TooltipTrigger>
      <TooltipContent>{status.label}</TooltipContent>
    </Tooltip>
  );
};

/** Theme, settings and account share one size, colour and hover surface. */
const NAV_ICON =
  "text-muted-foreground hover:text-foreground size-7 rounded-sm [&_svg]:size-4 [&_svg]:stroke-[1.5]";

interface NavbarProps {
  projectId: Id<"projects">;
}

/**
 * IDE top bar: home, editable project name, save state, share link, the
 * Editor | Agent layout switch, theme, settings, account.
 */
export const Navbar = ({ projectId }: NavbarProps) => {
  const project = useProject(projectId);
  const aiFeatures = useAiFeatures();

  return (
    <nav
      aria-label="Project"
      className="bg-sidebar flex h-10 shrink-0 items-center gap-1 border-b px-2"
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <Link
            href={DASHBOARD_HREF}
            aria-label="All projects"
            className="hover:bg-muted flex size-7 items-center justify-center rounded-sm transition-colors duration-(--duration-fast) pointer-coarse:h-10"
          >
            <LogoMark className="size-4.5" />
          </Link>
        </TooltipTrigger>
        <TooltipContent>All projects</TooltipContent>
      </Tooltip>
      <span
        aria-hidden
        className="text-muted-foreground/60 select-none max-sm:hidden"
      >
        /
      </span>

      {project ? (
        <>
          <ProjectName project={project} />
          <ProjectMenu projectId={projectId} />
          {project.role === "viewer" ? (
            <span className="text-muted-foreground bg-muted shrink-0 rounded-sm px-1.5 py-0.5 text-[11px]">
              View only
            </span>
          ) : (
            <span className="max-sm:hidden">
              <SaveStatus project={project} />
            </span>
          )}
        </>
      ) : (
        <Skeleton className="ml-1.5 h-3.5 w-32" />
      )}

      <div className="ml-auto flex items-center gap-0.5">
        <PresentPeople projectId={projectId} className="mr-1" />
        {project?.role === "owner" && (
          <>
            {/* On a phone it is in the project menu, so the name has room. */}
            <span className="max-sm:hidden">
              <DeployButton projectId={projectId} />
            </span>
            <SharePopover projectId={projectId} />
          </>
        )}
        {aiFeatures && (
          <span className="mr-1">
            <LayoutSwitch projectId={projectId} current="editor" />
          </span>
        )}
        {aiFeatures && (
          <ActivityButton className={cn(NAV_ICON, "max-sm:hidden")} />
        )}
        <ThemeToggle className={cn(NAV_ICON, "max-sm:hidden")} />
        <SettingsButton className={NAV_ICON} />
        <Tooltip>
          <TooltipTrigger asChild>
            <div className="hover:bg-muted flex size-7 items-center justify-center rounded-sm transition-colors duration-(--duration-fast) pointer-coarse:size-10 [&_[data-slot=avatar-fallback]]:text-[9px] [&_[data-slot=avatar]]:size-5.5">
              <UserMenu />
            </div>
          </TooltipTrigger>
          <TooltipContent>Account</TooltipContent>
        </Tooltip>
      </div>
      <DeployDialog />
      <EnvDialog />
      <DatabaseDialog />
      <SchedulesDialog />
    </nav>
  );
};
