"use client";

import {
  CheckIcon,
  CopyIcon,
  FileInputIcon,
  ListOrderedIcon,
  TextCursorInputIcon,
  WrapTextIcon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useCopy } from "@/hooks/use-copy";
import { cn } from "@/lib/utils";

import { useCodeActions } from "./code-actions";

const toolClass =
  "text-faint-foreground hover:text-foreground hover:bg-muted size-6 rounded-sm pointer-coarse:size-9";

const applyStatusText = (apply: "idle" | "busy" | "done") => {
  if (apply === "busy") return "Applying";
  return apply === "done" ? "Applied" : "";
};

/** Shown on hover and focus with a mouse, always with touch. */
export const BlockTools = ({
  code,
  path,
  incomplete,
  wrap,
  onWrap,
  lineNumbers,
  onLineNumbers,
}: {
  code: string;
  path: string | null;
  incomplete: boolean;
  wrap: boolean;
  onWrap: () => void;
  lineNumbers: boolean;
  onLineNumbers: () => void;
}) => {
  const actions = useCodeActions();
  const { copied, copy } = useCopy();
  const [apply, setApply] = useState<"idle" | "busy" | "done">("idle");

  useEffect(() => {
    if (apply !== "done") return;
    const timer = window.setTimeout(() => setApply("idle"), 2000);
    return () => window.clearTimeout(timer);
  }, [apply]);

  // The project path the block's path names (it may be a shorter suffix).
  const filePath = path && actions ? actions.resolveFile(path) : undefined;
  const busy = incomplete || actions?.streaming === true;
  const canApply = Boolean(path && actions?.applyCode);

  const runApply = async () => {
    if (!path || !actions?.applyCode) return;
    setApply("busy");
    try {
      await actions.applyCode(path, code);
      setApply("done");
    } catch {
      // The caller reports a failed apply (its own toast); the button just resets.
      setApply("idle");
    }
  };

  return (
    <div
      className={cn(
        "flex shrink-0 items-center gap-0.5 font-sans opacity-0 transition-opacity duration-(--duration-fast) group-focus-within/code:opacity-100 group-hover/code:opacity-100 pointer-coarse:opacity-100",
        (copied || apply !== "idle") && "opacity-100",
      )}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label="Line numbers"
        title={lineNumbers ? "Hide line numbers" : "Show line numbers"}
        aria-pressed={lineNumbers}
        onClick={onLineNumbers}
        className={cn(
          toolClass,
          // On a phone, a file's name needs the room more.
          path && "@max-[24rem]/code:hidden",
          lineNumbers && "bg-muted text-foreground",
        )}
      >
        <ListOrderedIcon />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label="Wrap long lines"
        title={wrap ? "Scroll long lines" : "Wrap long lines"}
        aria-pressed={wrap}
        onClick={onWrap}
        className={cn(toolClass, wrap && "bg-muted text-foreground")}
      >
        <WrapTextIcon />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        aria-label={copied ? "Copied" : "Copy code"}
        title="Copy code"
        onClick={() => void copy(code)}
        className={cn(
          toolClass,
          "w-auto min-w-6 gap-1 px-1 text-[11px] font-normal has-[>svg]:px-1 pointer-coarse:min-w-9",
          copied && "text-foreground",
        )}
      >
        {copied ? (
          <CheckIcon className="size-3.5" />
        ) : (
          <CopyIcon className="size-3.5" />
        )}
        {copied && <span>Copied</span>}
      </Button>
      {actions?.insertCode && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          disabled={busy}
          aria-label="Insert at the cursor"
          title={busy ? "Wait for the reply to finish" : "Insert at the cursor"}
          onClick={() => actions.insertCode?.(code)}
          className={toolClass}
        >
          <TextCursorInputIcon />
        </Button>
      )}
      {filePath && actions && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={`Open ${filePath}`}
          title="Open file"
          onClick={() => actions.openFile(filePath)}
          className={toolClass}
        >
          <FileInputIcon />
        </Button>
      )}
      {canApply && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={busy || apply === "busy"}
          aria-busy={apply === "busy"}
          title={
            busy
              ? "Wait for the reply to finish"
              : `Write this block to ${path} for review`
          }
          onClick={() => void runApply()}
          className="text-muted-foreground hover:text-foreground hover:bg-muted ml-0.5 h-6 gap-1 rounded-sm px-2 text-[11px] font-medium pointer-coarse:h-9"
        >
          {apply === "busy" && <Spinner className="size-3" />}
          {apply === "done" && <CheckIcon className="size-3.5" />}
          {apply === "done" ? "Applied" : "Apply"}
        </Button>
      )}
      <span role="status" className="sr-only">
        {applyStatusText(apply)}
      </span>
    </div>
  );
};
