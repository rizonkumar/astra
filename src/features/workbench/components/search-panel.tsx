"use client";

import { useMutation, useQuery } from "convex/react";
import {
  CaseSensitiveIcon,
  ChevronRightIcon,
  InfoIcon,
  RegexIcon,
  ReplaceAllIcon,
  SearchIcon,
  SearchXIcon,
  WholeWordIcon,
  type LucideIcon,
} from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { FileTypeIcon } from "@/components/file-type-icon";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/skeletons";
import { Spinner } from "@/components/ui/spinner";
import {
  branchFileKey,
  useEditorBranch,
  useEditorBranchStore,
} from "@/features/branches/store/use-editor-branch";
import {
  MeaningResults,
  type Question,
} from "@/features/code-search/components/meaning-results";
import type { MeaningResult } from "@/features/code-search/lib/client";
import { SegmentedControl } from "@/features/conversations/components/segmented-control";
import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { revealInEditor } from "@/features/editor/lib/editor-bridge";
import { useFileSaver } from "@/features/editor/hooks/use-file-saver";
import { useEditorStore } from "@/features/editor/store/use-editor-store";
import { cn } from "@/lib/utils";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { MAX_REPLACE_BATCH } from "../../../../convex/lib/searchLimits";
import type {
  FileMatches,
  LineMatch,
  SearchOptions,
  SearchResult,
} from "../../../../convex/search";
import { useDebouncedValue } from "../hooks/use-debounced-value";
import { openFileAt, showMainView } from "../lib/workspace";
import { useWorkbenchStore } from "../store/use-workbench-store";

const SEARCH_DEBOUNCE_MS = 200;
/** The most a question may have, as the server checks it. */
const MAX_QUESTION_CHARS = 500;

type SearchMode = "text" | "meaning";
const MODES: { value: SearchMode; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "meaning", label: "By meaning" },
];

const OPTION_TOGGLES: {
  key: keyof SearchOptions;
  label: string;
  icon: LucideIcon;
}[] = [
  { key: "matchCase", label: "Match case", icon: CaseSensitiveIcon },
  { key: "wholeWord", label: "Match whole word", icon: WholeWordIcon },
  { key: "regex", label: "Use regular expression", icon: RegexIcon },
];

const plural = (count: number, word: string) => {
  if (count === 1) return `${count} ${word}`;
  return `${count} ${word}${word.endsWith("ch") ? "es" : "s"}`;
};

const chunk = <T,>(items: T[], size: number) =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );

/** A file with unsaved, in-flight or failed edits that a replace must not overwrite. */
const hasLocalEdits = (fileId: Id<"files">) => {
  const state = useEditorStore.getState().saveStates[fileId];
  return state === "dirty" || state === "saving" || state === "error";
};

/** A result's key: its file id, or its path for a file only the branch has. */
const fileKey = (file: FileMatches) => file.fileId ?? `path:${file.path}`;

/** A search's result with what it was searched with, so it is never shown for another project or branch. */
interface ShownResult {
  projectId: Id<"projects">;
  branchId: Id<"branches"> | null;
  query: string;
  options: SearchOptions;
  result: SearchResult;
}

/** What "Replace all" was confirmed against: fixed when the dialog opens. */
interface ReplaceRequest {
  shown: ShownResult;
  files: FileMatches[];
  totalMatches: number;
  truncated: boolean;
  replacement: string;
}

const FieldShell = ({
  invalid,
  children,
}: {
  invalid?: boolean;
  children: ReactNode;
}) => (
  <div
    className={cn(
      "bg-muted focus-within:outline-ring flex h-7 items-center rounded-sm border pr-0.5 focus-within:outline-2 focus-within:outline-offset-1 pointer-coarse:h-10",
      invalid && "border-destructive",
    )}
  >
    {children}
  </div>
);

const fieldClass =
  "placeholder:text-muted-foreground h-full min-w-0 flex-1 bg-transparent px-2 text-[13px] outline-hidden";

