"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { FaFigma } from "react-icons/fa";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useProjectHref } from "@/features/agent/hooks/use-preferred-layout";
import { postJson } from "@/features/conversations/hooks/use-agent-actions";
import { ensureModel } from "@/features/onboarding/store/use-connect-model";
import { useAiSettings } from "@/features/settings/hooks/use-ai-settings";
import { openSettings } from "@/features/settings/store/use-settings-dialog";
import { errorText } from "@/lib/error-text";
import { SettingsLink } from "@/features/settings/components/settings-link";

import type { Id } from "../../../../convex/_generated/dataModel";
import { FIGMA_SCOPE } from "../lib/constants";
import { NEEDS_TOKEN } from "../lib/errors";
import { parseFigmaLink } from "../lib/figma-url";
import { useFigmaToken } from "./figma-settings";

const MAX_NOTES_LENGTH = 4_000;

interface StartFromFigmaDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Put in the link field when it opens. */
  initialLink?: string;
}

/** A new project from a link to a Figma frame, which the agent then builds. */
export const StartFromFigmaDialog = ({
  open,
  onOpenChange,
  initialLink,
}: StartFromFigmaDialogProps) => {
  const [isCreating, setIsCreating] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!isCreating) onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Start from Figma</DialogTitle>
          <DialogDescription>
            Paste a link to a frame. Flint creates a project and the agent
            builds the frame as a page.
          </DialogDescription>
        </DialogHeader>
        {/* Unmounts when the dialog closes, so every open starts fresh. */}
        <FigmaForm
          initialLink={initialLink}
          isCreating={isCreating}
          setIsCreating={setIsCreating}
          close={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
};

const FigmaForm = ({
  initialLink = "",
  isCreating,
  setIsCreating,
  close,
}: {
  initialLink?: string;
  isCreating: boolean;
  setIsCreating: (creating: boolean) => void;
  close: () => void;
}) => {
  const router = useRouter();
  const projectHref = useProjectHref();
  const { chatModel } = useAiSettings();
  const token = useFigmaToken();
  const linkId = useId();
  const notesId = useId();
  const [link, setLink] = useState(initialLink);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** What is wrong with the saved token: the link may be fine. */
  const [tokenError, setTokenError] = useState<{
    message: string;
    /** The token it was about; a newer one deserves a try. */
    savedAt?: number;
  } | null>(null);
  const linkRef = useRef<HTMLInputElement>(null);
  const badToken = tokenError?.savedAt === token?.updatedAt ? tokenError : null;
  // The fields are off while it works, which drops focus: back to the link.
  useEffect(() => {
    if ((error || tokenError) && !isCreating) linkRef.current?.focus();
  }, [error, tokenError, isCreating]);

  const submit = async () => {
    if (isCreating || token === null || !link.trim()) return;
    const parsed = parseFigmaLink(link);
    if (!parsed.ok) {
      setError(parsed.reason);
      return;
    }
    setIsCreating(true);
    setError(null);
    setTokenError(null);
    try {
      const { projectId, conversationId } = await postJson<{
        projectId: Id<"projects">;
        conversationId: Id<"conversations">;
      }>("/api/projects/create-from-figma", {
        url: link.trim(),
        notes: notes.trim(),
        modelRef: await ensureModel(chatModel),
      });
      toast.success("Project created. The agent is building the frame now.");
      close();
      router.push(projectHref(projectId, { thread: conversationId }));
    } catch (cause) {
      const message = errorText(
        cause,
        "Couldn't create the project. Try again.",
      );
      const code = (cause as { code?: string }).code;
      if (code && NEEDS_TOKEN.has(code)) {
        setTokenError({ message, savedAt: token?.updatedAt });
      } else setError(message);
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor={linkId}>Link to the frame</Label>
        <Input
          ref={linkRef}
          id={linkId}
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          value={link}
          disabled={isCreating}
          placeholder="https://www.figma.com/design/…?node-id=1-2"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${linkId}-error` : `${linkId}-hint`}
          onChange={(event) => {
            setLink(event.target.value);
            setError(null);
          }}
          className="font-mono"
        />
        {error ? (
          <p
            id={`${linkId}-error`}
            role="alert"
            className="text-destructive text-xs leading-relaxed"
          >
            {error}
          </p>
        ) : (
          <p id={`${linkId}-hint`} className="text-muted-foreground text-xs">
            In Figma, right-click the frame and choose Copy link to selection.
          </p>
        )}
        <SettingsLink message={error} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={notesId}>
          Anything to add?{" "}
          <span className="text-muted-foreground font-normal">Optional</span>
        </Label>
        <Textarea
          id={notesId}
          value={notes}
          disabled={isCreating}
          maxLength={MAX_NOTES_LENGTH}
          placeholder="Use React and Tailwind. The button opens a sign-up form."
          onChange={(event) => setNotes(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              void submit();
            }
          }}
          className="max-h-48 min-h-20 resize-none"
        />
      </div>

      {token === null || badToken ? (
        <div className="bg-muted/50 flex flex-col gap-3 rounded-sm border p-3 sm:flex-row sm:items-center">
          {badToken ? (
            <p
              role="alert"
              className="text-destructive flex-1 text-xs leading-relaxed"
            >
              {badToken.message}
            </p>
          ) : (
            <p className="text-muted-foreground flex-1 text-xs leading-relaxed">
              Flint reads the frame with your own Figma token. It needs one
              scope:{" "}
              <code className="text-foreground font-mono">{FIGMA_SCOPE}</code>
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => openSettings("providers", "figma")}
          >
            <FaFigma />
            {token === null ? "Add your token" : "Open Settings"}
          </Button>
        </div>
      ) : null}

      <DialogFooter className="gap-2 sm:items-center">
        {isCreating ? (
          <p role="status" className="text-muted-foreground text-xs sm:mr-auto">
            Reading the frame. This can take a minute.
          </p>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          disabled={isCreating}
          onClick={close}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={!link.trim() || isCreating || token === null}
        >
          {isCreating ? <Spinner /> : <FaFigma />}
          {isCreating ? "Creating…" : "Create project"}
        </Button>
      </DialogFooter>
    </form>
  );
};
