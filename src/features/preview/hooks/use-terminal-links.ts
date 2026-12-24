"use client";

import { useMemo } from "react";
import { toast } from "sonner";

import { useOpenInEditor } from "@/features/agent/hooks/use-open-in-editor";
import { useStableCallback } from "@/hooks/use-stable-callback";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { PreviewRuntime } from "../lib/preview-runtime";
import {
  findLinks,
  localPort,
  serverOnPort,
  toWebAddress,
  type FoundLink,
} from "../lib/terminal-links";

export interface TerminalLinks {
  /** What can be opened in a line of the terminal. */
  find: (text: string) => FoundLink[];
  /** Whether a web address has somewhere to go. */
  canOpen: (address: string) => boolean;
  open: (link: FoundLink) => void;
  /** "src/a.ts:12", for the hint. */
  describe: (link: FoundLink) => string;
}

/**
 * Where the links in a terminal lead: files to the Editor, on the branch the
 * terminal belongs to, and web addresses to a new tab. An address on this
 * machine means nothing outside the container, so one of an app that runs
 * there shows its preview and any other is plain text.
 */
export const useTerminalLinks = ({
  projectId,
  runtime,
  branchId,
  canPreview,
  onPreview,
}: {
  projectId: Id<"projects">;
  runtime: PreviewRuntime | null;
  /** The branch whose terminal it is; null: main's. */
  branchId: string | null;
  /** Whether the preview can show main (null) or a branch. */
  canPreview: (branchId: string | null) => boolean;
  onPreview: (branchId: string | null) => void;
}): TerminalLinks => {
  const openInEditor = useOpenInEditor();

  /** Undefined when nothing we can show answers there. */
  const serverOf = (url: URL) => {
    const port = localPort(url);
    const server =
      port !== null && runtime
        ? serverOnPort(runtime.getSnapshot(), port)
        : null;
    return server && canPreview(server.branchId) ? server : undefined;
  };

  const canOpen = useStableCallback((address: string) => {
    const url = toWebAddress(address);
    if (!url) return false;
    return localPort(url) === null || serverOf(url) !== undefined;
  });

  const find = useStableCallback((text: string) =>
    findLinks(
      text,
      (path, owner) =>
        runtime?.hasFile(path, owner === undefined ? branchId : owner) ?? false,
    ).filter((link) => link.kind === "path" || canOpen(link.url)),
  );

  const open = useStableCallback((link: FoundLink) => {
    if (link.kind === "url") {
      const url = toWebAddress(link.url);
      if (!url) return;
      if (localPort(url) === null) {
        window.open(url.href, "_blank", "noopener,noreferrer");
        return;
      }
      const server = serverOf(url);
      if (server) onPreview(server.branchId);
      return;
    }
    const owner = link.branchId === undefined ? branchId : link.branchId;
    openInEditor(projectId, link.path, undefined, {
      branchId: owner as Id<"branches"> | null,
      target: link.line
        ? // Tools count columns from 1, the editor from 0.
          { line: link.line, column: Math.max(0, (link.column ?? 1) - 1) }
        : undefined,
    }).catch(() => toast.error(`Couldn't open "${link.path}". Try again.`));
  });

  const describe = useStableCallback((link: FoundLink) => {
    if (link.kind === "path") {
      return `${link.path}${link.line ? `:${link.line}` : ""}`;
    }
    const url = new URL(link.url);
    return localPort(url) === null ? url.host : "the preview";
  });

  return useMemo(
    () => ({ find, canOpen, open, describe }),
    [find, canOpen, open, describe],
  );
};
