import { ArrowUpRightIcon } from "lucide-react";

import { LogoMark } from "@/components/brand/logo";

import { STARTER_PROMPTS } from "../constants";

/** Shown before the first message: a title, one sentence, and starter prompts. */
export const ConversationEmptyState = ({
  onPick,
  disabled,
}: {
  onPick: (prompt: string) => void;
  disabled?: boolean;
}) => (
  <div className="flex min-h-full flex-col justify-end gap-4 px-3 py-6">
    <div className="flex flex-col gap-2">
      <LogoMark className="text-ai size-6" />
      <h2 className="font-display text-[18px] font-semibold tracking-[-0.02em]">
        What are we building?
      </h2>
      <p className="text-muted-foreground text-[13px] leading-relaxed">
        The agent reads and edits files in this project. Ask for a feature, a
        fix, or an explanation.
      </p>
    </div>
    <ul className="flex flex-col gap-1" aria-label="Starter prompts">
      {STARTER_PROMPTS.map((prompt) => (
        <li key={prompt}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onPick(prompt)}
            className="border-border text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring group flex min-h-8 w-full items-center justify-between gap-2 rounded-sm border px-2.5 py-1.5 text-left text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50 pointer-coarse:min-h-10"
          >
            <span>{prompt}</span>
            <ArrowUpRightIcon
              aria-hidden
              className="size-3.5 shrink-0 stroke-[1.5] opacity-0 transition-opacity group-hover:opacity-100"
            />
          </button>
        </li>
      ))}
    </ul>
  </div>
);
