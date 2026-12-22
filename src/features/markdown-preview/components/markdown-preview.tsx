"use client";

import { FileTextIcon } from "lucide-react";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { EmptyState } from "@/components/empty-state";
import { SectionErrorBoundary } from "@/components/section-error-boundary";
import { getEditorView } from "@/features/editor/lib/editor-bridge";
import {
  getPendingContent,
  onFileEdited,
  onFileSaved,
} from "@/features/editor/lib/autosave";
import type { GroupIndex } from "@/features/editor/store/use-editor-store";
import { useFilePath } from "@/features/projects/hooks/use-files";
import { useProjectPaths } from "@/features/workbench/hooks/use-project-paths";
import {
  isDesktopViewport,
  openFileAt,
} from "@/features/workbench/lib/workspace";

import type { Id } from "../../../../convex/_generated/dataModel";
import { isMarkdownFile, offsetOfLine } from "../lib/document";
import { useMarkdownPreviewStore } from "../store/use-markdown-preview";
import { MarkdownDocument, type DocumentContext } from "./markdown-document";

type FileId = Id<"files">;

/** The file's text as its editors show it, saved or not. */
const useLiveText = (fileId: FileId, saved: string) => {
  const [typed, setTyped] = useState(() => getPendingContent(fileId) ?? null);
  useEffect(() => {
    const stops = [
      onFileEdited((edited, content) => {
        if (edited === fileId) setTyped(content);
      }),
      onFileSaved((written, content) => {
        if (written === fileId) {
          setTyped((current) => (current === content ? null : current));
        }
      }),
    ];
    return () => stops.forEach((stop) => stop());
  }, [fileId]);
  return typed ?? saved;
};

const findAnchor = (root: HTMLElement, name: string) => {
  const wanted = name.toLowerCase();
  return (
    [...root.querySelectorAll<HTMLElement>("[data-anchor], [id], [name]")].find(
      (element) =>
        element.dataset.anchor === wanted ||
        // The sanitizer prefixes ids written in HTML.
        element.id === `user-content-${name}` ||
        element.getAttribute("name") === `user-content-${name}`,
    ) ?? null
  );
};

export interface MarkdownPreviewProps {
  projectId: Id<"projects">;
  group: GroupIndex;
  fileId: FileId;
  /** The file's saved text. */
  saved: string;
}

/** A Markdown file rendered, following its editor as you type and scroll. */
export const MarkdownPreview = ({
  projectId,
  group,
  fileId,
  saved,
}: MarkdownPreviewProps) => {
  const text = useDeferredValue(useLiveText(fileId, saved)).replace(
    /\r\n?/g,
    "\n",
  );
  const path = useFilePath(fileId)
    ?.map(({ name }) => name)
    .join("/");
  const { files } = useProjectPaths(projectId);
  const scroller = useRef<HTMLElement>(null);

  const follow = useCallback<DocumentContext["follow"]>(
    (target) => {
      if (target.kind === "anchor") {
        if (scroller.current) {
          findAnchor(scroller.current, target.name)?.scrollIntoView();
        }
        return;
      }
      const file = files.find((item) => item.path === target.path);
      if (!file) return;
      const { open, toggle } = useMarkdownPreviewStore.getState();
      if (isMarkdownFile(target.path) && !open.has(file.id)) toggle(file.id);
      openFileAt(projectId, file.id, { isDesktop: isDesktopViewport() });
    },
    [files, projectId],
  );
  const context = useMemo<DocumentContext>(() => {
    const byPath = new Map(files.map((file) => [file.path, file.id]));
    return {
      path: path ?? "",
      fileAt: (wanted) => byPath.get(wanted) ?? null,
      follow,
    };
  }, [files, path, follow]);

  // Scrolling the source brings the same place up here. Scroll events don't
  // bubble, so they are caught on their way down to the editor.
  useEffect(() => {
    const source = scroller.current?.parentElement;
    if (!source) return;
    let frame = 0;
    const sync = () => {
      const root = scroller.current;
      const view = getEditorView(group);
      if (!root || !view) return;
      const { scrollTop, scrollHeight, clientHeight } = view.scrollDOM;
      // The line compared moves from the top of the view to its bottom, so
      // both sides start and end together.
      const share = Math.min(
        Math.max(scrollTop / Math.max(scrollHeight - clientHeight, 1), 0),
        1,
      );
      const height = scrollTop + share * clientHeight;
      const block = view.lineBlockAtHeight(height);
      const { doc } = view.state;
      const line =
        doc.lineAt(block.from).number +
        (block.height ? (height - block.top) / block.height : 0);
      const origin = root.getBoundingClientRect().top - root.scrollTop;
      const blocks = [...root.querySelectorAll<HTMLElement>("[data-line]")].map(
        (element) => ({
          line: Number(element.dataset.line),
          top: element.getBoundingClientRect().top - origin,
        }),
      );
      const end = { line: doc.lines + 1, top: root.scrollHeight };
      root.scrollTop =
        offsetOfLine(blocks, line, end) - share * root.clientHeight;
    };
    const onScroll = (event: Event) => {
      if (event.target !== getEditorView(group)?.scrollDOM) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    };
    source.addEventListener("scroll", onScroll, { capture: true });
    return () => {
      source.removeEventListener("scroll", onScroll, { capture: true });
      cancelAnimationFrame(frame);
    };
  }, [group]);

  return (
    <section
      ref={scroller}
      aria-label="Markdown preview"
      tabIndex={0}
      className="bg-background focus-visible:outline-ring min-w-0 flex-1 overflow-y-auto outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 @xl:border-l"
    >
      {text.trim() ? (
        <div className="mx-auto max-w-3xl px-6 py-5">
          <SectionErrorBoundary label="Markdown preview" resetKey={text}>
            <MarkdownDocument text={text} context={context} />
          </SectionErrorBoundary>
        </div>
      ) : (
        <EmptyState icon={FileTextIcon} className="size-full">
          This file is empty. What you write shows here.
        </EmptyState>
      )}
    </section>
  );
};
