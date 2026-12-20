import { FileIcon, TextSelectIcon, XIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import type { ContextSnippet } from "../types";

const baseName = (path: string) => path.split("/").pop() ?? path;

export const snippetLabel = ({ path, fromLine, toLine }: ContextSnippet) =>
  `${baseName(path)}:${fromLine === toLine ? fromLine : `${fromLine}-${toLine}`}`;

interface ContextChipProps {
  kind: "file" | "snippet";
  label: string;
  /** Full path or description, shown on hover and to screen readers. */
  title: string;
  /** Marks the editor's current file, which is attached until removed. */
  note?: string;
  onRemove?: () => void;
}

/** A file or selection attached to a message. */
export const ContextChip = ({
  kind,
  label,
  title,
  note,
  onRemove,
}: ContextChipProps) => {
  const Icon = kind === "file" ? FileIcon : TextSelectIcon;
  return (
    <span
      title={title}
      className={cn(
        "group/chip text-muted-foreground inline-flex h-6 max-w-56 items-center gap-1 rounded-sm pl-1.5 font-mono text-[11px]",
        // The editor's current file rides along quietly; picked context is a filled chip.
        note ? "bg-transparent" : "bg-muted/60",
        onRemove ? "pr-0.5" : "pr-1.5",
      )}
    >
      <Icon aria-hidden className="text-faint-foreground size-3 shrink-0" />
      <span className="truncate">{label}</span>
      {note && (
        <span className="text-faint-foreground shrink-0 font-sans">{note}</span>
      )}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${title}`}
          className="text-faint-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring flex size-5 shrink-0 items-center justify-center rounded-xs opacity-0 transition-opacity duration-(--duration-fast) group-hover/chip:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 pointer-coarse:size-8 pointer-coarse:opacity-100"
        >
          <XIcon aria-hidden className="size-3" />
        </button>
      )}
    </span>
  );
};
