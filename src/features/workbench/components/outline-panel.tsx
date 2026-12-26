"use client";

import { ListTreeIcon } from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { isBranchFileKey } from "@/features/branches/store/use-editor-branch";
import { OUTLINE_ICONS } from "@/features/editor/components/outline-icons";
import { useEditor } from "@/features/editor/hooks/use-editor";
import { revealInEditor } from "@/features/editor/lib/editor-bridge";
import { FilterField } from "@/features/preview/components/filter-field";
import { useFile } from "@/features/projects/hooks/use-files";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useActiveOutline } from "../hooks/use-active-outline";
import { currentItem } from "../lib/current-item";
import { showMainView } from "../lib/workspace";

const MAX_INDENT = 6;

const Frame = ({
  fileName,
  children,
}: {
  fileName?: string;
  children: ReactNode;
}) => (
  <div className="flex h-full min-h-0 flex-col">
    <header className="flex h-9 shrink-0 items-center gap-2 border-b px-3">
      <h2 className="label-micro shrink-0">Outline</h2>
      {fileName && (
        <span className="min-w-0 truncate font-mono text-xs" title={fileName}>
          {fileName}
        </span>
      )}
    </header>
    {children}
  </div>
);

/** The functions, types, rules or headings of the open file, to jump to. */
export const OutlinePanel = ({
  projectId,
  isDesktop,
  active,
}: {
  projectId: Id<"projects">;
  isDesktop: boolean;
  /** On screen: only then is the text read as it changes. */
  active: boolean;
}) => {
  const { activeTabId } = useEditor(projectId);
  const outline = useActiveOutline(active);
  const [search, setSearch] = useState({ fileId: "", text: "" });
  const listRef = useRef<HTMLUListElement>(null);

  const fileId = outline?.fileId ?? null;
  const file = useFile(fileId && !isBranchFileKey(fileId) ? fileId : null);
  const fileName = file?.name ?? fileId?.split("/").at(-1);
  // A filter is about one file.
  const text = search.fileId === fileId ? search.text : "";
  const words = text.trim().toLowerCase();
  const shown = useMemo(
    () =>
      (outline?.items ?? []).filter(({ label }) =>
        label.toLowerCase().includes(words),
      ),
    [outline?.items, words],
  );
  const current = outline ? currentItem(outline.items, outline.line) : null;
  const currentIndex = current ? shown.indexOf(current) : -1;

  useEffect(() => {
    if (!active) return;
    const list = listRef.current;
    // Not under someone who is going through the list.
    if (!list || list.contains(document.activeElement)) return;
    list
      .querySelector("[aria-current]")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, currentIndex, fileId]);

  if (!outline || !fileId) {
    return (
      <Frame>
        <EmptyState
          icon={ListTreeIcon}
          action={
            activeTabId && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => showMainView(isDesktop, "code")}
              >
                Show code
              </Button>
            )
          }
        >
          {activeTabId
            ? "The outline is there while the file's code shows."
            : "Open a file to see its functions, types or headings."}
        </EmptyState>
      </Frame>
    );
  }
  if (outline.items.length === 0) {
    return (
      <Frame fileName={fileName}>
        <EmptyState icon={ListTreeIcon}>
          No functions, types, rules or headings in this file.
        </EmptyState>
      </Frame>
    );
  }

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const rows = [
      ...event.currentTarget.querySelectorAll<HTMLElement>("button"),
    ];
    const index = rows.indexOf(document.activeElement as HTMLElement);
    const target = {
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      Home: 0,
      End: rows.length - 1,
    }[event.key];
    if (target === undefined || index === -1) return;
    event.preventDefault();
    rows[Math.min(Math.max(target, 0), rows.length - 1)].focus();
  };
  const stop = Math.max(currentIndex, 0);

  return (
    <Frame fileName={fileName}>
      <div className="flex h-9 shrink-0 items-center px-2 pointer-coarse:h-12">
        <FilterField
          label="Filter outline"
          value={text}
          onChange={(value) => setSearch({ fileId, text: value })}
          className="flex-1"
        />
      </div>
      {shown.length === 0 ? (
        <p role="status" className="text-muted-foreground px-3 py-2 text-xs">
          Nothing in this file is called “{text.trim()}”.
        </p>
      ) : (
        <ul
          ref={listRef}
          aria-label={`Outline of ${fileName ?? "the file"}`}
          onKeyDown={onKeyDown}
          className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2"
        >
          {shown.map((item, index) => {
            const Icon = OUTLINE_ICONS[item.kind];
            const isCurrent = index === currentIndex;
            return (
              <li key={`${item.line}:${item.label}:${index}`}>
                <button
                  type="button"
                  title={item.label}
                  aria-current={isCurrent ? "location" : undefined}
                  tabIndex={index === stop ? 0 : -1}
                  onClick={() => {
                    showMainView(isDesktop, "code");
                    revealInEditor(fileId, { line: item.line });
                  }}
                  style={{
                    // Flat while filtered: what a match is in may not show.
                    paddingLeft:
                      8 + (words ? 0 : Math.min(item.depth, MAX_INDENT) * 12),
                  }}
                  className={cn(
                    "focus-visible:outline-ring flex h-7 w-full items-center gap-2 rounded-sm pr-2 text-left font-mono text-xs outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10",
                    isCurrent
                      ? "bg-muted text-foreground"
                      : "text-foreground/85 hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  <Icon
                    aria-hidden
                    className="text-muted-foreground size-3.5 shrink-0 stroke-[1.5]"
                  />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  <span className="sr-only">, {item.kind}, line</span>
                  <span className="text-faint-foreground shrink-0 text-[11px] tabular-nums">
                    {item.line}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Frame>
  );
};
