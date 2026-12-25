"use client";

import { useEffect, useId, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { TextSkeleton } from "@/components/skeletons";
import { Textarea } from "@/components/ui/textarea";
import { VersionDiff } from "@/features/history/components/version-diff";
import {
  useCloseOverlay,
  WorkbenchDialog,
} from "@/features/workbench/components/workbench-dialog";

import { getActiveEditor } from "../lib/editor-bridge";

/** What the editor had when the dialog opened: the selection, or the file. */
const readEditor = () => {
  const editor = getActiveEditor();
  if (!editor) return null;
  const { view, fileId } = editor;
  const { main } = view.state.selection;
  const whole = main.empty;
  const from = whole ? 0 : main.from;
  const to = whole ? view.state.doc.length : main.to;
  return {
    fileId,
    whole,
    from,
    to,
    text: view.state.sliceDoc(from, to),
    readOnly: view.state.readOnly,
  };
};

const lineFeeds = (text: string) => text.replace(/\r\n?/g, "\n");

const CompareContent = () => {
  const close = useCloseOverlay();
  const fieldId = useId();
  const [source] = useState(readEditor);
  /** Undefined while the browser reads it, null when it wouldn't or was empty. */
  const [clipboard, setClipboard] = useState<string | null>();
  const [pasted, setPasted] = useState("");

  useEffect(() => {
    let current = true;
    const read = async () => {
      let text: string | null = null;
      try {
        text = await navigator.clipboard.readText();
      } catch {
        // Not allowed, or a browser without it: it can be pasted instead.
      }
      if (current) setClipboard(text ? lineFeeds(text) : null);
    };
    void read();
    return () => {
      current = false;
    };
  }, []);

  if (!source) {
    return (
      <p className="text-muted-foreground text-[13px]">
        Open a file first, then compare.
      </p>
    );
  }
  if (clipboard === undefined)
    return <TextSkeleton className="py-2" label="Reading the clipboard" />;
  if (clipboard === null) {
    return (
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (pasted) setClipboard(lineFeeds(pasted));
        }}
      >
        <div className="flex flex-col gap-2">
          <Label htmlFor={fieldId}>Text to compare with</Label>
          <Textarea
            id={fieldId}
            autoFocus
            spellCheck={false}
            value={pasted}
            onChange={(event) => setPasted(event.target.value)}
            aria-describedby={`${fieldId}-hint`}
            className="max-h-[40dvh] min-h-36 resize-none font-mono text-xs"
          />
          <p
            id={`${fieldId}-hint`}
            className="text-muted-foreground text-xs leading-relaxed"
          >
            The clipboard is empty or your browser keeps it private, so paste
            the text here.
          </p>
        </div>
        <DialogFooter>
          <Button type="submit" disabled={!pasted}>
            Compare
          </Button>
        </DialogFooter>
      </form>
    );
  }

  const what = source.whole ? "file" : "selection";
  const replace = () => {
    const editor = getActiveEditor();
    const { from, to, text, fileId } = source;
    if (
      editor?.fileId !== fileId ||
      editor.view.state.sliceDoc(from, to) !== text
    ) {
      toast.error("The file changed meanwhile. Compare again.");
      return;
    }
    editor.view.dispatch({
      changes: { from, to, insert: clipboard },
      userEvent: "input.paste",
    });
    editor.view.focus();
  };

  return (
    <>
      <div className="bg-background min-h-0 overflow-y-auto rounded-md border">
        <VersionDiff
          before={source.text}
          after={clipboard}
          words={{
            summary: "In the clipboard:",
            table: `Changes from the ${what} to the clipboard`,
            same: `The clipboard is the same as the ${what}.`,
          }}
        />
      </div>
      {!source.readOnly && clipboard !== source.text && (
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => close(replace, { movesFocus: true })}
          >
            Replace the {what} with the clipboard
          </Button>
        </DialogFooter>
      )}
    </>
  );
};

/** The open file, or what is selected in it, against what was copied. */
export const CompareClipboardDialog = () => (
  <WorkbenchDialog
    overlay="compareWithClipboard"
    variant="dialog"
    title="Compare with clipboard"
    description="Added lines are only in the clipboard, removed ones only in the editor."
    className="flex max-h-[85dvh] flex-col sm:max-w-3xl"
  >
    <CompareContent />
  </WorkbenchDialog>
);
