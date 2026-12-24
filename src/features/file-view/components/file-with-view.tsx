"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, type ReactNode } from "react";

import { TextSkeleton } from "@/components/skeletons";
import {
  getPendingReveal,
  onReveal,
  revealInEditor,
  type RevealTarget,
} from "@/features/editor/lib/editor-bridge";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { viewKindOf } from "../lib/kinds";
import {
  setFileView,
  useFileViewOpen,
  useShownFile,
} from "../store/use-file-view";

const Loading = () => (
  <div className="flex size-full flex-col">
    <div className="h-8 shrink-0 border-b pointer-coarse:h-11" />
    <TextSkeleton lines={6} className="p-3" />
  </div>
);

const SvgView = dynamic(
  () => import("./svg-view").then((module) => module.SvgView),
  { ssr: false },
);
const TableView = dynamic(
  () => import("./table-view").then((module) => module.TableView),
  { ssr: false, loading: Loading },
);

const JsonView = dynamic(
  () => import("./json-view").then((module) => module.JsonView),
  { ssr: false, loading: Loading },
);

interface FileWithViewProps {
  fileId: Id<"files">;
  name: string;
  /** The file's saved text. */
  saved: string;
  /** Changes are being reviewed in the source, so it stays in view. */
  needsSource?: boolean;
  /** The preview of a Markdown file, where there is one. */
  markdown?: ReactNode;
  /** The source's editor. */
  children: ReactNode;
}

/**
 * A text file's editor with its preview, picture, table or tree: next to it, or in
 * its place for a table and where there is no room for both.
 */
export const FileWithView = ({
  fileId,
  name,
  saved,
  needsSource = false,
  markdown,
  children,
}: FileWithViewProps) => {
  const kind = viewKindOf(name);
  const isOpen = useFileViewOpen(fileId, name);
  const source = useRef<HTMLDivElement>(null);
  useShownFile(fileId, kind === "markdown" && !markdown ? undefined : name);

  let view: ReactNode = null;
  if (isOpen && kind === "markdown") view = markdown;
  else if (isOpen && kind === "svg") {
    view = <SvgView fileId={fileId} name={name} saved={saved} />;
  } else if (isOpen && kind === "table") {
    view = <TableView fileId={fileId} name={name} saved={saved} />;
  } else if (isOpen && kind === "json") {
    view = <JsonView fileId={fileId} name={name} saved={saved} />;
  }
  const showSource = !view || kind !== "table" || needsSource;

  // A search result or a bookmark leads to a line: the source has to show.
  useEffect(() => {
    if (!isOpen || !kind) return;
    const show = (target: RevealTarget) => {
      const isVisible = source.current?.offsetParent;
      if (isVisible) return;
      setFileView(fileId, name, false);
      // Again once it does: a hidden editor can't scroll to its line.
      requestAnimationFrame(() => revealInEditor(fileId, target));
    };
    const waiting = getPendingReveal(fileId);
    if (waiting) show(waiting);
    return onReveal((revealed, target) => {
      if (revealed === fileId) show(target);
    });
  }, [isOpen, kind, fileId, name]);

  return (
    <div className="@container flex size-full min-h-0">
      {showSource && (
        <div
          ref={source}
          className={cn(
            "h-full min-w-0 flex-1",
            // Too narrow for both: the view takes the source's place.
            view && "@max-xl:hidden",
          )}
        >
          {children}
        </div>
      )}
      {view && kind !== "markdown" ? (
        <div
          className={cn("h-full min-w-0 flex-1", showSource && "@xl:border-l")}
        >
          {view}
        </div>
      ) : (
        view
      )}
    </div>
  );
};