/** The preview line with matches marked; in replace mode, shows the replacement too. */
const Preview = ({
  match,
  replacement,
}: {
  match: LineMatch;
  replacement: string | null;
}) => {
  const parts: ReactNode[] = [];
  // Drop the line's indentation so every preview starts flush.
  let cursor = Math.min(
    match.preview.length - match.preview.trimStart().length,
    match.ranges[0]?.[0] ?? 0,
  );
  match.ranges.forEach(([start, end], index) => {
    parts.push(match.preview.slice(cursor, start));
    const text = match.preview.slice(start, end);
    if (replacement === null) {
      parts.push(
        <mark
          key={index}
          className="bg-foreground/15 text-foreground outline-foreground/30 rounded-[2px] outline outline-1"
        >
          {text}
        </mark>,
      );
    } else {
      parts.push(
        <del
          key={`d${index}`}
          className="bg-destructive/20 text-foreground rounded-[2px]"
        >
          {text}
        </del>,
        <ins
          key={`i${index}`}
          className="bg-success/20 text-foreground rounded-[2px] no-underline"
        >
          {replacement}
        </ins>,
      );
    }
    cursor = end;
  });
  parts.push(match.preview.slice(cursor));
  return (
    <span className="truncate font-mono text-[12px] whitespace-pre">
      {parts}
    </span>
  );
};

const FileGroup = ({
  file,
  collapsed,
  onToggle,
  onOpen,
  replacement,
}: {
  file: FileMatches;
  collapsed: boolean;
  onToggle: () => void;
  onOpen: (match: LineMatch) => void;
  replacement: string | null;
}) => {
  const directory = file.path.slice(0, -file.name.length - 1);
  return (
    <li className="[contain-intrinsic-size:auto_28px] [content-visibility:auto]">
      <button
        type="button"
        data-search-row
        aria-expanded={!collapsed}
        onClick={onToggle}
        title={file.path}
        className="hover:bg-muted flex h-7 w-full items-center gap-1.5 pr-2 pl-1 text-left text-[13px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10"
      >
        <ChevronRightIcon
          aria-hidden
          className={cn(
            "text-muted-foreground size-3.5 shrink-0",
            !collapsed && "rotate-90",
          )}
        />
        <FileTypeIcon fileName={file.name} className="size-4 shrink-0" />
        <span className="shrink-0 truncate">{file.name}</span>
        <span className="text-muted-foreground min-w-0 flex-1 truncate font-mono text-[11px]">
          {directory}
        </span>
        <span className="bg-muted text-muted-foreground rounded-sm px-1.5 font-mono text-[10.5px] tabular-nums">
          {file.matchCount}
        </span>
      </button>
      {!collapsed && (
        <ul>
          {file.matches.map((match) => (
            <li key={match.line}>
              <button
                type="button"
                data-search-row
                onClick={() => onOpen(match)}
                aria-label={`${file.path}, line ${match.line}: ${match.preview}`}
                className="hover:bg-muted flex h-7 w-full items-center gap-2 pr-2 pl-7 text-left outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10"
              >
                <span className="text-muted-foreground w-8 shrink-0 text-right font-mono text-[11px] tabular-nums">
                  {match.line}
                </span>
                <Preview match={match} replacement={replacement} />
              </button>
            </li>
          ))}
          {file.matchCount > file.matches.length && (
            <li className="text-muted-foreground pl-17 text-[11px] tabular-nums">
              {plural(file.matchCount - file.matches.length, "more match")} in
              this file
            </li>
          )}
        </ul>
      )}
    </li>
  );
};

/** Arrow keys move from the search field into the result rows and back. */
const moveFocus = (event: KeyboardEvent<HTMLElement>) => {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  if (isComposingKey(event.nativeEvent)) return;
  const stops = [
    ...(event.currentTarget
      .closest("section")
      ?.querySelectorAll<HTMLElement>(
        "[data-search-field], [data-search-row]",
      ) ?? []),
  ];
  const index = stops.indexOf(document.activeElement as HTMLElement);
  const next = stops[index + (event.key === "ArrowDown" ? 1 : -1)];
  if (!next) return;
  event.preventDefault();
  next.focus();
};

