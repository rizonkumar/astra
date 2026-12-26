"use client";

import { AppWindowIcon, TextSelectIcon } from "lucide-react";
import { useMemo, type ReactNode } from "react";

import { FileTypeIcon } from "@/components/file-type-icon";
import { getActiveEditorView } from "@/features/editor/lib/editor-bridge";
import type { AskAgentDetail } from "@/features/editor/lib/agent-bridge";
import {
  getFileHistory,
  getTabState,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";
import {
  useProjectPaths,
  type ProjectFilePath,
} from "@/features/workbench/hooks/use-project-paths";
import { highlightRuns } from "@/features/workbench/lib/fuzzy";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  matchesAction,
  rankContextFiles,
  type RankedFile,
} from "../lib/context-files";

export type PickerOption =
  | { kind: "selection"; key: "selection"; snippet: AskAgentDetail }
  | { kind: "tabs"; key: "tabs"; paths: string[] }
  | { kind: "file"; key: string; result: RankedFile<ProjectFilePath> };

const MAX_FILE_OPTIONS = 40;
const SELECTION_LABEL = "Current selection";
const TABS_LABEL = "Open tabs";

/** The focused editor's non-blank selection in `path`, if any. */
const readSelection = (path: string | null | undefined) => {
  const view = getActiveEditorView();
  if (!view || !path) return null;
  const { from, to, empty } = view.state.selection.main;
  const code = view.state.sliceDoc(from, to);
  if (empty || !code.trim()) return null;
  return {
    fileName: path,
    code,
    fromLine: view.state.doc.lineAt(from).number,
    toLine: view.state.doc.lineAt(to).number,
  } satisfies AskAgentDetail;
};

/**
 * What the context picker offers for `query`: "Current selection" and "Open
 * tabs" when they apply, then project files: recently opened ones and open
 * tabs first, fuzzy-ranked once something is typed. Attached paths are left
 * out. File paths load only while the picker is open.
 */
export const useContextPickerOptions = ({
  projectId,
  open,
  query,
  attached,
  activeFilePath,
}: {
  projectId: Id<"projects">;
  open: boolean;
  query: string;
  attached: string[];
  activeFilePath?: string | null;
}) => {
  const { files, isLoading } = useProjectPaths(projectId, open);
  const history = useEditorStore((store) =>
    getFileHistory(store.recentFiles, projectId),
  );
  const tabIds = useEditorStore(
    (store) => getTabState(store.tabs, projectId).openTabs,
  );

  const { recent, tabPaths } = useMemo(() => {
    const pathById = new Map(files.map((file) => [file.id, file.path]));
    const toPaths = (ids: Id<"files">[]) =>
      ids.flatMap((id) => pathById.get(id) ?? []);
    return {
      recent: [...new Set([...toPaths(history), ...toPaths(tabIds)])],
      tabPaths: toPaths(tabIds),
    };
  }, [files, history, tabIds]);

  const ranked = useMemo(
    () =>
      open
        ? rankContextFiles(files, recent, query, {
            exclude: attached,
            limit: MAX_FILE_OPTIONS,
          })
        : [],
    [open, files, recent, query, attached],
  );

  const options: PickerOption[] = [];
  if (open) {
    const selection = readSelection(activeFilePath);
    if (selection && matchesAction(query, SELECTION_LABEL)) {
      options.push({ kind: "selection", key: "selection", snippet: selection });
    }
    const newTabs = tabPaths.filter((path) => !attached.includes(path));
    if (newTabs.length > 0 && matchesAction(query, TABS_LABEL)) {
      options.push({ kind: "tabs", key: "tabs", paths: newTabs });
    }
    for (const result of ranked) {
      options.push({ kind: "file", key: result.file.path, result });
    }
  }
  return { options, loading: open && isLoading };
};

/** `text` with the characters at `indices` (offset by `offset`) emphasised. */
const Highlighted = ({
  text,
  indices,
  offset,
}: {
  text: string;
  indices: Set<number>;
  offset: number;
}) =>
  indices.size === 0 ? (
    text
  ) : (
    <>
      {highlightRuns(text, indices, offset).map((run, index) =>
        run.isMatch ? (
          <mark
            key={index}
            className="text-foreground bg-transparent font-semibold"
          >
            {run.text}
          </mark>
        ) : (
          run.text
        ),
      )}
    </>
  );

