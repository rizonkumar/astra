"use client";

import { useQuery } from "convex/react";
import {
  ChevronRightIcon,
  SearchXIcon,
  Settings2Icon,
  TextSearchIcon,
} from "lucide-react";
import {
  useId,
  useMemo,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { detectLanguage } from "@/components/ai-elements/code/fence";
import { useHighlight } from "@/components/ai-elements/code/use-highlight";
import { EmptyState } from "@/components/empty-state";
import { FileTypeIcon } from "@/components/file-type-icon";
import { ListSkeleton } from "@/components/skeletons";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useNow } from "@/features/agent/hooks/use-now";
import { shortRelativeTime } from "@/features/agent/lib/relative-time";
import { useRemote } from "@/features/database/hooks/use-remote";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";
import { useFiles } from "@/features/projects/hooks/use-files";
import { settingsPlace } from "@/features/settings/lib/settings-place";
import { openSettings } from "@/features/settings/store/use-settings-dialog";
import { formatCount, plural } from "@/lib/format";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { searchMeaning, type MeaningResult } from "../lib/client";
import { groupByFile, splitByCloseness } from "../lib/results";
import {
  isWorking,
  placeToFix,
  progressOf,
  type IndexStatus,
} from "../lib/status";
import { CodeIndexDialog } from "./code-index-dialog";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

const ResultRow = ({
  result,
  onOpen,
}: {
  result: MeaningResult;
  onOpen: () => void;
}) => {
  const { path, startLine, lines } = result;
  const code = lines.join("\n");
  const language = useMemo(() => detectLanguage({ path, code }), [path, code]);
  const coloured = useHighlight(code, language);
  return (
    <li>
      <button
        type="button"
        data-search-row
        onClick={onOpen}
        title={`${path}:${startLine}`}
        aria-label={`${path}, line ${startLine}`}
        className="hover:bg-muted flex w-full min-w-0 items-start gap-2 py-1.5 pr-3 pl-3 text-left font-mono leading-[1.5] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:min-h-10"
      >
        <span className="text-faint-foreground w-7 shrink-0 text-right text-[11px] leading-[17.25px] tabular-nums">
          {startLine}
        </span>
        <span className="text-foreground/85 block min-w-0 flex-1 overflow-hidden text-[11.5px]">
          {coloured.map((tokens, index) => (
            <span key={index} className="block truncate whitespace-pre">
              {tokens.some(([text]) => text)
                ? tokens.map(([text, className], at) => (
                    <span key={at} className={className ?? undefined}>
                      {text}
                    </span>
                  ))
                : " "}
            </span>
          ))}
        </span>
      </button>
    </li>
  );
};

/** Results under one row per file, the file with the closest one first. */
const FileList = ({
  label,
  results,
  onOpen,
}: {
  label: string;
  results: MeaningResult[];
  onOpen: (result: MeaningResult) => void;
}) => (
  <ul aria-label={label}>
    {groupByFile(results).map(({ fileId, path, results: found }) => {
      const name = nameOf(path);
      return (
        <li key={fileId} className="pb-1">
          <div
            title={path}
            className="flex h-7 min-w-0 items-center gap-1.5 px-3 text-[13px]"
          >
            <FileTypeIcon fileName={name} className="size-4 shrink-0" />
            <span className="max-w-[60%] shrink-0 truncate">{name}</span>
            <span className="text-muted-foreground min-w-0 flex-1 truncate font-mono text-[11px]">
              {path.slice(0, -name.length - 1)}
            </span>
          </div>
          <ul>
            {found.map((result) => (
              <ResultRow
                key={result.startLine}
                result={result}
                onOpen={() => onOpen(result)}
              />
            ))}
          </ul>
        </li>
      );
    })}
  </ul>
);

/**
 * How many are close, then those, and the weaker ones once someone asks for
 * them. When none is close it says so instead of passing off the nearest.
 */
