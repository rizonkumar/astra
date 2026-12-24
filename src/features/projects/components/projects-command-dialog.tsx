"use client";

import { useRouter } from "next/navigation";
import { formatDistanceToNowStrict } from "date-fns";
import {
  FilePlus2Icon,
  FolderOpenIcon,
  PaletteIcon,
  SparklesIcon,
  ToggleLeftIcon,
} from "lucide-react";
import { FaFigma, FaGithub } from "react-icons/fa";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { useProjectHref } from "@/features/agent/hooks/use-preferred-layout";
import { withoutAiWhenOff } from "@/features/editor/lib/ai-features";
import {
  setAiFeatures,
  useAiFeatures,
} from "@/features/editor/store/use-editor-preferences";
import { openThemePicker } from "@/features/settings/store/use-appearance";
import { useModifierKey } from "@/hooks/use-modifier-key";

import { useProjectPins } from "../hooks/use-project-pins";
import { useProjects } from "../hooks/use-projects";
import { pinnedFirst } from "../lib/pinned-first";
import { getProjectIcon } from "../utils/get-project-icon";
import { PinnedMark } from "./pinned-mark";

export interface DashboardActions {
  onNewProject: () => void;
  onGenerate: () => void;
  onFigma: () => void;
  onImport: () => void;
  onOpenLocal: () => void;
}

interface ProjectsCommandDialogProps extends DashboardActions {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const ProjectsCommandDialog = ({
  open,
  onOpenChange,
  onNewProject,
  onGenerate,
  onFigma,
  onImport,
  onOpenLocal,
}: ProjectsCommandDialogProps) => {
  const router = useRouter();
  const { pins } = useProjectPins();
  const projects = pinnedFirst(
    useProjects() ?? [],
    pins,
    (a, b) => b.updatedAt - a.updatedAt,
  );
  const modifier = useModifierKey();
  const projectHref = useProjectHref();
  const aiFeatures = useAiFeatures();

  const run = (action: () => void) => {
    onOpenChange(false);
    action();
  };

  const actions = withoutAiWhenOff(
    [
      {
        label: "New project…",
        icon: FilePlus2Icon,
        keys: `${modifier} J`,
        action: onNewProject,
      },
      {
        label: "Generate from prompt",
        icon: SparklesIcon,
        keys: `${modifier} ⇧ J`,
        action: onGenerate,
        ai: true,
      },
      {
        label: "Start from Figma",
        icon: FaFigma,
        keys: "",
        action: onFigma,
        ai: true,
        keywords: ["design", "frame", "link"],
      },
      {
        label: "Import from GitHub",
        icon: FaGithub,
        keys: `${modifier} I`,
        action: onImport,
      },
      {
        label: "Open local folder",
        icon: FolderOpenIcon,
        keys: `${modifier} ⇧ I`,
        action: onOpenLocal,
      },
      {
        label: "Preferences: Color Theme",
        icon: PaletteIcon,
        keys: "",
        action: openThemePicker,
      },
      {
        label: aiFeatures ? "Turn off AI features" : "Turn on AI features",
        icon: ToggleLeftIcon,
        keys: "",
        action: () => setAiFeatures(!aiFeatures),
        keywords: ["ai", "disable", "copilot", "agent", "autocomplete"],
      },
    ],
    aiFeatures,
  );

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Command palette"
      description="Jump to a project or run an action"
    >
      <CommandInput placeholder="Search projects and actions…" />
      <CommandList>
        <CommandEmpty>No projects or actions match.</CommandEmpty>
        {projects.length > 0 ? (
          <CommandGroup heading="Projects">
            {projects.map((project) => (
              <CommandItem
                key={project._id}
                value={`${project.name} ${project._id}`}
                onSelect={() =>
                  run(() => router.push(projectHref(project._id)))
                }
              >
                {getProjectIcon(project)}
                <span className="truncate">{project.name}</span>
                {pins.has(project._id) && <PinnedMark />}
                <CommandShortcut className="tabular-nums">
                  {formatDistanceToNowStrict(project.updatedAt, {
                    addSuffix: true,
                  })}
                </CommandShortcut>
              </CommandItem>
            ))}
          </CommandGroup>
        ) : null}
        <CommandSeparator />
        <CommandGroup heading="Actions">
          {actions.map(({ label, icon: Icon, keys, action, keywords }) => (
            <CommandItem
              key={label}
              value={label}
              keywords={keywords}
              onSelect={() => run(action)}
            >
              <Icon className="text-muted-foreground size-4" />
              {label}
              {keys && (
                <CommandShortcut className="hidden pointer-fine:inline">
                  {keys}
                </CommandShortcut>
              )}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
};
