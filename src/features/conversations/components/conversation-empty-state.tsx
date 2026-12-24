import { LogoMark } from "@/components/brand/logo";
import { useIsEmptyProject } from "@/features/projects/hooks/use-files";

import type { Id } from "../../../../convex/_generated/dataModel";

import { StarterPrompts } from "./starter-prompts";

/** Shown before the first message: a title, one sentence, and starter prompts. */
export const ConversationEmptyState = ({
  projectId,
  onPick,
  disabled,
}: {
  projectId: Id<"projects">;
  onPick: (prompt: string) => void;
  disabled?: boolean;
}) => {
  const emptyProject = useIsEmptyProject(projectId);
  return (
    <div className="flex min-h-full flex-col justify-center gap-5 px-3 py-8">
      <div className="flex flex-col gap-2 px-1">
        <LogoMark className="text-ai size-6" />
        <h2 className="font-display text-[18px] font-semibold tracking-[-0.02em]">
          Ask the agent
        </h2>
        <p className="text-muted-foreground text-[13px] leading-relaxed">
          {emptyProject
            ? "Describe an app and it writes the files, or start with one of these."
            : "It reads and edits files in this project. Ask for a feature, a fix, or an explanation."}
        </p>
      </div>
      <StarterPrompts
        onPick={onPick}
        disabled={disabled}
        emptyProject={emptyProject}
        className="-mx-1"
      />
    </div>
  );
};