export const FoundCode = ({
  results,
  branchName,
  onOpen,
  onKeyDown,
}: {
  results: MeaningResult[];
  /** The branch the results are of; none for main. */
  branchName?: string;
  onOpen: (result: MeaningResult) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}) => {
  const weakId = useId();
  const [showWeak, setShowWeak] = useState(false);
  const { close, weak } = useMemo(() => splitByCloseness(results), [results]);
  return (
    <div onKeyDown={onKeyDown}>
      {close.length === 0 ? (
        <EmptyState icon={SearchXIcon} size="inline" className="px-3 pt-2.5">
          <span role="status">
            {results.length === 0 ? "Nothing close to that" : "No good match"}
            {branchName ? ` on ${branchName}` : ""}. Ask it another way, or
            search for a word instead.
          </span>
        </EmptyState>
      ) : (
        <p
          role="status"
          className="text-muted-foreground shrink-0 truncate px-3 pt-2 pb-1 text-[11.5px] tabular-nums"
        >
          {plural(close.length, "result")}, closest first
          {branchName && ` · on ${branchName}`}
        </p>
      )}
      {branchName && (
        <p className="text-muted-foreground px-3 pb-1 text-[11.5px] leading-4">
          Code this branch added or changed isn&apos;t found by meaning. Use
          Text for that.
        </p>
      )}
      {close.length > 0 && (
        <FileList label="Search results" results={close} onOpen={onOpen} />
      )}
      {weak.length > 0 && (
        <button
          type="button"
          data-search-row
          aria-expanded={showWeak}
          aria-controls={showWeak ? weakId : undefined}
          onClick={() => setShowWeak(!showWeak)}
          className="text-muted-foreground hover:bg-muted hover:text-foreground flex h-7 w-full items-center gap-1.5 px-3 text-left text-[12px] tabular-nums outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10"
        >
          <ChevronRightIcon
            aria-hidden
            className={cn("size-3.5 shrink-0", showWeak && "rotate-90")}
          />
          {showWeak ? "Hide" : "Show"} {weak.length}{" "}
          {close.length > 0 ? "weaker" : "weak"}{" "}
          {weak.length === 1 ? "match" : "matches"}
        </button>
      )}
      {showWeak && (
        <div id={weakId}>
          <FileList label="Weaker matches" results={weak} onOpen={onOpen} />
        </div>
      )}
    </div>
  );
};

/** One quiet line about the index, with the way to its settings. */
const IndexLine = ({
  status,
  onManage,
}: {
  status: IndexStatus;
  /** Only for the owner. */
  onManage?: () => void;
}) => {
  const now = useNow();
  const age = shortRelativeTime(status.indexedAt ?? now, now);
  let text = `${plural(status.files, "file")} · updated ${age === "now" ? "just now" : `${age} ago`}`;
  if (status.state === "failed") text = "The last update failed";
  else if (isWorking(status)) text = "Updating the index…";
  return (
    <div className="text-faint-foreground flex h-7 shrink-0 items-center gap-2 border-b pr-1.5 pl-3 text-[11.5px] pointer-coarse:h-10">
      <p
        className={cn(
          "min-w-0 flex-1 truncate tabular-nums",
          status.state === "failed" && "text-destructive",
        )}
        title={status.error ?? undefined}
      >
        {text}
      </p>
      {onManage && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Manage the index"
          title="Manage the index"
          className="text-muted-foreground size-6 shrink-0 pointer-coarse:size-10"
          onClick={onManage}
        >
          <Settings2Icon className="size-3.5 stroke-[1.5]" />
        </Button>
      )}
    </div>
  );
};

/** What the panel says until the index can be searched. */
const NotReady = ({
  status,
  isOwner,
  onManage,
}: {
  status: IndexStatus | null;
  isOwner: boolean;
  onManage: () => void;
}) => {
  if (!status) {
    return (
      <EmptyState
        icon={TextSearchIcon}
        title="Search by meaning"
        action={
          isOwner && (
            <Button
              size="sm"
              className="pointer-coarse:h-10"
              onClick={onManage}
            >
              Set up
            </Button>
          )
        }
      >
        {isOwner
          ? "Ask what the code does, like “where do we handle payments?”. You see what it costs before anything is sent."
          : "It is off for this project. Only the owner can turn it on."}
      </EmptyState>
    );
  }
  const manage = isOwner && (
    <Button
      size="sm"
      variant="outline"
      className="pointer-coarse:h-10"
      onClick={onManage}
    >
      {status.state === "failed" ? "See what to do" : "Details"}
    </Button>
  );
  if (status.state === "failed") {
    return (
      <EmptyState title="Indexing stopped" action={manage}>
        <span role="alert">
          {isOwner
            ? status.error
            : "The project's owner has to look at the index."}
        </span>
      </EmptyState>
    );
  }
  const percent = progressOf(status);
  return (
    <EmptyState
      title="Indexing your code"
      action={
        <div className="flex w-56 max-w-full flex-col items-center gap-3">
          {percent !== null && (
            <Progress
              value={percent}
              aria-label="Indexing progress"
              className="bg-muted [&>[data-slot=progress-indicator]]:bg-foreground h-1.5"
            />
          )}
          {manage}
        </div>
      }
    >
      <span className="tabular-nums">
        {status.total
          ? `${formatCount(status.files)} of ${plural(status.total, "file")}`
          : plural(status.files, "file")}
        . {status.waiting ?? "You can keep working."}
      </span>
    </EmptyState>
  );
};

