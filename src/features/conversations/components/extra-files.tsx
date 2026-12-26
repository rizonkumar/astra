"use client";

import { useQuery } from "convex/react";
import { FolderPlusIcon, XIcon } from "lucide-react";
import { useId, useMemo } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { useDebouncedValue } from "@/features/workbench/hooks/use-debounced-value";
import { formatBytes, plural } from "@/lib/format";
import { toastUndo } from "@/lib/undo-toast";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { MAX_ATTACHMENTS } from "../../../../convex/lib/attachments";
import { MAX_CONTEXT_PATHS } from "../constants";
import { useAddExtras } from "../hooks/use-add-extras";
import {
  countFiles,
  describeExtras,
  folderLabel,
  isReadable,
  planExtras,
  readFolder,
} from "../lib/extra-files";
import { useDraftStore } from "../store/use-draft-store";
import {
  dropExtras,
  offerExtras,
  patchOffer,
  useExtraFiles,
  type ExtraOffer,
} from "../store/use-extra-files";

interface ExtraFilesProps {
  projectId: Id<"projects">;
  /** The draft the files were meant for. */
  draft: string;
  threadId: Id<"conversations"> | null;
  /** Context places the message uses besides the draft's own paths. */
  reserved?: number;
  /** The thread works, or will work, on a branch of its own. */
  onBranch: boolean;
  /** The offer is gone, and what had focus with it. */
  onDone: () => void;
}

/**
 * Files a message had no room for: one quiet step adds them to the project
 * and mentions them in the message. Says what it does before it does it.
 */
export const ExtraFiles = (props: ExtraFilesProps) => {
  const offer = useExtraFiles((store) => store.offers[props.draft]);
  let status = "";
  if (offer?.adding) {
    status = `Adding ${countFiles(offer.adding.total)} to the project`;
  } else if (offer) {
    status = `${countFiles(offer.files.length)} more than this message takes. You can add them to the project.`;
  }
  return (
    <>
      <span role="status" className="sr-only">
        {status}
      </span>
      {offer && <Offer key={offer.id} {...props} offer={offer} />}
    </>
  );
};

const problemOf = (
  target: { blocked: string | null } | null | undefined,
  onBranch: boolean,
) => {
  if (target === null) return "You can't add files to this project.";
  if (!target?.blocked) return null;
  return onBranch
    ? `"${target.blocked}" is a file, or was deleted on this thread's branch. Pick another folder.`
    : `"${target.blocked}" is a file. Pick another folder.`;
};

