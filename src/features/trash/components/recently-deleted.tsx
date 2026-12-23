"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import {
  FileIcon,
  FolderIcon,
  MessageSquareIcon,
  Trash2Icon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty-state";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";
import { getProjectIcon } from "@/features/projects/utils/get-project-icon";

import { api } from "../../../../convex/_generated/api";
import { TRASH_DAYS } from "../../../../convex/lib/trashLimits";

type Trash = FunctionReturnType<typeof api.trash.list>;

const DAY_MS = 24 * 60 * 60_000;

const daysLeft = (deletedAt: number, now: number) => {
  const days = Math.ceil((deletedAt + TRASH_DAYS * DAY_MS - now) / DAY_MS);
  if (days <= 0) return "Going soon";
  return days === 1 ? "1 day left" : `${days} days left`;
};

/** What the confirmation is about: one item, or null for everything. */
interface Confirming {
  name: string | null;
  run: () => Promise<unknown>;
}

const Row = ({
  icon,
  name,
  detail,
  left,
  onRestore,
  onDelete,
}: {
  icon: ReactNode;
  name: string;
  detail?: string;
  left: string;
  onRestore: () => void;
  onDelete: () => void;
}) => (
  <li className="flex items-center gap-3 py-2">
    <span className="bg-muted/70 text-muted-foreground flex size-8 shrink-0 items-center justify-center rounded-sm [&_svg]:size-4 [&_svg]:stroke-[1.5]">
      {icon}
    </span>
    <div className="min-w-0 flex-1">
      <p className="truncate text-[13px] font-medium" title={name}>
        {name}
      </p>
      <p className="text-faint-foreground flex text-xs tabular-nums">
        {detail && (
          <span className="truncate" title={detail}>
            {detail}
          </span>
        )}
        {/* The path gives way first, so the time left can always be read. */}
        <span className="shrink-0 whitespace-pre">
          {detail && " · "}
          {left}
        </span>
      </p>
    </div>
    <Button
      variant="outline"
      size="sm"
      aria-label={`Restore ${name}`}
      onClick={onRestore}
      className="pointer-coarse:h-10"
    >
      Restore
    </Button>
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={`Delete ${name} for good`}
      onClick={onDelete}
      className="text-muted-foreground hover:text-destructive -ml-1.5 pointer-coarse:size-10"
    >
      <Trash2Icon />
    </Button>
  </li>
);

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section aria-label={title}>
    <h3 className="label-micro pb-1">{title}</h3>
    <ul className="divide-y">{children}</ul>
  </section>
);

