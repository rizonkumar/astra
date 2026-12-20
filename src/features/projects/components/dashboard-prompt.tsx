"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import ky from "ky";
import { ArrowUpIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";
import { agentHref } from "@/features/agent/lib/routes";

import type { Id } from "../../../../convex/_generated/dataModel";
import { getApiErrorMessage } from "../utils/api-error";

const IDEAS = [
  "Pomodoro timer with a settings panel",
  "Markdown notes that save locally",
  "Landing page for a coffee roaster",
];

/**
 * "Describe an app": creates a project from the prompt and opens it in the
 * Agent layout, where the first run is already going.
 */
export const DashboardPrompt = () => {
  const router = useRouter();
  const fieldId = useId();
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const trimmed = prompt.trim();

  const submit = async () => {
    if (!trimmed || isSubmitting) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const { projectId, conversationId } = await ky
        .post("/api/projects/create-with-prompt", {
          json: { prompt: trimmed },
          timeout: 60_000,
        })
        .json<{
          projectId: Id<"projects">;
          conversationId?: Id<"conversations">;
        }>();
      toast.success("Project created. The agent is building it now.");
      router.push(agentHref(projectId, { thread: conversationId }));
    } catch (err) {
      setError(
        getApiErrorMessage(err, "Couldn't create the project. Try again."),
      );
      setIsSubmitting(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="bg-card edge-paper focus-within:outline-ring/60 flex flex-col rounded-lg outline-1 outline-transparent transition-[outline-color] duration-(--duration-fast) focus-within:outline-1">
        <label htmlFor={fieldId} className="sr-only">
          Describe an app for the agent to build
        </label>
        <textarea
          id={fieldId}
          value={prompt}
          rows={2}
          maxLength={4000}
          disabled={isSubmitting}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${fieldId}-error` : undefined}
          placeholder="Describe an app and the agent builds it…"
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void submit();
            }
          }}
          className="placeholder:text-faint-foreground max-h-48 min-h-16 w-full resize-none bg-transparent px-4 pt-3.5 text-[15px] leading-relaxed outline-none disabled:opacity-60"
        />
        <div className="flex items-center gap-2 px-2.5 pb-2.5">
          <span className="text-faint-foreground hidden items-center gap-1 pl-1.5 text-xs pointer-fine:flex">
            <Kbd>↵</Kbd> to build · <Kbd>⇧</Kbd>
            <Kbd>↵</Kbd> new line
          </span>
          <Button
            type="submit"
            size="icon-sm"
            aria-label="Build it"
            title="Build it (Enter)"
            disabled={!trimmed || isSubmitting}
            className="ml-auto"
          >
            {isSubmitting ? <Spinner /> : <ArrowUpIcon />}
          </Button>
        </div>
      </div>
      {error ? (
        <p id={`${fieldId}-error`} className="text-destructive text-xs">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-1.5">
        {IDEAS.map((idea) => (
          <button
            key={idea}
            type="button"
            disabled={isSubmitting}
            onClick={() => setPrompt(idea)}
            className="text-muted-foreground hover:text-foreground hover:bg-muted bg-sidebar rounded-sm px-2.5 py-1 text-xs transition-colors duration-(--duration-fast) disabled:opacity-50 pointer-coarse:py-2.5"
          >
            {idea}
          </button>
        ))}
      </div>
    </form>
  );
};
