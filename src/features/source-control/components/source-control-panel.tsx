"use client";

import { useMutation, useQuery } from "convex/react";
import {
  ArrowDownToLineIcon,
  CheckIcon,
  CircleAlertIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  MoreHorizontalIcon,
  RefreshCwIcon,
  UnlinkIcon,
  XIcon,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { FaGithub } from "react-icons/fa";
import { toast } from "sonner";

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
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/empty-state";
import { ErrorState } from "@/components/error-state";
import { ListSkeleton } from "@/components/skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { toastError } from "@/features/settings/lib/toast-error";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useGitRequest } from "../hooks/use-git-request";
import { useGitStatus, type ConnectedGitStatus } from "../hooks/use-git-status";
import { errorMessage, postGit } from "../lib/client";
import { isStagedWhole, splitChanges, type StagedState } from "../lib/staging";
import type { CommitSummary, GitChange } from "../lib/types";
import { useCommitDraft, useCommitDrafts } from "../store/use-commit-drafts";
import { beginSync, endSync } from "../store/use-started-syncs";
import { BranchPicker } from "./branch-picker";
import { ChangeDiffDialog, type MergedChange } from "./change-diff-dialog";
import { ChangesSection } from "./changes-list";
import { CommitBox } from "./commit-box";
import { CommitHistory } from "./commit-history";
import { ConnectRepositoryDialog } from "./connect-repository-dialog";

const PanelSkeleton = () => (
  <div className="flex flex-col gap-3 p-3" aria-busy="true">
    <Skeleton className="h-16 w-full" />
    <ListSkeleton rows={4} icon label="Loading source control" />
  </div>
);

const PanelHeader = ({ children }: { children?: ReactNode }) => (
  <header className="flex h-10 shrink-0 items-center gap-1 border-b pr-1.5 pl-3">
    <h2 className="label-micro min-w-0 flex-1 truncate">Source control</h2>
    {children}
  </header>
);

const NotConnected = ({ projectId }: { projectId: Id<"projects"> }) => {
  const project = useQuery(api.projects.getById, { id: projectId });
  const [open, setOpen] = useState(false);
  return (
    <>
      <EmptyState
        media={<FaGithub />}
        title="Connect a GitHub repository"
        className="flex-none"
        action={
          <Button
            type="button"
            size="sm"
            disabled={!project}
            onClick={() => setOpen(true)}
          >
            Connect repository
          </Button>
        }
      >
        Commit, push and pull this project with GitHub, right here.
      </EmptyState>
      {project && (
        <ConnectRepositoryDialog
          projectId={projectId}
          projectName={project.name}
          open={open}
          onOpenChange={setOpen}
        />
      )}
    </>
  );
};

const SyncBanner = ({
  projectId,
  status,
  onRetryPull,
}: {
  projectId: Id<"projects">;
  status: ConnectedGitStatus;
  /** Pulls again after a failed pull. */
  onRetryPull: () => void;
}) => {
  const dismiss = useMutation(api.git.dismissSyncError);
  const { sync, branch } = status;
  if (!sync) return null;
  if (sync.state === "running") {
    return (
      <p
        aria-live="polite"
        className="text-muted-foreground flex items-center gap-2 border-b px-3 py-2 text-xs"
      >
        <Spinner className="size-3.5" />
        {sync.operation === "push"
          ? `Pushing to ${branch}…`
          : `Pulling from ${branch}…`}
      </p>
    );
  }
  return (
    <div
      role="alert"
      className="flex items-start gap-2 border-b px-3 py-2 text-xs"
    >
      <CircleAlertIcon
        aria-hidden
        className="text-destructive mt-0.5 size-3.5 shrink-0 stroke-[1.5]"
      />
      <p className="min-w-0 flex-1">
        <span className="font-medium">
          {sync.operation === "push" ? "Push failed" : "Pull failed"}
        </span>
        {sync.error && (
          <span className="text-muted-foreground"> · {sync.error}</span>
        )}
      </p>
      {sync.operation === "pull" && (
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="-my-0.5 pointer-coarse:-my-2.5 pointer-coarse:h-10"
          onClick={onRetryPull}
        >
          Retry
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="pointer-coarse:-my-2.5 pointer-coarse:size-10"
        aria-label="Dismiss"
        onClick={() =>
          void dismiss({ projectId }).catch((error: unknown) =>
            toast.error(errorMessage(error)),
          )
        }
      >
        <XIcon />
      </Button>
    </div>
  );
};

/** Files the last pull or first push left out, until the user has read it. */
const PullNote = ({
  projectId,
  note,
}: {
  projectId: Id<"projects">;
  note: string;
}) => {
  const dismiss = useMutation(api.git.dismissNote);
  return (
    <div
      role="status"
      className="flex items-start gap-2 border-b px-3 py-2 text-xs"
    >
      <CircleAlertIcon
        aria-hidden
        className="text-warning mt-0.5 size-3.5 shrink-0 stroke-[1.5]"
      />
      <p className="min-w-0 flex-1">
        <span className="font-medium">Some files were left out</span>
        <span className="text-muted-foreground"> · {note}</span>
      </p>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="pointer-coarse:-my-2.5 pointer-coarse:size-10"
        aria-label="Dismiss"
        onClick={() =>
          void dismiss({ projectId }).catch((error: unknown) =>
            toast.error(errorMessage(error)),
          )
        }
      >
        <XIcon />
      </Button>
    </div>
  );
};

const NO_PARTS: StagedState[] = [];
const NO_PATHS: string[] = [];

/** Files whose staged part no longer fits, since GitHub has another version. */
const OutdatedNote = ({
  paths,
  onDismiss,
}: {
  paths: string[];
  onDismiss: () => void;
}) => (
  <div
    role="status"
    className="flex items-start gap-2 border-b px-3 py-2 text-xs"
  >
    <CircleAlertIcon
      aria-hidden
      className="text-warning mt-0.5 size-3.5 shrink-0 stroke-[1.5]"
    />
    <p className="min-w-0 flex-1 break-words">
      <span className="font-medium">Stage these again</span>
      <span className="text-muted-foreground">
        {" "}
        · {paths.join(", ")} changed on GitHub since you staged part of{" "}
        {paths.length === 1 ? "it" : "them"}. Your files are as they were.
      </span>
    </p>
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      className="pointer-coarse:-my-2.5 pointer-coarse:size-10"
      aria-label="Dismiss"
      onClick={onDismiss}
    >
      <XIcon />
    </Button>
  </div>
);

const ConnectedPanel = ({
  projectId,
  status,
}: {
  projectId: Id<"projects">;
  status: ConnectedGitStatus;
}) => {
  const { owner, repo, branch, headSha, changes, sync, note } = status;
  const { lastSyncedAt } = status;
  const repoUrl = `https://github.com/${owner}/${repo}`;
  const busy = sync?.state === "running";

  /**
   * Paths the user staged here since the last sync. Only files that can hold
   * secrets need it; what was unstaged is kept with the project (`held`).
   */
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const { message, aiWritten } = useCommitDraft(projectId);
  const { write, send, settle } = useCommitDrafts.getState();
  const [generating, setGenerating] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState<{
    paths: string[];
    /** Files staged in part keep what's staged. */
    keepStaged: boolean;
  } | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const keepMine = useMutation(api.git.keepMine);
  const resolveMerged = useMutation(api.git.resolveMerged);
  const disconnect = useMutation(api.git.disconnect);
  const clearStaged = useMutation(api.git.clearStaged);
  const discardUnstaged = useMutation(api.git.discardUnstaged);
  const loadedParts = useQuery(api.git.staged, { projectId });
  const parts = loadedParts ?? NO_PARTS;
  const loadedHeld = useQuery(api.git.held, { projectId });
  const held = useMemo(() => new Set(loadedHeld ?? NO_PATHS), [loadedHeld]);
  /** Until both are known, a file left out could show as staged. */
  const loaded = loadedParts !== undefined && loadedHeld !== undefined;
  const setStaged = useMutation(api.git.setStaged).withOptimisticUpdate(
    (store, args) => {
      const paths = new Set(args.paths);
      const current = store.getQuery(api.git.held, { projectId });
      if (current) {
        const others = current.filter((path) => !paths.has(path));
        store.setQuery(
          api.git.held,
          { projectId },
          args.staged ? others : [...others, ...paths],
        );
      }
      const staged = store.getQuery(api.git.staged, { projectId });
      if (staged) {
        store.setQuery(
          api.git.staged,
          { projectId },
          staged.filter((part) => !paths.has(part.path)),
        );
      }
    },
  );

  const history = useGitRequest<{
    commits: CommitSummary[];
    behind: number | null;
  }>("commits", { projectId, branch, head: headSha ?? "" });

  // Also once at the start: the push may have ended while this was closed.
  const wasRunning = useRef(true);
  useEffect(() => {
    if (sync?.state === "running") {
      wasRunning.current = true;
    } else if (wasRunning.current) {
      wasRunning.current = false;
      settle(projectId, sync?.operation === "push");
    }
  }, [sync, projectId, settle]);

  // Forget choices for paths that are no longer changes (after a commit,
  // discard or pull), so a file that changes again later starts afresh.
  const [seenChanges, setSeenChanges] = useState(changes);
  if (seenChanges !== changes) {
    setSeenChanges(changes);
    const live = new Set(changes.map((change) => change.path));
    const kept = [...chosen].filter((path) => live.has(path));
    if (kept.length !== chosen.size) setChosen(new Set(kept));
  }

  // A file that can hold secrets is asked about again after every sync.
  const [seenSyncedAt, setSeenSyncedAt] = useState(lastSyncedAt);
  if (seenSyncedAt !== lastSyncedAt) {
    setSeenSyncedAt(lastSyncedAt);
    setChosen(new Set());
  }

  const stagedWhole = useCallback(
    (change: GitChange) => isStagedWhole(change.path, held, chosen),
    [held, chosen],
  );
  const { staged, pending, partial } = useMemo(
    () => splitChanges(changes, parts, stagedWhole),
    [changes, parts, stagedWhole],
  );
  const viewed =
    staged.find((change) => change.path === viewing) ??
    pending.find((change) => change.path === viewing) ??
    null;
  const changedCount = new Set(
    [...staged, ...pending].map((change) => change.path),
  ).size;
  const outdated = parts.filter((part) => part.stale).map((part) => part.path);
  const behind = history.data?.behind;

  /** Drops what was staged in part of files that were discarded. */
  const forgetParts = (paths: string[]) => {
    const inParts = new Set(parts.map((part) => part.path));
    const found = paths.filter((path) => inParts.has(path));
    if (found.length === 0) return;
    void clearStaged({ projectId, paths: found }).catch((error: unknown) =>
      toast.error(getMutationErrorMessage(error, "Couldn't update staging.")),
    );
  };

  /** Stages or unstages whole files, dropping what was staged in part. */
  const toggleStaged = (paths: string[], stage: boolean) => {
    setChosen((current) => {
      const next = new Set(current);
      for (const path of paths) {
        if (stage) next.add(path);
        else next.delete(path);
      }
      return next;
    });
    void setStaged({ projectId, paths, staged: stage }).catch(
      (error: unknown) =>
        toast.error(getMutationErrorMessage(error, "Couldn't update staging.")),
    );
  };

  const generate = async () => {
    setGenerating(true);
    try {
      const result = await postGit<{ message: string }>("message", {
        projectId,
        paths: staged.map((change) => change.path),
      });
      write(projectId, result.message, true);
    } catch (error) {
      toastError(errorMessage(error));
    } finally {
      setGenerating(false);
    }
  };

  /** Asks for a push or pull; `SyncNotifier` says how it goes and ends. */
  const requestSync = async (
    operation: "push" | "pull",
    body: Record<string, unknown> = {},
  ) => {
    const syncId = beginSync({
      projectId,
      operation,
      owner,
      repo,
      branch,
      files: staged.length,
      headSha: headSha ?? null,
    });
    try {
      await postGit(operation, { ...body, projectId, syncId });
      return true;
    } catch (error) {
      // It can have been told already, by what the project says of it.
      if (endSync(syncId)) toast.error(errorMessage(error), { id: syncId });
      return false;
    }
  };

  const commit = async () => {
    setCommitting(true);
    // Before the request: a push can fail sooner than its answer arrives.
    send(projectId);
    const accepted = await requestSync("push", {
      message: message.trim(),
      paths: staged.map((change) => change.path),
    });
    if (!accepted) settle(projectId, true);
    setCommitting(false);
  };

  const pull = async () => {
    setPulling(true);
    await requestSync("pull");
    setPulling(false);
  };

  const discard = async (paths: string[], keepStaged = false) => {
    setDiscarding(null);
    const partly = keepStaged ? paths.filter((path) => partial.has(path)) : [];
    const whole = paths.filter((path) => !partly.includes(path));
    try {
      for (const path of partly) await discardUnstaged({ projectId, path });
      if (whole.length > 0) {
        await postGit("discard", { projectId, paths: whole });
        forgetParts(whole);
      }
      setViewing(null);
      toast.success(
        paths.length === 1
          ? "Change discarded"
          : `${paths.length} changes discarded`,
      );
    } catch (error) {
      toast.error(getMutationErrorMessage(error, errorMessage(error)));
    }
  };

  /** Whether every file to discard only loses its unstaged edits. */
  const onlyUnstaged = Boolean(
    discarding?.keepStaged &&
    discarding.paths.every((path) => partial.has(path)),
  );

  const resolveKeepMine = (change: GitChange) => {
    setViewing(null);
    void keepMine({ projectId, path: change.path }).catch((error: unknown) =>
      toast.error(errorMessage(error)),
    );
  };

  const saveMerged = (file: MergedChange) => {
    void resolveMerged({ projectId, ...file })
      .then(() => {
        setViewing(null);
        toast.success(`Merged ${file.path}`);
      })
      .catch((error: unknown) =>
        toast.error(
          getMutationErrorMessage(error, "Couldn't save the merged file."),
        ),
      );
  };

  return (
    <>
      <PanelHeader>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="px-1.5"
              aria-label={
                behind ? `Pull ${behind} incoming commits` : "Pull from GitHub"
              }
              disabled={busy || pulling}
              onClick={() => void pull()}
            >
              {pulling ? (
                <Spinner className="size-3.5" />
              ) : (
                <ArrowDownToLineIcon />
              )}
              {behind ? (
                <span className="font-mono tabular-nums">{behind}</span>
              ) : null}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {behind ? `Pull ${behind} incoming commits` : "Pull"}
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Refresh commits"
              onClick={history.refresh}
            >
              <RefreshCwIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Refresh commits</TooltipContent>
        </Tooltip>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="More source control actions"
            >
              <MoreHorizontalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild>
              <a href={repoUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLinkIcon />
                Open on GitHub
              </a>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={busy}
              onSelect={() => setConfirmDisconnect(true)}
            >
              <UnlinkIcon />
              Disconnect repository
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </PanelHeader>

      <div
        data-source-control={projectId}
        className="flex h-9 shrink-0 items-center gap-1 border-b px-2 pointer-coarse:h-11"
      >
        <a
          href={repoUrl}
          target="_blank"
          rel="noopener noreferrer"
          title={`${owner}/${repo}`}
          className="text-muted-foreground hover:text-foreground focus-visible:outline-ring flex min-w-0 items-center gap-1.5 rounded-sm px-1 font-mono text-xs focus-visible:outline-2 pointer-coarse:h-10"
        >
          <FaGithub aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">
            {owner}/{repo}
          </span>
        </a>
        <span aria-hidden className="text-muted-foreground">
          /
        </span>
        <BranchPicker
          projectId={projectId}
          owner={owner}
          repo={repo}
          branch={branch}
          headSha={headSha ?? null}
          changedCount={changedCount}
          busy={busy}
        />
      </div>

      <SyncBanner
        projectId={projectId}
        status={status}
        onRetryPull={() => void pull()}
      />
      {note && !sync && <PullNote projectId={projectId} note={note} />}
      {outdated.length > 0 && !sync && (
        <OutdatedNote
          paths={outdated}
          onDismiss={() => toggleStaged(outdated, false)}
        />
      )}

      <CommitBox
        message={message}
        aiWritten={aiWritten}
        onMessageChange={(value) => write(projectId, value)}
        branch={branch}
        stagedCount={loaded ? staged.length : 0}
        conflict={staged.find((change) => change.conflict)?.path}
        generating={generating}
        committing={committing}
        busy={busy}
        onGenerate={() => void generate()}
        onCommit={() => void commit()}
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        {!loaded ? (
          <ListSkeleton />
        ) : changedCount === 0 ? (
          <EmptyState icon={CheckIcon} size="inline" className="px-3 py-3">
            No changes since the last sync.
          </EmptyState>
        ) : (
          <div className="py-1">
            <ChangesSection
              title="Staged changes"
              changes={staged}
              staged
              partial={partial}
              busy={busy}
              onOpen={(change) => setViewing(change.path)}
              onToggleStaged={(paths) => toggleStaged(paths, false)}
              onDiscard={(paths) => setDiscarding({ paths, keepStaged: false })}
            />
            <ChangesSection
              title="Changes"
              changes={pending}
              staged={false}
              partial={partial}
              busy={busy}
              onOpen={(change) => setViewing(change.path)}
              onToggleStaged={(paths) => toggleStaged(paths, true)}
              onDiscard={(paths) => setDiscarding({ paths, keepStaged: true })}
            />
          </div>
        )}
        <CommitHistory
          projectId={projectId}
          commits={history.data?.commits}
          error={history.error}
          headSha={headSha}
          onRetry={history.refresh}
        />
      </div>

      <ChangeDiffDialog
        projectId={projectId}
        change={viewed}
        stagedWhole={viewed ? stagedWhole(viewed) : false}
        busy={busy}
        onOpenChange={(open) => !open && setViewing(null)}
        onDiscard={(change) =>
          change.conflict
            ? void discard([change.path])
            : setDiscarding({ paths: [change.path], keepStaged: false })
        }
        onKeepMine={resolveKeepMine}
        onSaveMerged={saveMerged}
      />

      <AlertDialog
        open={discarding !== null}
        onOpenChange={(open) => !open && setDiscarding(null)}
      >
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {discarding?.paths.length === 1
                ? `Discard ${onlyUnstaged ? "unstaged " : ""}changes to ${discarding.paths[0].split("/").pop()}?`
                : `Discard ${discarding?.paths.length ?? 0} changes?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {onlyUnstaged
                ? "Files go back to what you staged, and that stays staged."
                : discarding?.keepStaged &&
                    discarding.paths.some((path) => partial.has(path))
                  ? "Files go back to the version from the last sync, or to what you staged where only part is staged. Added files are deleted."
                  : "Files go back to the version from the last sync; added files are deleted."}{" "}
              Earlier text stays in each file&apos;s history.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/88"
              onClick={() =>
                discarding &&
                void discard(discarding.paths, discarding.keepStaged)
              }
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmDisconnect} onOpenChange={setConfirmDisconnect}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>
              Disconnect {owner}/{repo}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Your files stay as they are. Unpushed changes are no longer
              tracked, and nothing changes on GitHub.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                void disconnect({ projectId }).catch((error: unknown) =>
                  toast.error(errorMessage(error)),
                )
              }
            >
              Disconnect
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

/** VS Code-style Source Control for a project synced with a GitHub repository. */
export const SourceControlPanel = ({
  projectId,
}: {
  projectId: Id<"projects">;
}) => {
  const status = useGitStatus(projectId);
  let body: ReactNode;
  if (status === undefined) {
    body = (
      <>
        <PanelHeader />
        <PanelSkeleton />
      </>
    );
  } else if (status.connected) {
    body = <ConnectedPanel projectId={projectId} status={status} />;
  } else if ("ownerOnly" in status) {
    body = (
      <>
        <PanelHeader />
        <EmptyState icon={GitBranchIcon} title="GitHub is up to the owner">
          Only the owner of this project can link a repository, push and pull.
        </EmptyState>
      </>
    );
  } else if ("loadError" in status) {
    body = (
      <>
        <PanelHeader />
        <ErrorState title="Couldn't load changes" onRetry={status.retry}>
          Check your connection and try again.
        </ErrorState>
      </>
    );
  } else {
    body = (
      <>
        <PanelHeader />
        <NotConnected projectId={projectId} />
      </>
    );
  }
  return (
    <section
      aria-label="Source control"
      className="bg-sidebar flex h-full min-h-0 w-full flex-col"
    >
      {body}
    </section>
  );
};
