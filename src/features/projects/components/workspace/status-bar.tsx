"use client";

import {
  CheckIcon,
  CircleAlertIcon,
  CoinsIcon,
  GitBranchIcon,
  SparklesIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import type { ComponentProps, ReactNode } from "react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useEditorPreferences } from "@/features/editor/store/use-editor-preferences";

import { getLanguage } from "@/features/editor/extensions/languages";
import { useEditor, useSaveState } from "@/features/editor/hooks/use-editor";
import {
  useEditorStore,
  type SaveState,
} from "@/features/editor/store/use-editor-store";
import { useFile } from "@/features/projects/hooks/use-files";
import { describeUsage, formatUsage } from "@/features/conversations/lib/usage";
import { useAiSettings } from "@/features/settings/hooks/use-ai-settings";
import { openSettings } from "@/features/settings/store/use-settings-dialog";
import { useSourceControlSummary } from "@/features/source-control/hooks/use-source-control-summary";
import { showSidebar } from "@/features/workbench/lib/workspace";
import { useWorkbenchStore } from "@/features/workbench/store/use-workbench-store";
import { getModelLabel } from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../../convex/_generated/dataModel";
import { useLatestRun } from "./use-latest-run";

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
      "hover:bg-muted hover:text-foreground flex h-full items-center gap-1.5 px-2 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2",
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

/** "Spaces: 2" opens the editor preferences, like VS Code's indentation item. */
const EditorPreferencesButton = () => {
  const tabSize = useEditorPreferences((store) => store.tabSize);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <StatusButton title="Editor preferences" className="tabular-nums">
          Spaces: {tabSize}
        </StatusButton>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-72 font-sans">
        <h2 className="label-micro mb-3">Editor</h2>
        <EditorPreferencesForm />
      </PopoverContent>
    </Popover>
  );
};

const StatusItem = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => (
  <span className={cn("flex h-full items-center gap-1.5 px-2", className)}>
    {children}
  </span>
);

const SaveIndicator = ({ fileId }: { fileId: Id<"files"> }) => {
  const state = useSaveState(fileId) ?? "saved";
  return (
    <StatusItem className={cn(state === "error" && "text-destructive")}>
      {state === "error" ? (
        <CircleAlertIcon className="size-3.5" />
      ) : state === "saved" ? (
        <CheckIcon className="size-3.5" />
      ) : (
        <span aria-hidden className="bg-foreground/70 size-1.5 rounded-full" />
      )}
      {SAVE_LABELS[state]}
    </StatusItem>
  );
};

const FileStatus = ({ fileId }: { fileId: Id<"files"> }) => {
  const file = useFile(fileId);
  const cursor = useEditorStore((store) => store.cursor);
  if (!file || file.storageId) return null;

  return (
    <>
      {cursor && (
        <StatusItem className="tabular-nums">
          Ln {cursor.line}, Col {cursor.column}
          {cursor.selected > 0 && ` (${cursor.selected} selected)`}
        </StatusItem>
      )}
      <StatusItem className="hidden sm:flex">
        {getLanguage(file.name).label}
      </StatusItem>
    </>
  );
};

/** The project's branch, like VS Code's; opens Source Control. */
const BranchItem = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { branch, connected } = useSourceControlSummary(projectId);
  return (
    <StatusButton
      title="Source control"
      onClick={() => {
        showSidebar(true);
        useWorkbenchStore.getState().setSidebarView("sourceControl");
      }}
      className="max-w-48"
    >
      <GitBranchIcon className="size-3.5 shrink-0" />
      <span className="truncate">
        {connected && branch ? branch : "Not on GitHub"}
      </span>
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

/** 24px bar under the IDE: branch, save state, cursor, language, usage, autocomplete and model. */
export const StatusBar = ({ projectId }: { projectId: Id<"projects"> }) => {
  const { activeTabId } = useEditor(projectId);
  const { chatModel, autocompleteEnabled, setAutocompleteEnabled, isLoading } =
    useAiSettings();

  return (
    <footer
      aria-label="Status bar"
      className="bg-sidebar text-muted-foreground flex h-6 shrink-0 items-stretch justify-between border-t font-mono text-[11px]"
    >
      <div className="flex min-w-0 items-stretch">
        <BranchItem projectId={projectId} />
        {activeTabId && <SaveIndicator fileId={activeTabId} />}
      </div>
      <div className="flex min-w-0 items-stretch">
        {activeTabId && <FileStatus fileId={activeTabId} />}
        <EditorPreferencesButton />
        <UsageMeter projectId={projectId} />
        <StatusButton
          aria-pressed={autocompleteEnabled}
          disabled={isLoading}
          onClick={() => void setAutocompleteEnabled(!autocompleteEnabled)}
          title="Toggle AI autocomplete"
        >
          <span
            aria-hidden
            className={cn(
              "size-1.5 rounded-full",
              autocompleteEnabled ? "bg-ai" : "border-muted-foreground border",
            )}
          />
          <span className="hidden sm:inline">Autocomplete</span>
          <span className="sm:hidden">AC</span>
          {autocompleteEnabled ? " on" : " off"}
        </StatusButton>
        <StatusButton
          onClick={() => openSettings("models")}
          title="Change model"
          className="text-ai hover:text-ai max-w-48"
        >
          <SparklesIcon className="size-3 shrink-0" />
          <span className="truncate">{getModelLabel(chatModel)}</span>
        </StatusButton>
      </div>
    </footer>
  );
};
