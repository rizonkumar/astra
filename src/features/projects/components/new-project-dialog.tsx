"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { SparklesIcon } from "lucide-react";
import { toast } from "sonner";

import { useProjectHref } from "@/features/agent/hooks/use-preferred-layout";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useAiSettings } from "@/features/settings/hooks/use-ai-settings";
import { useModifierKey } from "@/hooks/use-modifier-key";
import { SettingsLink } from "@/features/settings/components/settings-link";

import {
  createProjectFromPrompt,
  MAX_PROMPT_LENGTH,
  PROMPT_EXAMPLES,
} from "../lib/prompt-project";
import { getApiErrorMessage } from "../utils/api-error";

interface NewProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** "Generate from prompt": the agent scaffolds a new project from a description. */
export const NewProjectDialog = ({
  open,
  onOpenChange,
}: NewProjectDialogProps) => {
  const router = useRouter();
  const { chatModel } = useAiSettings();
  const projectHref = useProjectHref();
  const modifier = useModifierKey();
  const fieldId = useId();
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const trimmed = prompt.trim();

  const handleOpenChange = (next: boolean) => {
    if (isSubmitting) return;
    if (!next) setError(null);
    onOpenChange(next);
  };

  const submit = async () => {
    if (!trimmed || isSubmitting) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const { projectId } = await createProjectFromPrompt(trimmed, chatModel);
      toast.success("Project created. The agent is building it now.");
      setPrompt("");
      onOpenChange(false);
      router.push(projectHref(projectId));
    } catch (err) {
      setError(
        getApiErrorMessage(err, "Couldn't create the project. Try again."),
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Generate from a prompt</DialogTitle>
          <DialogDescription>
            Describe what you want. Flint creates the project and the agent
            writes the first version.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor={fieldId}>What should it build?</Label>
            <Textarea
              id={fieldId}
              autoFocus
              value={prompt}
              disabled={isSubmitting}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${fieldId}-error` : undefined}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  void submit();
                }
              }}
              placeholder="A kanban board with drag and drop…"
              className="max-h-64 min-h-28 resize-none"
              maxLength={MAX_PROMPT_LENGTH}
            />
            {error ? (
              <p id={`${fieldId}-error`} className="text-destructive text-xs">
                {error}
              </p>
            ) : null}
            <SettingsLink message={error} />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="label-micro">Try</span>
            <div className="flex flex-wrap gap-1.5">
              {PROMPT_EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setPrompt(example)}
                  className="text-muted-foreground hover:bg-muted hover:text-foreground rounded-sm border px-2 py-1 text-left text-xs transition-colors duration-(--duration-fast) disabled:opacity-50 pointer-coarse:py-2"
                >
                  {example}
                </button>
              ))}
            </div>
          </div>
          <DialogFooter className="items-center">
            <span className="text-muted-foreground mr-auto hidden items-center gap-1 text-xs pointer-fine:sm:flex">
              <Kbd>{modifier}</Kbd>
              <Kbd>Enter</Kbd>
              to generate
            </span>
            <Button
              type="button"
              variant="ghost"
              disabled={isSubmitting}
              onClick={() => handleOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!trimmed || isSubmitting}>
              {isSubmitting ? <Spinner /> : <SparklesIcon />}
              {isSubmitting ? "Creating…" : "Generate"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