const Offer = ({
  projectId,
  draft,
  threadId,
  reserved = 0,
  onBranch,
  onDone,
  offer,
}: ExtraFilesProps & { offer: ExtraOffer }) => {
  const { files, adding } = offer;
  const titleId = useId();
  const folderId = useId();
  const noteId = useId();
  const add = useAddExtras(projectId);
  const used = useDraftStore((store) => store.drafts[draft]?.paths.length ?? 0);

  const typed = useMemo(() => readFolder(offer.folder), [offer.folder]);
  const folder = useDebouncedValue(typed.path, 250);
  const settled = folder === typed.path;
  const target = useQuery(
    api.files.addTarget,
    typed.problem || !settled
      ? "skip"
      : { projectId, folder, conversationId: threadId ?? undefined },
  );
  const problem = typed.problem ?? problemOf(target, onBranch);
  const path = target?.path ?? typed.path;
  const plan = useMemo(
    () => planExtras(files, path, target?.taken ?? []),
    [files, path, target],
  );
  const planned = new Map(plan.adds.map((file) => [file.id, file]));
  const canAdd = !adding && !problem && Boolean(target) && plan.adds.length > 0;

  const start = () => {
    if (!canAdd) return;
    onDone();
    void add(offer, plan.adds, path, reserved);
  };
  const dismiss = () => {
    dropExtras(draft);
    onDone();
    toastUndo(`Left out ${plural(files.length, "file")}`, () =>
      offerExtras(draft, files, offer.folder),
    );
  };
  const remove = (id: string) => {
    patchOffer(offer.id, (now) => ({
      ...now,
      files: now.files.filter((file) => file.id !== id),
    }));
    onDone();
  };

  let note: string;
  if (problem) note = problem;
  else if (!target) note = "Checking the folder…";
  else if (plan.adds.length === 0) note = "None of these can be added.";
  else {
    note = describeExtras({
      count: plan.adds.length,
      folder: path,
      isNew: !target.exists,
      room: MAX_CONTEXT_PATHS - reserved - used,
      unreadable: files.filter(
        ({ id, file }) => planned.has(id) && !isReadable(file),
      ).length,
      onBranch,
    });
  }

  return (
    <div
      role="group"
      aria-labelledby={titleId}
      className="bg-muted/40 mx-2 mt-2 flex min-w-0 flex-col gap-2 rounded-lg p-2.5 text-[12px]"
    >
      <div className="flex items-start gap-2 pointer-coarse:items-center">
        <FolderPlusIcon
          aria-hidden
          className="text-muted-foreground mt-0.5 size-3.5 shrink-0 stroke-[1.5] pointer-coarse:mt-0"
        />
        <p id={titleId} className="min-w-0 flex-1 leading-relaxed font-medium">
          {adding
            ? `Adding ${Math.min(adding.done + 1, adding.total)} of ${adding.total}…`
            : `${countFiles(files.length)} more than the ${MAX_ATTACHMENTS} a message takes`}
        </p>
        {!adding && (
          <button
            type="button"
            onClick={dismiss}
            aria-label="Leave these files out"
            title="Leave these files out"
            className="text-faint-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring flex size-5 shrink-0 items-center justify-center rounded-sm transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:size-10"
          >
            <XIcon aria-hidden className="size-3" />
          </button>
        )}
      </div>

      {files.length > 0 && (
        <ul
          aria-label="Files that don't fit"
          className="flex max-h-32 flex-col overflow-y-auto"
        >
          {files.map(({ id, file, failed }) => {
            const place = planned.get(id);
            const name = file.name || "Unnamed file";
            const why = plan.refused.get(id) ?? failed;
            return (
              <li
                key={id}
                className="flex min-h-6 items-center gap-2 pointer-coarse:min-h-10"
              >
                <span
                  title={place?.renamed ? `${name} → ${place.name}` : name}
                  className={cn(
                    "min-w-0 flex-1 truncate",
                    plan.refused.has(id) && "text-muted-foreground",
                  )}
                >
                  {name}
                  {place?.renamed && (
                    <span className="text-muted-foreground">
                      <span aria-hidden> → </span>
                      <span className="sr-only">, added as </span>
                      {place.name}
                    </span>
                  )}
                </span>
                <span
                  title={why}
                  className={cn(
                    "max-w-[55%] truncate text-[11px] tabular-nums",
                    why ? "text-muted-foreground" : "text-faint-foreground",
                  )}
                >
                  {why ?? formatBytes(file.size)}
                </span>
                {!adding && (
                  <button
                    type="button"
                    onClick={() => remove(id)}
                    title="Leave out"
                    aria-label={`Leave out ${name}`}
                    className="text-faint-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring flex size-5 shrink-0 items-center justify-center rounded-sm transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-1 pointer-coarse:size-10"
                  >
                    <XIcon aria-hidden className="size-3" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {adding ? (
        <div className="flex items-center gap-3">
          <Progress
            aria-label={`Adding files to ${folderLabel(path)}`}
            value={(adding.done / adding.total) * 100}
            className="h-1 flex-1"
          />
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={adding.stopped}
            onClick={() => {
              patchOffer(offer.id, (now) => ({
                ...now,
                adding: now.adding && { ...now.adding, stopped: true },
              }));
              onDone();
            }}
            className="pointer-coarse:h-10"
          >
            {adding.stopped ? "Stopping…" : "Stop"}
          </Button>
        </div>
      ) : (
        <>
          <p
            id={noteId}
            className="text-muted-foreground leading-relaxed break-words"
          >
            {note}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={folderId} className="text-muted-foreground">
              Folder
            </label>
            <Input
              id={folderId}
              value={offer.folder}
              placeholder="Top level"
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              maxLength={300}
              aria-invalid={problem ? true : undefined}
              aria-describedby={noteId}
              onChange={(event) => {
                const { value } = event.target;
                patchOffer(offer.id, (now) => ({ ...now, folder: value }));
              }}
              onKeyDown={(event) => {
                if (isComposingKey(event.nativeEvent)) return;
                // Enter would send the message, Escape close its editor.
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.stopPropagation();
                  start();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  onDone();
                }
              }}
              className="h-7 w-0 min-w-32 flex-1"
            />
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={!canAdd}
              onClick={start}
              className="h-7 pointer-coarse:h-10"
            >
              Add to project
            </Button>
          </div>
        </>
      )}
    </div>
  );
};
