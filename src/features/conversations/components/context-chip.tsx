"use client";

import { useQuery } from "convex/react";
import { TextSelectIcon, XIcon } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { FileTypeIcon } from "@/components/file-type-icon";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { formatBytes } from "@/lib/format";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  baseName,
  binaryMeta,
  isImageFile,
  snippetRange,
  type ContextFileInfo,
} from "../lib/context-files";
import type { ContextSnippet } from "../types";

export const snippetLabel = (snippet: ContextSnippet) => {
  const range = snippetRange(snippet);
  return range ? `${baseName(snippet.path)}:${range}` : snippet.path;
};

/** Binary details for the chips' paths, keyed by path. */
export const useContextFileInfo = (
  projectId: Id<"projects">,
  paths: string[],
) => {
  const infos = useQuery(
    api.files.contextFileInfo,
    paths.length > 0 ? { projectId, paths } : "skip",
  );
  return useMemo(
    () => new Map((infos ?? []).map((info) => [info.path, info])),
    [infos],
  );
};

const IMAGE_NOTE =
  "Sent to vision models as an image; other models get a short note";
const BINARY_NOTE =
  "Binary file · the agent gets a short note, not its contents";
const CURRENT_NOTE = "Current file · included automatically · click to pin";

/** The tooltip note under a chip's path, by what the chip stands for. */
const describeChip = ({
  kind,
  label,
  auto,
  missing,
  image,
  info,
}: {
  kind: "file" | "snippet";
  label: string;
  auto: boolean;
  missing: boolean;
  image: boolean;
  info?: ContextFileInfo;
}) => {
  if (kind === "snippet") {
    const lines = /:(\d+(?:-\d+)?)$/.exec(label)?.[1];
    return lines ? `Selected lines ${lines}` : "Sent with your message";
  }
  if (auto) return CURRENT_NOTE;
  if (missing) return "Not found in this project";
  if (image) return IMAGE_NOTE;
  return info?.binary ? BINARY_NOTE : null;
};

/** The square 14–16px glyph at the start of a chip. */
const ChipGlyph = ({
  kind,
  path,
  info,
}: {
  kind: "file" | "snippet";
  path: string;
  info?: ContextFileInfo;
}) => {
  const [broken, setBroken] = useState(false);
  if (kind === "snippet") {
    return (
      <TextSelectIcon
        aria-hidden
        className="text-faint-foreground size-3.5 shrink-0 stroke-[1.5]"
      />
    );
  }
  if (isImageFile(path, info) && info?.url && !broken) {
    return (
      // A signed storage URL: next/image can't optimize it.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={info.url}
        alt=""
        onError={() => setBroken(true)}
        className="border-border size-4 shrink-0 rounded-[3px] border object-cover"
      />
    );
  }
  return (
    <FileTypeIcon fileName={baseName(path)} className="size-3.5 shrink-0" />
  );
};

interface ContextChipProps {
  kind: "file" | "snippet";
  /** The file's path (a snippet's file for snippets). */
  path: string;
  /** Shown text: the file name, or "page.tsx:3-7". */
  label: string;
  /** A short parent folder, when another chip has the same name. */
  dir?: string;
  /** Binary details from `useContextFileInfo`. */
  info?: ContextFileInfo;
  /** The editor's current file: attached until removed, dimmed and dashed. */
  auto?: boolean;
  /** Clicking the chip pins it (the current file). */
  onPin?: () => void;
  onRemove?: () => void;
  /** Overrides the tooltip's second line. */
  note?: ReactNode;
}

/**
 * A file, image or selection in a message's context: 24px tall, the file
 * tree's icon (or an image thumbnail), the name and, when names clash, a
 * faint folder. × appears on hover or focus, always on touch screens, in a
 * slot that is always reserved so nothing shifts. The full path shows in a
 * tooltip above the chip.
 */
export const ContextChip = ({
  kind,
  path: rawPath,
  label: rawLabel,
  dir,
  info,
  auto = false,
  onPin,
  onRemove,
  note,
}: ContextChipProps) => {
  // Saved messages and loading rows may lack a field; never crash the page.
  const path = rawPath ?? rawLabel ?? "";
  const label = rawLabel ?? baseName(path);
  const meta = kind === "file" ? binaryMeta(path, info) : null;
  const image = kind === "file" && isImageFile(path, info);
  const missing = info?.exists === false;
  const description =
    note ?? describeChip({ kind, label, auto, missing, image, info });
  const title = auto ? `Current file ${label}` : label;

  const body = (
    <>
      <ChipGlyph kind={kind} path={path} info={info} />
      <span className={cn("truncate", missing && "line-through")}>{label}</span>
      {dir && (
        <span className="text-faint-foreground max-w-20 shrink-[2] truncate">
          {dir}
        </span>
      )}
      {meta && !image && (
        <span className="text-faint-foreground shrink-0 tabular-nums">
          {meta}
        </span>
      )}
    </>
  );
  const bodyClass = cn(
    "flex h-full min-w-0 items-center gap-1.5 rounded-[inherit] pl-1.5 outline-none",
    onRemove ? "pr-0.5" : "pr-2",
  );

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn(
            "group/chip has-focus-visible:outline-ring relative inline-flex h-6 max-w-full min-w-0 items-center rounded-md border text-[12px] leading-none transition-colors duration-(--duration-fast) has-focus-visible:outline-2 has-focus-visible:outline-offset-1",
            auto
              ? "border-border text-muted-foreground hover:text-foreground hover:bg-muted/40 border-dashed bg-transparent"
              : "border-border/70 bg-muted/50 text-foreground/90",
          )}
        >
          {onPin ? (
            <button
              type="button"
              onClick={onPin}
              aria-label={`${title}, included automatically. Pin it`}
              className={cn(bodyClass, "cursor-pointer")}
            >
              {body}
            </button>
          ) : (
            <span
              // Focusable so keyboard users get the tooltip too.
              tabIndex={0}
              role="group"
              aria-label={`${kind === "snippet" ? "Selection" : "File"} ${path}${meta ? `, ${meta}` : ""}`}
              className={bodyClass}
            >
              {body}
            </span>
          )}
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              aria-label={`Remove ${title}`}
              className="text-faint-foreground hover:bg-muted hover:text-foreground relative -my-1 -mr-0.5 -ml-1 flex size-6 shrink-0 items-center justify-center rounded-sm opacity-0 transition-opacity duration-(--duration-fast) outline-none group-hover/chip:opacity-100 group-has-focus-visible/chip:opacity-100 pointer-coarse:opacity-100 pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5"
            >
              <XIcon aria-hidden className="size-3" />
            </button>
          )}
        </span>
      </TooltipTrigger>
      <TooltipContent
        side="top"
        sideOffset={8}
        className="max-w-80 flex-col items-start gap-0.5 text-left"
      >
        <span className="font-mono text-[11px] break-all">
          {path}
          {info?.binary && info.size != null && image
            ? ` · ${formatBytes(info.size)}`
            : ""}
        </span>
        {description && (
          <span className="text-muted-foreground">{description}</span>
        )}
      </TooltipContent>
    </Tooltip>
  );
};
