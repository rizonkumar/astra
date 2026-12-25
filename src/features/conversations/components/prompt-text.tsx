import { useMemo } from "react";

import { cn } from "@/lib/utils";

import { splitQuotes } from "../lib/quote";

/** A prompt as it was typed, with what it quotes set apart. */
export const PromptText = ({ text }: { text: string }) => {
  const parts = useMemo(() => splitQuotes(text), [text]);
  if (parts.length === 1 && !parts[0].quote) return text;
  return (
    <div className="flex flex-col gap-1.5">
      {parts.map((part, index) =>
        part.quote ? (
          <blockquote
            key={index}
            className={cn(
              "bg-foreground/6 text-muted-foreground rounded-sm px-2.5 py-1.5 text-[13px]",
              part.code && "font-mono text-xs leading-5",
            )}
          >
            {part.text}
          </blockquote>
        ) : (
          <div key={index}>{part.text}</div>
        ),
      )}
    </div>
  );
};
