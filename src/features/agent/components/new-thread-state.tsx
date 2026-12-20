"use client";

import { useQuery } from "convex/react";
import {
  CheckIcon,
  ChevronDownIcon,
  FolderIcon,
  GitBranchIcon,
  GlobeIcon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { KeyboardEvent, ReactNode } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { prefillAgent } from "@/features/editor/lib/agent-bridge";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Doc } from "../../../../convex/_generated/dataModel";
import { agentHref, editorHref } from "../lib/routes";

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

const Chip = ({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) => (
  <button
    type="button"
    onClick={onClick}
    className="text-muted-foreground hover:text-foreground hover:bg-muted/60 focus-visible:outline-ring flex h-8 items-center gap-2 rounded-full border px-3.5 text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10"
  >
    {children}
  </button>
);

/**
 * A new thread (Grok Build style): project / branch / environment pickers
 * above the composer, quick starts below, all centred in the page.
 */
export const NewThreadState = ({
  project,
  composer,
  onSend,
}: {
  project: Doc<"projects"> | null | undefined;
  /** The composer, placed by the workspace. */
  composer: ReactNode;
  /** Sends a prompt right away (read-only "Ask" mode). */
  onSend: (prompt: string) => void;
}) => {
  const router = useRouter();
  const projects = useQuery(api.projects.get);
  const plan = () => prefillAgent(PLAN_PROMPT);

  // ⇧Tab in an empty composer starts a plan instead of moving focus back.
  const onKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target;
    if (
      event.key === "Tab" &&
      event.shiftKey &&
      target instanceof HTMLTextAreaElement &&
      !target.value
    ) {
      event.preventDefault();
      plan();
    }
  };

  return (
    <div className="flex min-h-full w-full flex-col items-center justify-center px-3 py-10 sm:px-6">
      <div
        className="flex w-full max-w-3xl flex-col gap-2"
        onKeyDownCapture={onKeyDownCapture}
      >
        <h1 className="sr-only">
          New thread{project ? ` in ${project.name}` : ""}
        </h1>
        <div className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 px-1">
          <Picker
            label="Project"
            icon={<FolderIcon />}
            value={project?.name ?? "Project"}
          >
            {(projects ?? []).map((item) => (
              <DropdownMenuItem
                key={item._id}
                onSelect={() => router.push(agentHref(item._id))}
              >
                <span className="min-w-0 flex-1 truncate">{item.name}</span>
                {item._id === project?._id && <CheckIcon />}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/">New project…</Link>
            </DropdownMenuItem>
          </Picker>
          <Picker
            label="Branch"
            icon={<GitBranchIcon />}
            value={project?.git?.branch ?? "No repo"}
          >
            {project?.git ? (
              <DropdownMenuItem disabled>
                <span className="min-w-0 flex-1 truncate font-mono text-xs">
                  {project.git.owner}/{project.git.repo} · {project.git.branch}
                </span>
                <CheckIcon />
              </DropdownMenuItem>
            ) : (
              <p className="text-muted-foreground px-2 pb-1.5 text-xs">
                This project isn&apos;t linked to a GitHub repo.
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
          <Picker label="Environment" icon={<GlobeIcon />} value="Browser">
            <DropdownMenuItem disabled className="flex-col items-start gap-0.5">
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

        {composer}

        <div
          className={cn(
            "flex flex-wrap items-center gap-2 px-1 pt-1",
            !project && "pointer-events-none opacity-50",
          )}
        >
          <Chip onClick={plan}>
            Plan new idea
            <Kbd className="max-sm:hidden">⇧Tab</Kbd>
          </Chip>
          <Chip onClick={() => prefillAgent(REVIEW_PROMPT)}>
            Review changes
          </Chip>
          <Chip onClick={() => onSend(EXPLAIN_PROMPT)}>
            Explain this project
          </Chip>
        </div>
      </div>
    </div>
  );
};