/** ⌘⇧F: project-wide search and replace, computed server-side. */
export const SearchPanel = ({
  projectId,
  isDesktop,
}: {
  projectId: Id<"projects">;
  isDesktop: boolean;
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const [mode, setMode] = useState<SearchMode>("text");
  const byMeaning = mode === "meaning";
  const [question, setQuestion] = useState<Question | null>(null);
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [showReplace, setShowReplace] = useState(false);
  const [options, setOptions] = useState<SearchOptions>({
    matchCase: false,
    wholeWord: false,
    regex: false,
  });
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState<ReplaceRequest | null>(null);
  const [replacing, setReplacing] = useState(false);

  const replaceInFiles = useMutation(api.search.replaceInFiles);
  const { flushAll } = useFileSaver();
  const { canEdit } = useProjectAccess(projectId);

  // Focus (and optionally seed) on ⌘⇧F.
  const request = useWorkbenchStore((store) => store.searchRequest);
  const [handledRequest, setHandledRequest] = useState<number | null>(null);
  if (request && request.nonce !== handledRequest) {
    setHandledRequest(request.nonce);
    if (request.value) setQuery(request.value);
  }
  useEffect(() => {
    if (!request) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [request]);

  // Viewing a thread branch in the editor: search and replace its files.
  const branchId = useEditorBranch(projectId);
  const branch = useQuery(api.branches.get, branchId ? { branchId } : "skip");
  const searchBranch = branch?.status === "open" ? branchId : null;
  // Wait for the branch so main's results don't flash first.
  const branchKnown = !branchId || branch !== undefined;

  const debouncedQuery = useDebouncedValue(query, SEARCH_DEBOUNCE_MS);
  const result = useQuery(
    api.search.searchContent,
    debouncedQuery && branchKnown && !byMeaning
      ? {
          projectId,
          query: debouncedQuery,
          options,
          ...(searchBranch && { branchId: searchBranch }),
        }
      : "skip",
  );

  // Keep the previous results on screen while a new search loads.
  const [shown, setShown] = useState<ShownResult | null>(null);
  if (result !== undefined && shown?.result !== result) {
    setShown({
      projectId,
      branchId: searchBranch,
      query: debouncedQuery,
      options,
      result,
    });
  }
  // Results of another project or branch are not shown while the new ones load.
  const visible =
    query && shown?.projectId === projectId && shown.branchId === searchBranch
      ? shown
      : null;
  const isLoading =
    Boolean(query) && (result === undefined || query !== debouncedQuery);
  const found = visible?.result.ok ? visible.result : null;
  const error =
    !byMeaning && visible && !visible.result.ok ? visible.result.error : null;
  const previewReplacement =
    canEdit && showReplace && replacement ? replacement : null;

  const toggleOption = (key: keyof SearchOptions) =>
    setOptions((current) => ({ ...current, [key]: !current[key] }));

  const toggleCollapsed = (key: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const openMatch = (file: FileMatches, match: LineMatch) => {
    const target = {
      line: match.line,
      column: match.column,
      length: match.length,
    };
    if (file.fileId) {
      openFileAt(projectId, file.fileId, { isDesktop, target });
      return;
    }
    // A file only the branch has opens by path, in place of the active tab.
    if (!searchBranch) return;
    showMainView(isDesktop, "code");
    useEditorBranchStore.getState().openPath(projectId, file.path);
    revealInEditor(branchFileKey(searchBranch, file.path), target);
  };

  const openMeaning = ({ fileId, startLine, lines }: MeaningResult) =>
    openFileAt(projectId, fileId, {
      isDesktop,
      target: { line: startLine, lines },
    });

  const ask = () => {
    const text = query.trim();
    if (!text) return;
    setQuestion({ projectId, text, nonce: (question?.nonce ?? 0) + 1 });
  };

  const replaceAll = async ({
    shown: { projectId: targetProject, branchId: targetBranch, query, options },
    files,
    truncated,
    replacement,
  }: ReplaceRequest) => {
    setReplacing(true);
    try {
      // Persist pending edits first; files that still have local changes are skipped.
      await flushAll().catch(() => undefined);
      const targets = files.filter((file) =>
        file.fileId
          ? !hasLocalEdits(file.fileId)
          : targetBranch &&
            !hasLocalEdits(branchFileKey(targetBranch, file.path)),
      );
      const skipped = files.length - targets.length;

      let replacements = 0;
      let filesChanged = 0;
      for (const batch of chunk(targets, MAX_REPLACE_BATCH)) {
        const outcome = await replaceInFiles({
          projectId: targetProject,
          fileIds: batch.flatMap((file) => (file.fileId ? [file.fileId] : [])),
          query,
          replacement,
          options,
          ...(targetBranch && {
            branchId: targetBranch,
            paths: batch.flatMap((file) => (file.fileId ? [] : [file.path])),
          }),
        });
        replacements += outcome.replacements;
        filesChanged += outcome.filesChanged;
      }

      const notes = [
        skipped > 0 &&
          `Skipped ${plural(skipped, "file")} with unsaved changes.`,
        truncated &&
          "Only the files shown were changed; search again for more.",
      ].filter(Boolean);
      toast.success(
        `Replaced ${plural(replacements, "occurrence")} in ${plural(filesChanged, "file")}.`,
        { description: notes.join(" ") || undefined },
      );
    } catch {
      toast.error(
        "Couldn't replace. Some files may already be updated; search again to check.",
      );
    } finally {
      setReplacing(false);
      setConfirming(null);
    }
  };

  let body: ReactNode = null;
  if (!query) {
    body = (
      <p className="text-muted-foreground p-3 text-[13px]">
        {searchBranch && branch
          ? `Search every file on ${branch.name}. `
          : "Search every file in the project. "}
        Toggle case, whole word or regex on the right.
      </p>
    );
  } else if (found) {
    body = (
      <>
        {found.files.length === 0 ? (
          <EmptyState icon={SearchXIcon} size="inline" className="px-3 pt-2.5">
            <span role="status">
              No results
              {searchBranch && branch ? ` on ${branch.name}` : ""}.{" "}
              {options.matchCase || options.wholeWord || options.regex
                ? "Try turning off case, whole word or regex."
                : "Check the spelling or try fewer words."}
            </span>
          </EmptyState>
        ) : (
          <p
            role="status"
            className="text-muted-foreground px-3 pt-2 pb-1 text-[11.5px] tabular-nums"
          >
            {`${plural(found.totalMatches, "result")} in ${plural(found.files.length, "file")}`}
            {searchBranch && branch && ` · on ${branch.name}`}
          </p>
        )}
        {found.truncated && (
          <p className="bg-muted/50 text-muted-foreground mx-3 mb-1 flex items-start gap-1.5 rounded-sm px-2 py-1.5 text-[11.5px] leading-4">
            <InfoIcon
              aria-hidden
              className="mt-px size-3 shrink-0 stroke-[1.5]"
            />
            Too many matches to show them all. These are the first; refine the
            search to see the rest.
          </p>
        )}
        <ul aria-label="Search results" onKeyDown={moveFocus}>
          {found.files.map((file) => (
            <FileGroup
              key={fileKey(file)}
              file={file}
              collapsed={collapsed.has(fileKey(file))}
              onToggle={() => toggleCollapsed(fileKey(file))}
              onOpen={(match) => openMatch(file, match)}
              replacement={previewReplacement}
            />
          ))}
        </ul>
      </>
    );
  } else if (!error) {
    body = (
      <ListSkeleton rows={6} meta className="px-3 py-1" label="Searching" />
    );
  }

  return (
    <section aria-label="Search" className="bg-sidebar flex size-full flex-col">
      <header className="flex h-9 shrink-0 items-center justify-between border-b pr-1.5 pl-3 pointer-coarse:h-11">
        <h2 className="label-micro">Search</h2>
        <SegmentedControl
          label="Search mode"
          value={mode}
          options={MODES}
          onChange={setMode}
        />
      </header>
      <div className="flex shrink-0 gap-1 border-b p-2">
        {canEdit && !byMeaning && (
          <button
            type="button"
            aria-label={showReplace ? "Hide replace" : "Show replace"}
            aria-expanded={showReplace}
            onClick={() => setShowReplace(!showReplace)}
            className="text-muted-foreground hover:bg-muted hover:text-foreground flex w-5 shrink-0 items-start justify-center rounded-sm pt-1.5 outline-none focus-visible:outline-2 pointer-coarse:w-8 pointer-coarse:pt-3"
          >
            <ChevronRightIcon
              className={cn("size-3.5", showReplace && "rotate-90")}
            />
          </button>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <FieldShell invalid={Boolean(error)}>
            <input
              ref={inputRef}
              data-search-field=""
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                moveFocus(event);
                if (!byMeaning || event.key !== "Enter") return;
                if (!isComposingKey(event.nativeEvent)) ask();
              }}
              placeholder={byMeaning ? "What does the code do?" : "Search"}
              aria-label={byMeaning ? "Search by meaning" : "Search in files"}
              maxLength={byMeaning ? MAX_QUESTION_CHARS : undefined}
              enterKeyHint="search"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? errorId : undefined}
              spellCheck={false}
              className={fieldClass}
            />
            {byMeaning && (
              <button
                type="button"
                title="Search"
                aria-label="Search"
                disabled={!query.trim()}
                onClick={ask}
                className="text-muted-foreground hover:text-foreground flex size-6 shrink-0 items-center justify-center rounded-xs outline-none focus-visible:outline-2 disabled:opacity-40 pointer-coarse:size-9"
              >
                <SearchIcon className="size-3.5" />
              </button>
            )}
            {(byMeaning ? [] : OPTION_TOGGLES).map(
              ({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={options[key]}
                  onClick={() => toggleOption(key)}
                  className={cn(
                    "text-muted-foreground hover:text-foreground flex size-6 shrink-0 items-center justify-center rounded-xs outline-none focus-visible:outline-2 pointer-coarse:size-9",
                    options[key] &&
                      "bg-primary/15 text-foreground ring-primary/60 ring-1 ring-inset",
                  )}
                >
                  <Icon className="size-3.5" />
                </button>
              ),
            )}
          </FieldShell>
          {canEdit && showReplace && !byMeaning && (
            <FieldShell>
              <input
                value={replacement}
                onChange={(event) => setReplacement(event.target.value)}
                placeholder={
                  options.regex ? "Replace ($1 for groups)" : "Replace"
                }
                aria-label="Replace with"
                spellCheck={false}
                className={fieldClass}
              />
              <button
                type="button"
                title="Replace all"
                aria-label="Replace all"
                disabled={
                  !found || found.files.length === 0 || isLoading || replacing
                }
                onClick={() =>
                  visible &&
                  found &&
                  setConfirming({
                    shown: visible,
                    files: found.files,
                    totalMatches: found.totalMatches,
                    truncated: found.truncated,
                    replacement,
                  })
                }
                className="text-muted-foreground hover:text-foreground flex size-6 shrink-0 items-center justify-center rounded-xs outline-none focus-visible:outline-2 disabled:opacity-40 pointer-coarse:size-9"
              >
                {replacing ? (
                  <Spinner className="size-3.5" />
                ) : (
                  <ReplaceAllIcon className="size-3.5" />
                )}
              </button>
            </FieldShell>
          )}
          {error && (
            <p id={errorId} role="alert" className="text-destructive text-xs">
              {error}
            </p>
          )}
        </div>
      </div>

      {byMeaning ? (
        <MeaningResults
          projectId={projectId}
          branch={
            branchKnown
              ? searchBranch && branch
                ? { id: searchBranch, name: branch.name }
                : null
              : undefined
          }
          question={question?.projectId === projectId ? question : null}
          onOpen={openMeaning}
          onKeyDown={moveFocus}
        />
      ) : (
        <div
          aria-busy={isLoading}
          className={cn(
            "min-h-0 flex-1 overflow-auto pb-6 transition-opacity duration-(--duration-fast)",
            isLoading && found && "opacity-60",
          )}
        >
          {body}
        </div>
      )}

      <AlertDialog
        open={confirming !== null}
        onOpenChange={(open) => !replacing && !open && setConfirming(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace all?</AlertDialogTitle>
            <AlertDialogDescription>
              {confirming &&
                `Replace ${plural(confirming.totalMatches, "occurrence")} of “${confirming.shown.query}” in ${plural(confirming.files.length, "file")} with “${confirming.replacement}”. `}
              Files with unsaved changes are skipped. This can&apos;t be undone
              from here.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={replacing}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={replacing}
              onClick={(event) => {
                event.preventDefault();
                if (confirming) void replaceAll(confirming);
              }}
            >
              {replacing && <Spinner />}
              Replace all
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
};