export interface Question {
  /** It isn't asked again by itself in another project. */
  projectId: Id<"projects">;
  text: string;
  /** Goes up each time someone presses Enter, so the same one can be asked again. */
  nonce: number;
}

/** The body of the search panel in its "By meaning" mode. */
export const MeaningResults = ({
  projectId,
  branch,
  question,
  onOpen,
  onKeyDown,
}: {
  projectId: Id<"projects">;
  /** The open branch the editor shows; undefined while that isn't known. */
  branch: { id: Id<"branches">; name: string } | null | undefined;
  question: Question | null;
  onOpen: (result: MeaningResult) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}) => {
  const status = useQuery(api.codeIndex.status, { projectId });
  const { isOwner } = useProjectAccess(projectId);
  const [managing, setManaging] = useState(false);
  const branchId = branch?.id;
  const ready = status?.searchable && branch !== undefined;
  const search = useRemote(
    ready && question ? `${status.id}:${question.nonce}` : null,
    `${projectId}:${branchId ?? "main"}`,
    (signal) =>
      searchMeaning(
        { projectId, question: question?.text ?? "", branchId },
        signal,
      ),
  );
  const { data, error, loading } = search;
  // A file deleted since is no longer a result; its row would open nothing.
  const files = useFiles(projectId);
  const results = useMemo(() => {
    if (!data || !files) return data;
    const ids = new Set(files.map((file) => file._id));
    return data.filter((result) => ids.has(result.fileId));
  }, [data, files]);

  let body: ReactNode;
  if (status === undefined) {
    body = <ListSkeleton rows={6} meta className="px-3 py-1" label="Loading" />;
  } else if (!status?.searchable) {
    body = (
      <NotReady
        status={status}
        isOwner={isOwner}
        onManage={() => setManaging(true)}
      />
    );
  } else if (!question) {
    body = (
      <p className="text-muted-foreground p-3 text-[13px] leading-5">
        Ask what the code does, like “where do we handle payments?”, and press
        Enter.
      </p>
    );
  } else if (error) {
    const place = placeToFix(error);
    // The index's settings are its owner's.
    const fix = place === "index" && !isOwner ? null : place;
    body = (
      <EmptyState
        action={
          <div className="flex flex-wrap justify-center gap-2">
            {fix && (
              <Button
                size="sm"
                variant="outline"
                className="pointer-coarse:h-10"
                onClick={() =>
                  fix === "index"
                    ? setManaging(true)
                    : openSettings(fix, settingsPlace(error)?.page)
                }
              >
                {fix === "index" ? "Index settings" : "Open Settings"}
              </Button>
            )}
            <Button
              size="sm"
              variant={fix ? "ghost" : "outline"}
              className="pointer-coarse:h-10"
              onClick={search.reload}
            >
              Try again
            </Button>
          </div>
        }
      >
        <span role="alert">{error}</span>
      </EmptyState>
    );
  } else if (!results) {
    body = (
      <ListSkeleton rows={6} meta className="px-3 py-1" label="Searching" />
    );
  } else {
    body = (
      <FoundCode
        // Another question starts with its weaker matches folded.
        key={question.nonce}
        results={results}
        branchName={branch?.name}
        onOpen={onOpen}
        onKeyDown={onKeyDown}
      />
    );
  }

  return (
    <>
      {status?.searchable && (
        <IndexLine
          status={status}
          onManage={isOwner ? () => setManaging(true) : undefined}
        />
      )}
      <div
        aria-busy={loading}
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-auto pb-6 transition-opacity duration-(--duration-fast)",
          loading && results && "opacity-60",
        )}
      >
        {body}
      </div>
      <CodeIndexDialog
        projectId={projectId}
        open={managing}
        onOpenChange={setManaging}
      />
    </>
  );
};