const Items = ({
  trash,
  confirm,
}: {
  trash: Trash;
  confirm: (confirming: Confirming) => void;
}) => {
  const restoreProject = useMutation(api.trash.restoreProject);
  const restoreThread = useMutation(api.trash.restoreThread);
  const deleteProject = useMutation(api.trash.deleteProject);
  const deleteThread = useMutation(api.trash.deleteThreadForever);
  const restoreFile = useMutation(api.trash.restoreFile);
  const deleteFile = useMutation(api.trash.deleteFileForever);
  const [now] = useState(() => Date.now());

  const restore = (name: string, restoring: Promise<unknown>) =>
    restoring
      .then((result) => {
        // A file whose name was taken comes back under another one.
        const as =
          result && typeof result === "object" && "name" in result
            ? result.name
            : name;
        toast.success(
          as === name ? `Restored ${name}` : `Restored ${name} as ${as}`,
        );
      })
      .catch((error: unknown) =>
        toast.error(getMutationErrorMessage(error, `Couldn't restore ${name}`)),
      );

  return (
    <div className="flex flex-col gap-5">
      {trash.projects.length > 0 && (
        <Group title="Projects">
          {trash.projects.map((project) => (
            <Row
              key={project._id}
              icon={getProjectIcon(project, "text-foreground size-4")}
              name={project.name}
              left={daysLeft(project.deletedAt, now)}
              onRestore={() =>
                void restore(project.name, restoreProject({ id: project._id }))
              }
              onDelete={() =>
                confirm({
                  name: project.name,
                  run: () => deleteProject({ id: project._id }),
                })
              }
            />
          ))}
        </Group>
      )}
      {trash.files.length > 0 && (
        <Group title="Files">
          {trash.files.map((file) => (
            <Row
              key={file._id}
              icon={file.type === "folder" ? <FolderIcon /> : <FileIcon />}
              name={file.name}
              detail={[file.projectName, ...file.path.split("/").slice(0, -1)]
                .filter(Boolean)
                .join("/")}
              left={daysLeft(file.deletedAt, now)}
              onRestore={() =>
                void restore(file.name, restoreFile({ id: file._id }))
              }
              onDelete={() =>
                confirm({
                  name: file.name,
                  run: () => deleteFile({ id: file._id }),
                })
              }
            />
          ))}
        </Group>
      )}
      {trash.threads.length > 0 && (
        <Group title="Threads">
          {trash.threads.map((thread) => (
            <Row
              key={thread._id}
              icon={<MessageSquareIcon />}
              name={thread.title}
              detail={thread.projectName}
              left={daysLeft(thread.deletedAt, now)}
              onRestore={() =>
                void restore(thread.title, restoreThread({ id: thread._id }))
              }
              onDelete={() =>
                confirm({
                  name: thread.title,
                  run: () => deleteThread({ id: thread._id }),
                })
              }
            />
          ))}
        </Group>
      )}
    </div>
  );
};

const countOf = (trash: Trash | undefined) =>
  trash ? trash.projects.length + trash.files.length + trash.threads.length : 0;

/** Deleted projects, files and threads, to restore or remove for good. */
export const RecentlyDeletedDialog = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const trash = useQuery(api.trash.list, open ? {} : "skip");
  const empty = useMutation(api.trash.empty);
  // Stays set while the dialog fades out, so its text doesn't change.
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const confirm = (next: Confirming) => {
    setConfirming(next);
    setConfirmOpen(true);
  };
  const count = countOf(trash);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[min(40rem,85dvh)] flex-col sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Recently deleted</DialogTitle>
            <DialogDescription>
              Kept for {TRASH_DAYS} days, then removed for good.
            </DialogDescription>
          </DialogHeader>
          {trash && count === 0 && (
            <EmptyState icon={Trash2Icon} className="py-8">
              Nothing here. Deleted projects, files and threads show up in this
              list.
            </EmptyState>
          )}
          {trash && count > 0 && (
            <>
              <div className="-mr-3 min-h-0 flex-1 overflow-y-auto pr-3">
                <Items trash={trash} confirm={confirm} />
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground hover:text-destructive -mb-1 -ml-2.5 self-start"
                onClick={() => confirm({ name: null, run: () => empty({}) })}
              >
                Delete all for good
              </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        confirming={confirming}
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
      />
    </>
  );
};

const ConfirmDialog = ({
  confirming,
  open,
  onOpenChange,
}: {
  confirming: Confirming | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {confirming?.name
              ? `Delete ${confirming.name} for good?`
              : "Delete all of these for good?"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            This can&apos;t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() =>
              void confirming
                ?.run()
                .catch(() => toast.error("Couldn't delete that. Try again."))
            }
          >
            Delete for good
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

/** On the dashboard, while there is something to bring back. */
export const RecentlyDeletedButton = () => {
  const trash = useQuery(api.trash.list);
  const [open, setOpen] = useState(false);
  const count = countOf(trash);
  if (count === 0 && !open) return null;
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        className="text-faint-foreground hover:text-foreground -mt-4 -ml-2.5 self-start"
      >
        <Trash2Icon />
        Recently deleted
        <span className="tabular-nums">{count}</span>
      </Button>
      <RecentlyDeletedDialog open={open} onOpenChange={setOpen} />
    </>
  );
};