const OptionBody = ({ option }: { option: PickerOption }) => {
  if (option.kind === "selection") {
    const { fileName, fromLine, toLine } = option.snippet;
    const name = fileName.split("/").pop();
    return (
      <>
        <TextSelectIcon
          aria-hidden
          className="text-muted-foreground size-4 shrink-0 stroke-[1.5]"
        />
        <span className="shrink-0">{SELECTION_LABEL}</span>
        <span className="text-faint-foreground min-w-0 truncate font-mono text-[11px]">
          {name}:{fromLine === toLine ? fromLine : `${fromLine}-${toLine}`}
        </span>
      </>
    );
  }
  if (option.kind === "tabs") {
    return (
      <>
        <AppWindowIcon
          aria-hidden
          className="text-muted-foreground size-4 shrink-0 stroke-[1.5]"
        />
        <span className="shrink-0">{TABS_LABEL}</span>
        <span className="text-faint-foreground min-w-0 truncate text-[11px] tabular-nums">
          {plural(option.paths.length, "file")}
        </span>
      </>
    );
  }
  const { file, indices, isRecent } = option.result;
  const matched = new Set(indices);
  const directory = file.path.slice(0, Math.max(0, file.nameStart - 1));
  return (
    <>
      <FileTypeIcon fileName={file.name} className="size-4 shrink-0" />
      <span className="max-w-[60%] shrink-0 truncate">
        <Highlighted
          text={file.name}
          indices={matched}
          offset={file.nameStart}
        />
      </span>
      <span className="text-faint-foreground min-w-0 truncate font-mono text-[11px]">
        <Highlighted text={directory} indices={matched} offset={0} />
      </span>
      {isRecent && (
        <span className="text-faint-foreground ml-auto shrink-0 pl-2 text-[10.5px]">
          recent
        </span>
      )}
    </>
  );
};

interface ContextPickerProps {
  /** The listbox id, for the combobox's aria-controls. */
  id: string;
  options: PickerOption[];
  loading: boolean;
  query: string;
  highlight: number;
  onHighlight: (index: number) => void;
  onPick: (option: PickerOption) => void;
  /** A search field, when opened from "Add context" rather than by typing @. */
  search?: ReactNode;
  className?: string;
}

/** Option ids are `${listId}-${index}`, for aria-activedescendant. */
export const optionId = (listId: string, index: number) => `${listId}-${index}`;

/**
 * The searchable list of context to attach, above the composer. Keyboard
 * handling lives with whichever combobox drives it (the message input after
 * @, or the picker's own search field).
 */
export const ContextPicker = ({
  id,
  options,
  loading,
  query,
  highlight,
  onHighlight,
  onPick,
  search,
  className,
}: ContextPickerProps) => {
  const firstFile = options.findIndex((option) => option.kind === "file");
  return (
    <div
      className={cn(
        "bg-popover border-border shadow-overlay flex flex-col overflow-hidden rounded-lg border",
        className,
      )}
    >
      {search}
      <div
        id={id}
        role="listbox"
        aria-label="Context to attach"
        className="max-h-64 overflow-y-auto overscroll-contain p-1"
      >
        {options.length === 0 ? (
          <p
            role="status"
            className="text-muted-foreground px-2 py-1.5 text-xs"
          >
            {loading
              ? "Loading files…"
              : query
                ? "No matching files"
                : "No files to add"}
          </p>
        ) : (
          options.map((option, index) => (
            <div key={option.key} role="presentation">
              {index === firstFile && (
                <p
                  role="presentation"
                  className={cn(
                    "text-faint-foreground px-2 pt-1.5 pb-1 text-[10.5px] font-medium tracking-wide uppercase",
                    index > 0 && "border-border mt-1 border-t pt-2",
                  )}
                >
                  {query ? "Files" : "Recent and project files"}
                </p>
              )}
              <div
                id={optionId(id, index)}
                role="option"
                aria-selected={index === highlight}
                onMouseDown={(event) => {
                  // Keep focus in the input that drives the list.
                  event.preventDefault();
                  onPick(option);
                }}
                onMouseMove={() => {
                  if (index !== highlight) onHighlight(index);
                }}
                className={cn(
                  "flex h-7 cursor-default items-center gap-2 rounded-sm px-2 text-[12.5px] pointer-coarse:h-10",
                  index === highlight && "bg-muted",
                )}
              >
                <OptionBody option={option} />
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
