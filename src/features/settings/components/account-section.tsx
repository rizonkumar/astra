"use client";

import { useUser } from "@clerk/nextjs";
import { useConvex } from "convex/react";
import { ArchiveRestoreIcon, DownloadIcon, Trash2Icon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { DEV_USER } from "@/features/auth/lib/dev-auth-shared";
import { isDevAuthEnabled } from "@/features/auth/lib/public-env";

import { RecentlyDeletedDialog } from "@/features/trash/components/recently-deleted";
import { plural } from "@/lib/format";
import { DASHBOARD_HREF } from "@/lib/routes";

import { api } from "../../../../convex/_generated/api";
import { TRASH_DAYS } from "../../../../convex/lib/trashLimits";
import { exportAllProjects } from "../lib/export-projects";
import { useSettingsDialog } from "../store/use-settings-dialog";
import { DeleteAccountRow } from "./delete-account-row";
import { SettingsGroup, SettingsRow } from "./settings-row";
import { StorageGroup } from "./storage-group";

interface Person {
  name: string;
  email: string;
  initials: string;
  imageUrl?: string;
  note: string;
}

const Profile = ({ person }: { person: Person | null }) => (
  <SettingsGroup title="Profile">
    <div className="flex min-h-14 items-center gap-3 px-4 py-3">
      <Avatar className="size-9">
        {person?.imageUrl ? <AvatarImage src={person.imageUrl} alt="" /> : null}
        <AvatarFallback className="text-xs font-semibold">
          {person?.initials ?? "…"}
        </AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[13px] font-medium">
          {person?.name ?? "Loading…"}
        </span>
        <span className="text-muted-foreground truncate text-xs">
          {person?.email}
        </span>
      </div>
      {person ? (
        <span className="text-muted-foreground bg-muted hidden rounded-xs px-1.5 py-0.5 font-mono text-[11px] sm:inline">
          {person.note}
        </span>
      ) : null}
    </div>
  </SettingsGroup>
);

const LocalProfile = () => (
  <Profile
    person={{
      name: DEV_USER.name,
      email: DEV_USER.email,
      initials: DEV_USER.initials,
      note: "Local mode · no account",
    }}
  />
);

const ClerkProfile = () => {
  const { user } = useUser();
  const name = user?.fullName ?? user?.username ?? "Your account";
  return (
    <Profile
      person={
        user
          ? {
              name,
              email: user.primaryEmailAddress?.emailAddress ?? "",
              initials: name.slice(0, 2).toUpperCase(),
              imageUrl: user.imageUrl,
              note: "Signed in",
            }
          : null
      }
    />
  );
};

const ExportRow = () => {
  const convex = useConvex();
  const [progress, setProgress] = useState<string | null>(null);

  const run = async () => {
    setProgress("Preparing…");
    try {
      const { blob, projects, skipped, renamed } = await exportAllProjects(
        convex,
        (done, total) => setProgress(`${done} of ${total}`),
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `flint-projects-${new Date().toISOString().slice(0, 10)}.zip`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      const exported = `Exported ${plural(projects, "project")}`;
      const notes = [
        skipped > 0
          ? `${plural(skipped, "file was", "files were")} skipped`
          : null,
        renamed > 0
          ? `${plural(renamed, "name was", "names were")} changed to avoid clashes`
          : null,
      ].filter((note) => note !== null);
      if (notes.length > 0) {
        toast.warning(`${exported}, but ${notes.join(" and ")}`);
      } else {
        toast.success(exported);
      }
    } catch {
      toast.error("Export failed. Check your connection and try again.");
    } finally {
      setProgress(null);
    }
  };

  return (
    <SettingsRow
      label="Export all projects"
      description="Downloads every project's files as one zip."
    >
      <Button
        variant="outline"
        size="sm"
        onClick={run}
        disabled={progress !== null}
        className="tabular-nums"
      >
        {progress ? (
          <Spinner className="size-3.5" />
        ) : (
          <DownloadIcon className="size-4 stroke-[1.5]" />
        )}
        {progress ?? "Export .zip"}
      </Button>
    </SettingsRow>
  );
};

const RecentlyDeletedRow = () => {
  const [open, setOpen] = useState(false);
  return (
    <SettingsRow
      label="Recently deleted"
      description={`Projects, files and threads deleted in the last ${TRASH_DAYS} days.`}
    >
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <ArchiveRestoreIcon className="size-4 stroke-[1.5]" />
        Show
      </Button>
      <RecentlyDeletedDialog open={open} onOpenChange={setOpen} />
    </SettingsRow>
  );
};

const CONFIRM_WORD = "delete";

const DeleteDataRow = () => {
  const convex = useConvex();
  const router = useRouter();
  const closeSettings = useSettingsDialog((state) => state.setOpen);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmed = typed.trim().toLowerCase() === CONFIRM_WORD;

  const run = async () => {
    setPending(true);
    setError(null);
    let deleted = 0;
    let failed = 0;
    try {
      // Projects of others that the user is in stay.
      const projects = (await convex.query(api.projects.get, {})).filter(
        ({ role }) => role === "owner",
      );
      for (const project of projects) {
        try {
          await convex.mutation(api.trash.deleteProject, { id: project._id });
          deleted++;
        } catch {
          failed++;
        }
      }
      await convex.mutation(api.trash.empty, {});
      if (failed > 0) {
        setError(
          `Deleted ${deleted} of ${plural(projects.length, "project")}. Try again for the rest.`,
        );
        return;
      }
      setOpen(false);
      closeSettings(false);
      router.push(DASHBOARD_HREF);
    } catch {
      setError(
        deleted > 0
          ? `Deleted ${plural(deleted, "project")}, then something went wrong. Try again for the rest.`
          : "Couldn't delete your projects. Check your connection and try again.",
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <SettingsRow
      label="Delete all projects"
      description={
        isDevAuthEnabled
          ? "Wipes every project, file and thread in this local database."
          : "Permanently removes every project, file and thread you own."
      }
    >
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (pending) return;
          setOpen(next);
          if (next) return;
          setTyped("");
          setError(null);
        }}
      >
        <Button
          variant="outline"
          size="sm"
          onClick={() => setOpen(true)}
          className="text-destructive hover:text-destructive"
        >
          <Trash2Icon className="size-4 stroke-[1.5]" />
          Delete projects…
        </Button>
        <AlertDialogContent className="sm:max-w-md">
          <form
            className="contents"
            onSubmit={(event) => {
              event.preventDefault();
              if (confirmed && !pending) void run();
            }}
          >
            <AlertDialogHeader>
              <AlertDialogTitle>Delete all your projects?</AlertDialogTitle>
              <AlertDialogDescription>
                Every project, file and thread goes. This can&apos;t be undone.
                Export first if you want a copy. Type{" "}
                <code className="font-mono">{CONFIRM_WORD}</code> to confirm.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <Input
              autoFocus
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={typed}
              disabled={pending}
              onChange={(event) => setTyped(event.target.value)}
              aria-label={`Type ${CONFIRM_WORD} to confirm`}
              placeholder={CONFIRM_WORD}
              className="font-mono"
            />
            {error && (
              <p role="alert" className="text-destructive text-[13px]">
                {error}
              </p>
            )}
            <AlertDialogFooter>
              <AlertDialogCancel type="button" disabled={pending}>
                Cancel
              </AlertDialogCancel>
              <Button
                type="submit"
                variant="destructive"
                disabled={!confirmed || pending}
              >
                {pending && <Spinner className="size-3.5" />}
                Delete all projects
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsRow>
  );
};

export const AccountSection = () => (
  <div className="flex flex-col gap-6">
    {isDevAuthEnabled ? <LocalProfile /> : <ClerkProfile />}
    <StorageGroup />
    <SettingsGroup title="Your data">
      <ExportRow />
      <RecentlyDeletedRow />
      <DeleteDataRow />
      <DeleteAccountRow />
    </SettingsGroup>
  </div>
);
