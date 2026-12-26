"use client";

import {
  CheckIcon,
  CircleAlertIcon,
  CircleXIcon,
  CoinsIcon,
  GitBranchIcon,
  RefreshCwIcon,
  SparklesIcon,
  TriangleAlertIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import type { ComponentProps, ReactNode } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { EditorBranchItem } from "@/features/branches/components/editor-branch-item";
import {
  branchFileKey,
  useEditorBranch,
  useEditorBranchPath,
} from "@/features/branches/store/use-editor-branch";
import {
  useAiFeatures,
  useEditorPreferences,
} from "@/features/editor/store/use-editor-preferences";
import { indentOf, useFileStyle } from "@/features/editor/store/use-file-style";
import { FolderSyncStatusItem } from "@/features/folder-sync/components/folder-sync-status";

import { getLanguage } from "@/features/editor/extensions/languages";
import { useEditor, useSaveState } from "@/features/editor/hooks/use-editor";
import {
  useEditorStore,
  type SaveState,
} from "@/features/editor/store/use-editor-store";
import {
  convertLineEndingsOf,
  useLineEndings,
} from "@/features/editor/store/use-line-endings";
import { useFile } from "@/features/projects/hooks/use-files";
import { describeUsage, formatUsage } from "@/features/conversations/lib/usage";
import { useAiSettings } from "@/features/settings/hooks/use-ai-settings";
import { openSettings } from "@/features/settings/store/use-settings-dialog";
import { useSourceControlSummary } from "@/features/source-control/hooks/use-source-control-summary";
import { showSidebar } from "@/features/workbench/lib/workspace";
import { useWorkbenchStore } from "@/features/workbench/store/use-workbench-store";
import { getModelLabel } from "@/lib/ai/model-ref";
import { plural } from "@/lib/format";
import { detectLineEnding } from "@/lib/line-endings";
import { cn } from "@/lib/utils";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";

import type { Id } from "../../../../../convex/_generated/dataModel";
import { useProblemCounts } from "../panel/problems";
import { useLatestRun } from "./use-latest-run";
import { useWorkspaceStore } from "./use-workspace-store";

const SAVE_LABELS: Record<SaveState, string> = {
  saved: "Saved",
  dirty: "Unsaved changes",
  saving: "Saving…",
  error: "Save failed",
};

const StatusButton = ({ className, ...props }: ComponentProps<"button">) => (
  <button
    type="button"
    className={cn(
      "hover:bg-muted/70 hover:text-foreground flex h-full shrink-0 items-center gap-1.5 px-2 whitespace-nowrap transition-colors duration-(--duration-fast) outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 disabled:pointer-events-none",
      className,
    )}
    {...props}
  />
);

const EditorPreferencesForm = dynamic(
  () =>
    import("@/features/workbench/components/editor-preferences").then(
      (mod) => mod.EditorPreferencesForm,
    ),
  { ssr: false },
);

/**
 * "Spaces: 2" or "Tab size: 4", as the open file is indented; opens the editor
 * preferences, like VS Code's indentation item.
 */
const EditorPreferencesButton = ({
  fileId,
}: {
  fileId: Id<"files"> | null;
}) => {
  const tabSize = useEditorPreferences((store) => store.tabSize);
  const style = useFileStyle(fileId);
  const { useTabs, size, tabWidth } = indentOf(style, tabSize);
  const isSet = style.useTabs !== undefined || style.indentSize !== undefined;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <StatusButton
          title={
            isSet
              ? "Editor preferences. This file's indentation comes from .editorconfig"
              : "Editor preferences"
          }
          className="hidden tabular-nums lg:flex"
        >
          {useTabs ? `Tab size: ${tabWidth}` : `Spaces: ${size}`}
        </StatusButton>
      </PopoverTrigger>
      <PopoverContent
        aria-label="Editor preferences"
        side="top"
        align="end"
        className="w-72 font-sans"
      >
        <h2 className="label-micro mb-3">Editor</h2>
        <EditorPreferencesForm />
        {isSet && (
          <p className="text-muted-foreground mt-3 text-xs">
            This file is indented the way the project&apos;s .editorconfig says,
            whatever the tab size here.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
};

const StatusItem = ({
  children,
  className,
  title,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
}) => (
  <span
    title={title}
    className={cn(
      "flex h-full shrink-0 items-center gap-1.5 px-2 whitespace-nowrap",
      className,
    )}
  >
    {children}
  </span>
);

const SaveIndicator = ({ fileId }: { fileId: Id<"files"> }) => {
  const state = useSaveState(fileId) ?? "saved";
  let icon: ReactNode;
  if (state === "error") icon = <CircleAlertIcon className="size-3.5" />;
  else if (state === "saved") icon = <CheckIcon className="size-3.5" />;
  else {
    icon = (
      <span aria-hidden className="bg-foreground/70 size-1.5 rounded-full" />
    );
  }
  return (
    <StatusItem className={cn(state === "error" && "text-destructive")}>
      {icon}
      {SAVE_LABELS[state]}
    </StatusItem>
  );
};

/**
 * The file's end-of-line sequence (LF, CRLF or Mixed), like VS Code's; it
 * converts the whole file, saved as an ordinary edit.
 */
const LineEndingItem = ({
  fileId,
  content,
}: {
  fileId: Id<"files">;
  content: string;
}) => {
  const live = useLineEndings((store) => store.endings[fileId]);
  // The open editor's text when it has one, else the saved file's.
  const ending =
    (live === undefined ? detectLineEnding(content) : live) ?? "LF";
  const convert = (to: "LF" | "CRLF") => {
    if (!convertLineEndingsOf(fileId, to)) {
      toast.error("Open the file in the editor to change its line endings.");
    }
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <StatusButton
          title={
            ending === "Mixed"
              ? "End of line sequence: this file mixes LF and CRLF"
              : "End of line sequence"
          }
          className="hidden lg:flex"
        >
          {ending}
        </StatusButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="end" className="font-sans">
        <DropdownMenuLabel>End of line sequence</DropdownMenuLabel>
        {(["LF", "CRLF"] as const).map((to) => (
          <DropdownMenuItem
            key={to}
            disabled={ending === to}
            onSelect={() => convert(to)}
          >
            Convert to {to}
            {ending === to && (
              <CheckIcon className="ml-auto size-3.5" aria-label="Current" />
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const FileStatus = ({
  fileId,
  canEdit,
}: {
  fileId: Id<"files">;
  canEdit: boolean;
}) => {
  const file = useFile(fileId);
  const cursor = useEditorStore((store) => store.cursor);
  if (!file || file.storageId) return null;

  return (
    <>
      {cursor && (
        <StatusButton
          title="Go to line (⌃G)"
          className="hidden tabular-nums sm:flex"
          onClick={() => useWorkbenchStore.getState().openOverlay("goToLine")}
        >
          Ln {cursor.line}, Col {cursor.column}
          {cursor.selected > 0 && ` (${cursor.selected} selected)`}
        </StatusButton>
      )}
      <StatusItem className="hidden lg:flex" title="File encoding">
        UTF-8
      </StatusItem>
      {canEdit && (
        <LineEndingItem fileId={fileId} content={file.content ?? ""} />
      )}
      <StatusButton
        title="Language mode: search all commands"
        className="hidden lg:flex"
        onClick={() =>
          useWorkbenchStore.getState().openOverlay("commandPalette")
        }
      >
        {getLanguage(file.name).label}
      </StatusButton>
    </>
  );
};

/** The project's branch, like VS Code's; opens Source Control. */
const BranchItem = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { branch, connected, unknown, syncing, changedCount } =
    useSourceControlSummary(projectId);
  let title = "Source control: connect GitHub";
  if (unknown) title = "Source control";
  else if (connected)
    title = `Source control: ${plural(changedCount, "changed file")}${syncing ? ", syncing" : ""}`;
  return (
    <StatusButton
      title={title}
      onClick={() => {
        showSidebar(true);
        useWorkbenchStore.getState().setSidebarView("sourceControl");
      }}
      className="max-w-48"
    >
      <GitBranchIcon className="size-3.5 shrink-0" />
      <span className={cn("truncate", !branch && "max-lg:sr-only")}>
        {branch ?? (unknown ? "Source control" : "Not on GitHub")}
      </span>
      {connected && syncing && (
        <RefreshCwIcon aria-label="Syncing" className="size-3 animate-spin" />
      )}
      {connected && !syncing && changedCount > 0 && (
        <span className="tabular-nums">{changedCount}*</span>
      )}
    </StatusButton>
  );
};

/** Errors and warnings of the open files and the output; opens Problems. */
const ProblemsItem = () => {
  const { errors, warnings } = useProblemCounts();
  return (
    <StatusButton
      title={`${plural(errors, "error")}, ${plural(warnings, "warning")} in the open files and output: show Problems (⌘J)`}
      className="tabular-nums"
      onClick={() => useWorkspaceStore.getState().openPanel("problems")}
    >
      <CircleXIcon
        aria-hidden
        className={cn("size-3.5", errors > 0 && "text-destructive")}
      />
      {errors}
      <TriangleAlertIcon
        aria-hidden
        className={cn("size-3.5", warnings > 0 && "text-warning")}
      />
      {warnings}
    </StatusButton>
  );
};

/** Tokens and estimated cost of the agent's latest reply. */
const UsageMeter = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { usage } = useLatestRun(projectId);
  if (!usage) return null;
  return (
    <StatusItem className="hidden tabular-nums lg:flex">
      <span
        className="flex items-center gap-1.5"
        title={`Latest agent run: ${describeUsage(usage)}`}
      >
        <CoinsIcon className="size-3 shrink-0" aria-hidden />
        {formatUsage(usage)}
      </span>
    </StatusItem>
  );
};

/**
 * 24px bar under the IDE: branch, save state, cursor, language, and (while AI
 * features are on) usage, autocomplete and model. A narrow window keeps what
 * can go wrong (problems and the save) and drops the rest first.
 */
export const StatusBar = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { activeTabId } = useEditor(projectId);
  const branchId = useEditorBranch(projectId);
  const branchPath = useEditorBranchPath(projectId);
  const shownId =
    branchId && branchPath ? branchFileKey(branchId, branchPath) : activeTabId;
  const aiFeatures = useAiFeatures();
  const { isOwner, canEdit } = useProjectAccess(projectId);

  return (
    <footer
      aria-label="Status bar"
      className="bg-sidebar text-muted-foreground flex h-[25px] shrink-0 items-stretch justify-between overflow-hidden border-t font-mono text-[11px]"
    >
      <div className="flex min-w-0 items-stretch overflow-hidden">
        {isOwner && <BranchItem projectId={projectId} />}
        <EditorBranchItem projectId={projectId} />
        {canEdit && <FolderSyncStatusItem projectId={projectId} />}
        <ProblemsItem />
        {activeTabId && canEdit && <SaveIndicator fileId={activeTabId} />}
      </div>
      <div className="flex shrink-0 items-stretch">
        {activeTabId && <FileStatus fileId={activeTabId} canEdit={canEdit} />}
        <EditorPreferencesButton fileId={shownId} />
        {aiFeatures && <AiStatusItems projectId={projectId} />}
      </div>
    </footer>
  );
};

/** Latest run usage, the autocomplete toggle and the agent model. */
const AiStatusItems = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { chatModel, autocompleteEnabled, setAutocompleteEnabled, isLoading } =
    useAiSettings();
  return (
    <>
      <UsageMeter projectId={projectId} />
      <StatusButton
        aria-pressed={autocompleteEnabled}
        disabled={isLoading}
        className="hidden sm:flex"
        onClick={() => void setAutocompleteEnabled(!autocompleteEnabled)}
        title={`AI autocomplete is ${autocompleteEnabled ? "on" : "off"}: click to toggle`}
      >
        <span
          aria-hidden
          className={cn(
            "size-1.5 rounded-full",
            autocompleteEnabled ? "bg-ai" : "border-muted-foreground border",
          )}
        />
        <span className="max-lg:hidden">Autocomplete</span>
        <span className="lg:hidden">AC</span>
        {autocompleteEnabled ? " on" : " off"}
      </StatusButton>
      <StatusButton
        onClick={() => openSettings("models")}
        title="Agent model: change in Settings"
        className="hidden max-w-48 sm:flex"
      >
        <SparklesIcon className="text-ai size-3 shrink-0" />
        <span className="truncate">
          {/* Ollama's ":latest" tag says nothing, as in the model picker. */}
          {getModelLabel(chatModel).replace(/:latest$/, "")}
        </span>
      </StatusButton>
    </>
  );
};
