import { LogoMark } from "@/components/brand/logo";

import { StarterPrompts } from "./starter-prompts";

/** Shown before the first message: a title, one sentence, and starter prompts. */
export const ConversationEmptyState = ({
  onPick,
  disabled,
}: {
  onPick: (prompt: string) => void;
  disabled?: boolean;
}) => (
  <div className="flex min-h-full flex-col justify-center gap-5 px-3 py-8">
    <div className="flex flex-col gap-2 px-1">
      <LogoMark className="text-ai size-6" />
      <h2 className="font-display text-[18px] font-semibold tracking-[-0.02em]">
        Ask the agent
      </h2>
      <p className="text-muted-foreground text-[13px] leading-relaxed">
        It reads and edits files in this project. Ask for a feature, a fix, or
        an explanation.
      </p>
    </div>
    <StarterPrompts onPick={onPick} disabled={disabled} className="-mx-1" />
  </div>
);
