"use client";

import { useClerk } from "@clerk/nextjs";
import { UserXIcon } from "lucide-react";
import { useState } from "react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { isDevAuthEnabled } from "@/features/auth/lib/public-env";
import { HOME_HREF } from "@/lib/routes";
import { errorText } from "@/lib/error-text";

import { DELETE_ACCOUNT_PHRASE } from "../lib/delete-account";
import { SettingsRow } from "./settings-row";

/** Drafts, layouts and preferences this browser kept. */
const forgetBrowserData = () => {
  try {
    window.localStorage.clear();
    window.sessionStorage.clear();
  } catch {
    // Storage is blocked, so there is nothing in it.
  }
};

const requestDeletion = async () => {
  const response = await fetch("/api/account", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ confirm: DELETE_ACCOUNT_PHRASE }),
  });
  if (response.ok) return;
  const body = (await response.json().catch(() => null)) as {
    error?: string;
  } | null;
  throw new Error(body?.error);
};

const Row = ({ signOut }: { signOut: () => Promise<unknown> }) => {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmed = typed.trim().toLowerCase() === DELETE_ACCOUNT_PHRASE;

  const run = async () => {
    setPending(true);
    setError(null);
    try {
      await requestDeletion();
    } catch (cause) {
      setError(errorText(cause, "Couldn't delete your account. Try again."));
      setPending(false);
      return;
    }
    forgetBrowserData();
    // The session went with the account, so signing out may fail.
    await signOut().catch(() => undefined);
    // A full load: nothing of the account stays in memory.
    window.location.assign(HOME_HREF);
  };

  return (
    <SettingsRow
      label="Delete account"
      description={
        isDevAuthEnabled
          ? "Removes everything Flint keeps for the local user."
          : "Removes your account and everything Flint keeps for you."
      }
      keywords="close erase remove gdpr privacy"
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
          <UserXIcon className="size-4 stroke-[1.5]" />
          Delete account…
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
              <AlertDialogTitle>Delete your account?</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="flex flex-col gap-3">
                  <p>
                    Your projects, files, threads, saved keys and settings are
                    deleted for good, also for people you share a project with.
                    This can&apos;t be undone, so export your projects first if
                    you want a copy.
                  </p>
                  <p>
                    What you did in other people&apos;s projects stays with
                    them, without your name. Sites you deployed and repositories
                    on GitHub stay where they are.
                  </p>
                  <p>
                    Type{" "}
                    <code className="text-foreground font-mono">
                      {DELETE_ACCOUNT_PHRASE}
                    </code>{" "}
                    to confirm.
                  </p>
                </div>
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
              aria-label={`Type ${DELETE_ACCOUNT_PHRASE} to confirm`}
              placeholder={DELETE_ACCOUNT_PHRASE}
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
                Delete account
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsRow>
  );
};

const ClerkRow = () => {
  const { signOut } = useClerk();
  return <Row signOut={() => signOut()} />;
};

const LocalRow = () => <Row signOut={() => Promise.resolve()} />;

export const DeleteAccountRow = isDevAuthEnabled ? LocalRow : ClerkRow;
