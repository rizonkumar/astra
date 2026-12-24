"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import ky from "ky";
import { FolderOpenIcon } from "lucide-react";
import { FaGithub } from "react-icons/fa";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useProjectHref } from "@/features/agent/hooks/use-preferred-layout";
import { useOpenAccountSettings } from "@/features/auth/hooks/use-account-settings";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { SettingsLink } from "@/features/settings/components/settings-link";

import type { Id } from "../../../../convex/_generated/dataModel";
import { parseGithubUrl } from "../lib/github-url";
import { getApiErrorMessage } from "../utils/api-error";

/** The route reads the repository's tree before it answers. */
const IMPORT_TIMEOUT_MS = 30_000;

const isGithubNotConnected = (message: string) =>
  /github/i.test(message) && /connect/i.test(message);

interface ImportGithubDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Switches to "Open local folder". */
  onOpenLocal?: () => void;
}

export const ImportGithubDialog = ({
  open,
  onOpenChange,
  onOpenLocal,
}: ImportGithubDialogProps) => {
  const router = useRouter();
  const projectHref = useProjectHref();
  const openUserProfile = useOpenAccountSettings();
  const fieldId = useId();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [needsGithub, setNeedsGithub] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleOpenChange = (next: boolean) => {
    if (isSubmitting) return;
    if (!next) {
      setError(null);
      setNeedsGithub(false);
    }
    onOpenChange(next);
  };

  const submit = async () => {
    const trimmed = url.trim();
    if (!parseGithubUrl(trimmed)) {
      setError("Enter a repository URL like https://github.com/owner/repo");
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setNeedsGithub(false);
    try {
      const { projectId } = await ky
        .post("/api/github/import", {
          json: { url: trimmed },
          timeout: IMPORT_TIMEOUT_MS,
        })
        .json<{ projectId: Id<"projects"> }>();
      toast.success("Importing repository…");
      setUrl("");
      onOpenChange(false);
      router.push(projectHref(projectId));
    } catch (err) {
      const message = getApiErrorMessage(
        err,
        "Couldn't import that repository. Check the URL and try again.",
      );
      setNeedsGithub(isGithubNotConnected(message));
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Import from GitHub</DialogTitle>
          <DialogDescription>
            Flint copies the repository into a new project. Private repos need
            your GitHub account connected.
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor={fieldId}>Repository URL</Label>
            <Input
              id={fieldId}
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              autoFocus
              value={url}
              disabled={isSubmitting}
              placeholder="https://github.com/owner/repo"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${fieldId}-error` : undefined}
              onChange={(event) => setUrl(event.target.value)}
              className="font-mono"
            />
            {error ? (
              <p id={`${fieldId}-error`} className="text-destructive text-xs">
                {error}
              </p>
            ) : null}
            <SettingsLink message={error} />
          </div>

          {needsGithub ? (
            <div className="bg-muted/50 flex flex-col gap-3 rounded-sm border p-3 sm:flex-row sm:items-center">
              <p className="text-muted-foreground flex-1 text-xs leading-relaxed">
                Connect GitHub under{" "}
                <span className="text-foreground">
                  Manage account → Connected accounts
                </span>
                , then import again.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => openUserProfile()}
              >
                <FaGithub />
                Connect GitHub
              </Button>
            </div>
          ) : null}

          <DialogFooter className="gap-2 sm:items-center">
            {onOpenLocal ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isSubmitting}
                className="sm:mr-auto"
                onClick={() => {
                  handleOpenChange(false);
                  onOpenLocal();
                }}
              >
                <FolderOpenIcon />
                Open a local folder
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              disabled={isSubmitting}
              onClick={() => handleOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!url.trim() || isSubmitting}>
              {isSubmitting ? <Spinner /> : null}
              {isSubmitting ? "Importing…" : "Import"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
