"use client";

import { useQuery } from "convex/react";
import {
  BookTextIcon,
  BotIcon,
  CircleHelpIcon,
  CpuIcon,
  EraserIcon,
  FoldVerticalIcon,
  ListChecksIcon,
  MessageCircleQuestionIcon,
  MessageSquarePlusIcon,
  PlugIcon,
  SquareSlashIcon,
} from "lucide-react";
import { useMemo, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  BUILTIN_SKILLS,
  filterCommands,
  mergeCommands,
  parseCommandFile,
  SOURCE_LABELS,
  type SlashCommand,
} from "../lib/slash-commands";

const ICONS: Record<string, ReactNode> = {
  agent: <BotIcon />,
  ask: <MessageCircleQuestionIcon />,
  plan: <ListChecksIcon />,
  new: <MessageSquarePlusIcon />,
  compact: <FoldVerticalIcon />,
  model: <CpuIcon />,
  rules: <BookTextIcon />,
  mcp: <PlugIcon />,
  clear: <EraserIcon />,
  help: <CircleHelpIcon />,
};

const GROUP_LABELS: Record<SlashCommand["kind"], string> = {
  mode: "Modes",
  action: "Actions",
  skill: "Skills",
};

/**
 * Every slash command: modes, actions, built-in skills, the project's
 * command files and the user's own skills. Both lists are live queries, so
 * a typed `/name` can be expanded on send even with the menu closed.
 */
export const useSlashCommands = (projectId: Id<"projects">) => {
  const userSkills = useQuery(api.skills.list, {});
  const projectFiles = useQuery(api.skills.projectCommands, { projectId });
  return useMemo(() => {
    const project: SlashCommand[] = (projectFiles ?? []).flatMap((file) => {
      const parsed = parseCommandFile(file.fileName, file.content);
      return parsed.name && parsed.prompt
        ? [
            {
              kind: "skill" as const,
              source: "project" as const,
              origin: `${file.dir}/${file.fileName}`,
              ...parsed,
            },
          ]
        : [];
    });
    const mine: SlashCommand[] = (userSkills ?? []).map((skill) => ({
      kind: "skill",
      source: "user",
      name: skill.name,
      description: skill.description,
      prompt: skill.prompt,
    }));
    return mergeCommands([...mine, ...project, ...BUILTIN_SKILLS]);
  }, [userSkills, projectFiles]);
};

export const useFilteredCommands = (commands: SlashCommand[], query: string) =>
  useMemo(() => filterCommands(commands, query), [commands, query]);

export const slashOptionId = (listId: string, index: number) =>
  `${listId}-slash-${index}`;

interface SlashMenuProps {
  id: string;
  commands: SlashCommand[];
  highlight: number;
  onHighlight: (index: number) => void;
  onPick: (command: SlashCommand) => void;
  className?: string;
}

/**
 * The "/" command menu above the composer, in the @ picker's style. Its
 * keyboard handling lives in the composer, whose input is the combobox.
 */
export const SlashMenu = ({
  id,
  commands,
  highlight,
  onHighlight,
  onPick,
  className,
}: SlashMenuProps) => (
  <div
    className={cn(
      "bg-popover border-border shadow-overlay flex flex-col overflow-hidden rounded-lg border",
      className,
    )}
  >
    <div
      id={id}
      role="listbox"
      aria-label="Commands"
      className="max-h-72 overflow-y-auto overscroll-contain p-1"
    >
      {commands.length === 0 ? (
        <p className="text-muted-foreground px-2 py-1.5 text-xs">
          No commands match
        </p>
      ) : (
        commands.map((command, index) => {
          const first =
            index === 0 || commands[index - 1].kind !== command.kind;
          return (
            <div key={`${command.kind}:${command.name}`} role="presentation">
              {first && (
                <p
                  role="presentation"
                  className={cn(
                    "text-faint-foreground px-2 pt-1.5 pb-1 text-[10.5px] font-medium tracking-wide uppercase",
                    index > 0 && "border-border mt-1 border-t pt-2",
                  )}
                >
                  {GROUP_LABELS[command.kind]}
                </p>
              )}
              <div
                id={slashOptionId(id, index)}
                role="option"
                aria-selected={index === highlight}
                onMouseDown={(event) => {
                  event.preventDefault();
                  onPick(command);
                }}
                onMouseMove={() => {
                  if (index !== highlight) onHighlight(index);
                }}
                className={cn(
                  "flex h-7 cursor-default items-center gap-2 rounded-sm px-2 text-[12.5px] pointer-coarse:h-10",
                  index === highlight && "bg-muted",
                )}
              >
                <span
                  aria-hidden
                  className="text-muted-foreground flex size-4 shrink-0 items-center justify-center [&_svg]:size-3.5 [&_svg]:stroke-[1.5]"
                >
                  {ICONS[command.name] ?? <SquareSlashIcon />}
                </span>
                <span className="shrink-0 font-mono text-[12px]">
                  /{command.name}
                </span>
                <span className="text-muted-foreground min-w-0 flex-1 truncate text-[12px]">
                  {command.description}
                </span>
                {command.kind === "skill" && (
                  <span className="text-faint-foreground shrink-0 pl-2 text-[10.5px]">
                    {SOURCE_LABELS[command.source]}
                  </span>
                )}
              </div>
            </div>
          );
        })
      )}
    </div>
  </div>
);
