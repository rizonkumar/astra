"use client";

import { ChevronRightIcon } from "lucide-react";

import { Markdown } from "@/components/ai-elements/markdown";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

/**
 * Marks where the agent's word-for-word memory starts: it knows the messages
 * above only through this summary, which opens on click.
 */
export const MemoryDivider = ({ summary }: { summary: string }) => (
  <Collapsible className="flex flex-col gap-2">
    <div className="flex items-center gap-2">
      <span aria-hidden className="bg-border h-px flex-1" />
      <CollapsibleTrigger className="group/memory text-muted-foreground hover:text-foreground focus-visible:outline-ring flex h-7 shrink-0 items-center gap-1 rounded-sm px-1.5 text-xs transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-10">
        Earlier messages summarised
        <ChevronRightIcon
          aria-hidden
          className="size-3.5 stroke-[1.5] transition-transform duration-(--duration-fast) group-data-[state=open]/memory:rotate-90 motion-reduce:transition-none"
        />
      </CollapsibleTrigger>
      <span aria-hidden className="bg-border h-px flex-1" />
    </div>
    <CollapsibleContent>
      <div className="bg-card text-muted-foreground rounded-lg px-3 py-2.5 text-[13px]">
        <p className="mb-2 text-xs">
          This is what the agent remembers of the messages above.
        </p>
        <Markdown>{summary}</Markdown>
      </div>
    </CollapsibleContent>
  </Collapsible>
);
