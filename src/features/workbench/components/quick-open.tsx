"use client";

import { useMemo, useState } from "react";

import { FileTypeIcon } from "@/components/file-type-icon";
import {
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getFileHistory,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  useProjectPaths,
  type ProjectFilePath,
} from "../hooks/use-project-paths";
import { fuzzyMatch, highlightRuns } from "../lib/fuzzy";
import { openFileAt } from "../lib/workspace";
import { useWorkbenchStore } from "../store/use-workbench-store";
import {
  useCloseOverlay,
  WorkbenchCommand,
  WorkbenchDialog,
} from "./workbench-dialog";

const MAX_RESULTS = 50;
const RECENT_BONUS = 12;

interface Result {
  file: ProjectFilePath;
  indices: number[];
  isRecent: boolean;
}

/** Recent files first when the query is empty; fuzzy-ranked paths otherwise. */
const rankFiles = (
  files: ProjectFilePath[],
  recent: Id<"files">[],
  query: string,
): Result[] => {
  const recentRank = new Map(recent.map((id, index) => [id, index]));

  if (!query.trim()) {
    const byId = new Map(files.map((file) => [file.id, file]));
    const recentFiles = recent.flatMap((id) => byId.get(id) ?? []);
    const others = files.filter((file) => !recentRank.has(file.id));
    return [...recentFiles, ...others].slice(0, MAX_RESULTS).map((file) => ({
      file,
      indices: [],
      isRecent: recentRank.has(file.id),
    }));
  }

  const scored: (Result & { score: number })[] = [];
  for (const file of files) {
    const match = fuzzyMatch(query, file.path, file.nameStart);
    if (!match) continue;
    const rank = recentRank.get(file.id);
    const bonus = rank === undefined ? 0 : RECENT_BONUS - rank * 0.3;
    scored.push({
      file,
      indices: match.indices,
      isRecent: rank !== undefined,
      score: match.score + bonus,
    });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, MAX_RESULTS);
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
}) => (
  <>
    {highlightRuns(text, indices, offset).map((run, index) =>
      run.isMatch ? (
        <mark key={index} className="text-primary bg-transparent font-semibold">
          {run.text}
        </mark>
      ) : (
        run.text
      ),
    )}
  </>
);

const ResultRow = ({ file, indices, isRecent }: Result) => {
  const matched = new Set(indices);
  const directory = file.path.slice(0, Math.max(0, file.nameStart - 1));
  return (
    <>
      <FileTypeIcon fileName={file.name} className="size-4 shrink-0" />
      <span className="shrink-0 truncate">
        <Highlighted
          text={file.name}
          indices={matched}
          offset={file.nameStart}
        />
      </span>
      <span className="text-muted-foreground min-w-0 truncate font-mono text-[11.5px]">
        <Highlighted text={directory} indices={matched} offset={0} />
      </span>
      {isRecent && <span className="label-micro ml-auto shrink-0">recent</span>}
    </>
  );
};

const QuickOpenContent = ({
  projectId,
  isDesktop,
}: {
  projectId: Id<"projects">;
  isDesktop: boolean;
}) => {
  const close = useCloseOverlay();
  const openOverlay = useWorkbenchStore((store) => store.openOverlay);
  const initialQuery = useWorkbenchStore((store) => store.overlayQuery);
  const [search, setSearch] = useState(initialQuery);
  const { files, isLoading } = useProjectPaths(projectId);
  const recent = useEditorStore((store) =>
    getFileHistory(store.recentFiles, projectId),
  );
  const results = useMemo(
    () => rankFiles(files, recent, search),
    [files, recent, search],
  );

  // VS Code prefixes: ">" for commands, "#" for symbols, ":" for a line.
  const handleSearch = (value: string) => {
    if (value.startsWith(">"))
      openOverlay("commandPalette", value.slice(1).trimStart());
    else if (value.startsWith("#")) openOverlay("goToSymbol", value.slice(1));
    else if (value.startsWith(":")) openOverlay("goToLine", value.slice(1));
    else setSearch(value);
  };

  return (
    <WorkbenchCommand shouldFilter={false}>
      <CommandInput
        autoFocus
        value={search}
        onValueChange={handleSearch}
        placeholder={
          isDesktop
            ? "Search files by name (> commands, # symbols, : line)"
            : "Search files by name"
        }
        aria-label="File name"
      />
      <CommandList>
        {isLoading ? (
          <div
            className="flex flex-col gap-3 p-3"
            role="status"
            aria-busy="true"
            aria-label="Loading files"
          >
            {[56, 72, 44, 64].map((width) => (
              <Skeleton
                key={width}
                className="h-3"
                style={{ width: `${width}%` }}
              />
            ))}
          </div>
        ) : (
          <>
            <CommandEmpty>No files match.</CommandEmpty>
            {results.length > 0 && (
              <CommandGroup
                heading={
                  !search.trim() && results[0].isRecent
                    ? "Recently opened · Files"
                    : "Files"
                }
              >
                {results.map((result) => (
                  <CommandItem
                    key={result.file.id}
                    value={result.file.id}
                    onSelect={() =>
                      close(
                        () =>
                          openFileAt(projectId, result.file.id, { isDesktop }),
                        {
                          movesFocus: true,
                        },
                      )
                    }
                  >
                    <ResultRow {...result} />
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </>
        )}
      </CommandList>
    </WorkbenchCommand>
  );
};

/** ⌘P: fuzzy file finder over project paths (metadata only), recent files first. */
export const QuickOpen = (props: {
  projectId: Id<"projects">;
  isDesktop: boolean;
}) => (
  <WorkbenchDialog
    overlay="quickOpen"
    title="Go to file"
    description="Search project files by name"
  >
    <QuickOpenContent {...props} />
  </WorkbenchDialog>
);
