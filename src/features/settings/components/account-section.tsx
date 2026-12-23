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

import { api } from "../../../../convex/_generated/api";
import { TRASH_DAYS } from "../../../../convex/lib/trashLimits";
import { exportAllProjects } from "../lib/export-projects";
import { useSettingsDialog } from "../store/use-settings-dialog";
import { DeleteAccountRow } from "./delete-account-row";
import { SettingsGroup, SettingsRow } from "./settings-row";
import { StorageGroup } from "./storage-group";
import { DASHBOARD_HREF } from "@/lib/routes";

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
      const exported = `Exported ${projects} project${projects === 1 ? "" : "s"}`;
      const notes = [
        skipped > 0
          ? `${skipped} file${skipped === 1 ? " was" : "s were"} skipped`
          : null,
        renamed > 0
          ? `${renamed} ${renamed === 1 ? "name was" : "names were"} changed to avoid clashes`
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

  const run = async () => {
    setPending(true);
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
        toast.error(
          `Deleted ${deleted} of ${projects.length} projects. ${failed} couldn't be deleted, try again`,
        );
        return;
      }
      toast.success(`Deleted ${deleted} project${deleted === 1 ? "" : "s"}`);
      setOpen(false);
      closeSettings(false);
      router.push(DASHBOARD_HREF);
    } catch {
      toast.error(
        deleted > 0
          ? `Deleted ${deleted} projects before an error, try again`
          : "Couldn't delete everything. Try again.",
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
          ? "Wipes every project, file and agent thread in this local database."
          : "Permanently removes every project, file and agent thread you own."
      }
    >
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setTyped("");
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
          <AlertDialogHeader>
            <AlertDialogTitle>Delete all your projects?</AlertDialogTitle>
            <AlertDialogDescription>
              Every project, file and agent conversation goes. This can&apos;t
              be undone. Export first if you want a copy. Type{" "}
              <code className="font-mono">{CONFIRM_WORD}</code> to confirm.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            autoFocus
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            aria-label={`Type ${CONFIRM_WORD} to confirm`}
            placeholder={CONFIRM_WORD}
            className="font-mono"
          />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={typed.trim().toLowerCase() !== CONFIRM_WORD || pending}
              onClick={run}
            >
              {pending && <Spinner className="size-3.5" />}
              Delete everything
            </Button>
          </AlertDialogFooter>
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
