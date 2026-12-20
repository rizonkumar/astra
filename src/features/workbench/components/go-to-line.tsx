"use client";

import { CornerDownLeftIcon } from "lucide-react";
import { useState, type FormEvent } from "react";

import {
  getActiveEditorView,
  revealInEditor,
} from "@/features/editor/lib/editor-bridge";
import {
  getTabState,
  useEditorStore,
} from "@/features/editor/store/use-editor-store";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useWorkbenchStore } from "../store/use-workbench-store";
import { useCloseOverlay, WorkbenchDialog } from "./workbench-dialog";

const LINE_PATTERN = /^\s*(\d+)\s*(?:[:,]\s*(\d+)\s*)?$/;

const parseTarget = (value: string, lineCount: number) => {
  const match = LINE_PATTERN.exec(value);
  if (!match) return null;
  const line = Number(match[1]);
  if (line < 1 || line > lineCount) return null;
  return { line, column: match[2] ? Math.max(0, Number(match[2]) - 1) : 0 };
};

const GoToLineContent = ({ projectId }: { projectId: Id<"projects"> }) => {
  const close = useCloseOverlay();
  const initialQuery = useWorkbenchStore((store) => store.overlayQuery);
  const fileId = useEditorStore(
    (store) => getTabState(store.tabs, projectId).activeTabId,
  );
  const cursorLine = useEditorStore((store) => store.cursor?.line ?? 1);
  const [lineCount] = useState(
    () => getActiveEditorView()?.state.doc.lines ?? 0,
  );
  const [value, setValue] = useState(initialQuery);

  const target = parseTarget(value, lineCount);
  const isInvalid = lineCount > 0 && value.trim() !== "" && !target;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!target || !fileId) return;
    close(() => revealInEditor(fileId, target), { movesFocus: true });
  };

  return (
    <form onSubmit={submit} className="flex flex-col">
      <div className="flex h-11 items-center gap-2 border-b px-3.5">
        <span
          aria-hidden
          className="text-muted-foreground font-mono text-[13px]"
        >
          :
        </span>
        <input
          autoFocus
          inputMode="numeric"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={
            lineCount
              ? `Line 1–${lineCount}, optionally :column`
              : "Line number"
          }
          aria-label="Line number"
          aria-invalid={isInvalid}
          aria-describedby="go-to-line-hint"
          className="placeholder:text-muted-foreground h-full min-w-0 flex-1 bg-transparent font-mono text-[13px] outline-hidden"
        />
        <CornerDownLeftIcon
          aria-hidden
          className="text-muted-foreground size-3.5"
        />
      </div>
      <p
        id="go-to-line-hint"
        aria-live="polite"
        className={cn(
          "text-muted-foreground px-3.5 py-2 text-xs tabular-nums",
          isInvalid && "text-destructive",
        )}
      >
        {lineCount === 0
          ? "Open a text file to go to a line."
          : isInvalid
            ? `Enter a line between 1 and ${lineCount}.`
            : target
              ? `Go to line ${target.line}${target.column ? `, column ${target.column + 1}` : ""}.`
              : `Current line ${cursorLine} of ${lineCount}.`}
      </p>
    </form>
  );
};

/** ⌃G: jump to a line (and column) in the active file. */
export const GoToLine = ({ projectId }: { projectId: Id<"projects"> }) => (
  <WorkbenchDialog
    overlay="goToLine"
    title="Go to line"
    description="Type a line number to jump to"
    className="sm:max-w-sm"
  >
    <GoToLineContent projectId={projectId} />
  </WorkbenchDialog>
);
