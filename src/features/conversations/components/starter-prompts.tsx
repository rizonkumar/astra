import {
  BookOpenTextIcon,
  BugIcon,
  FolderTreeIcon,
  MoonStarIcon,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";

import { STARTER_PROMPTS } from "../constants";

const ICONS: Record<(typeof STARTER_PROMPTS)[number], LucideIcon> = {
  "Explain how this project is structured": FolderTreeIcon,
  "Find and fix bugs in the current code": BugIcon,
  "Add a dark mode toggle": MoonStarIcon,
  "Write a README for this project": BookOpenTextIcon,
};

interface StarterPromptsProps {
  onPick: (prompt: string) => void;
  disabled?: boolean;
  /** "list" stacks rows (agent panel); "grid" lays out two columns. */
  layout?: "list" | "grid";
  className?: string;
}

/** Quiet, clickable starter prompts: icon, text, hover fill. */
export const StarterPrompts = ({
  onPick,
  disabled,
  layout = "list",
  className,
}: StarterPromptsProps) => (
  <ul
    aria-label="Starter prompts"
    className={cn(
      "grid gap-1",
      layout === "grid" ? "grid-cols-1 sm:grid-cols-2 sm:gap-2" : "grid-cols-1",
      className,
    )}
  >
    {STARTER_PROMPTS.map((prompt) => {
      const Icon = ICONS[prompt];
      return (
        <li key={prompt}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onPick(prompt)}
            className={cn(
              "group/prompt text-muted-foreground hover:text-foreground focus-visible:outline-ring flex w-full items-center gap-2.5 rounded-sm px-2.5 text-left text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:outline-offset-1 disabled:opacity-50",
              layout === "grid"
                ? "bg-card edge-paper hover:bg-muted min-h-11 py-2.5"
                : "hover:bg-muted min-h-8 py-1.5 pointer-coarse:min-h-10",
            )}
          >
            <Icon
              aria-hidden
              className="text-faint-foreground group-hover/prompt:text-foreground size-4 shrink-0 stroke-[1.5] transition-colors duration-(--duration-fast)"
            />
            <span className="min-w-0 flex-1">{prompt}</span>
          </button>
        </li>
      );
    })}
  </ul>
);
