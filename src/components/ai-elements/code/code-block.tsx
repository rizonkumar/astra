"use client";

import {
  CheckIcon,
  CopyIcon,
  FileInputIcon,
  ListOrderedIcon,
  WrapTextIcon,
} from "lucide-react";
import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

import { useCodeActions } from "./code-actions";
import {
  collapseState,
  COLLAPSED_LINES,
  diffLineKind,
  type CodeLanguage,
  type DiffLineKind,
} from "./fence";
import type { HighlightedLine } from "./highlight";
import {
  useCodeBlockPreferences,
  useCodeFontSize,
  useHydrateCodePreferences,
} from "./use-code-preferences";
import { useHighlight } from "./use-highlight";

/** The block's surface: one step off the reply's ground, in every theme. */
const SURFACE = "color-mix(in oklab, var(--muted) 45%, var(--background))";

const DIFF_LINE: Record<Exclude<DiffLineKind, null>, string> = {
  add: "bg-diff-add/14 text-diff-add",
  del: "bg-diff-del/14 text-diff-del",
  hunk: "bg-muted/60 text-muted-foreground",
  meta: "text-faint-foreground",
};

const toolClass =
  "text-faint-foreground hover:text-foreground hover:bg-muted size-6 rounded-sm pointer-coarse:size-9";

export interface CodeBlockProps {
  code: string;
  language: CodeLanguage | null;
  /** The fence's own language word, shown when no known language matched. */
  languageName?: string | null;
  /** A project path the block is for, from the fence or the line above it. */
  path?: string | null;
  /** The fence is still open: the reply is streaming into this block. */
  incomplete?: boolean;
}

/**
 * A fenced code block in a reply: a quiet header (language or file path,
 * then line numbers, wrap, copy, and for files Open / Apply), syntax colour
 * from the active theme, long blocks collapsed to `COLLAPSED_LINES` lines.
 */
export const CodeBlock = memo(
  ({
    code,
    language,
    languageName,
    path,
    incomplete = false,
  }: CodeBlockProps) => {
    useHydrateCodePreferences();
    const lines = useHighlight(code, language);
    const fontSize = useCodeFontSize();
    const lineNumbers = useCodeBlockPreferences((store) => store.lineNumbers);
    const toggleLineNumbers = useCodeBlockPreferences(
      (store) => store.toggleLineNumbers,
    );
    const [wrap, setWrap] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const collapse = collapseState(lines.length, expanded);
    const preRef = useRef<HTMLPreElement>(null);
    const isDiff = language?.id === "diff";

    // A collapsed block that is still streaming follows its newest lines;
    // once the fence closes it shows the top again, with "Show all".
    useLayoutEffect(() => {
      const pre = preRef.current;
      if (!pre || !collapse.collapsed) return;
      pre.scrollTop = incomplete ? pre.scrollHeight : 0;
    }, [incomplete, collapse.collapsed, lines.length]);

    const label = path ? (
      <PathLabel path={path} />
    ) : (
      <span className="truncate">
        {language?.label ?? languageName ?? "text"}
      </span>
    );

    const style = {
      "--code-size": `${fontSize}px`,
      "--code-lh": `calc(var(--code-size) * var(--editor-line-height, 1.6))`,
      backgroundColor: SURFACE,
    } as CSSProperties;

    return (
      <figure
        className="group/code relative my-3 min-w-0 overflow-hidden rounded-lg"
        style={style}
        data-language={language?.id ?? "text"}
      >
        <figcaption className="text-faint-foreground flex h-8 min-w-0 items-center gap-2 pr-1 pl-3 font-mono text-[11px] pointer-coarse:h-11">
          <span className="flex min-w-0 flex-1 items-center">{label}</span>
          <BlockTools
            code={code}
            path={path ?? null}
            incomplete={incomplete}
            wrap={wrap}
            onWrap={() => setWrap(!wrap)}
            lineNumbers={lineNumbers}
            onLineNumbers={toggleLineNumbers}
          />
        </figcaption>
        <div className="relative">
          <pre
            ref={preRef}
            tabIndex={-1}
            className={cn(
              "overflow-x-auto overscroll-x-contain pb-2.5 font-mono outline-none",
              collapse.collapsed && "overflow-y-hidden",
            )}
            style={{
              fontSize: "var(--code-size)",
              lineHeight: "var(--code-lh)",
              maxHeight: collapse.collapsed
                ? `calc(${COLLAPSED_LINES} * var(--code-lh) + 0.625rem)`
                : undefined,
            }}
          >
            <code className={cn("block", wrap ? "w-full" : "w-max min-w-full")}>
              <Lines
                lines={lines}
                wrap={wrap}
                lineNumbers={lineNumbers}
                diff={isDiff}
              />
            </code>
          </pre>
          {collapse.collapsed && !incomplete && (
            <div
              className="absolute inset-x-0 bottom-0 flex h-20 items-end justify-center pb-2"
              style={{
                backgroundImage: `linear-gradient(to bottom, transparent, ${SURFACE} 70%)`,
              }}
            >
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setExpanded(true)}
                className="text-muted-foreground hover:text-foreground bg-background/60 hover:bg-muted rounded-full px-3 font-sans text-xs backdrop-blur-[2px] pointer-coarse:h-10"
              >
                Show all {lines.length} lines
              </Button>
            </div>
          )}
          {collapse.collapsible && expanded && !incomplete && (
            <div className="flex justify-center pb-2">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setExpanded(false)}
                className="text-faint-foreground hover:text-foreground rounded-full px-3 font-sans text-xs pointer-coarse:h-10"
              >
                Show less
              </Button>
            </div>
          )}
        </div>
      </figure>
    );
  },
);
CodeBlock.displayName = "CodeBlock";

/** "src/app/" faint, "page.tsx" brighter; the folders give way first. */
const PathLabel = ({ path }: { path: string }) => {
  const slash = path.lastIndexOf("/");
  const folder = slash === -1 ? "" : path.slice(0, slash + 1);
  const name = path.slice(slash + 1);
  return (
    <span className="flex min-w-0 items-center" title={path}>
      {folder && <span className="min-w-0 truncate">{folder}</span>}
      <span className="text-muted-foreground shrink-0 truncate">{name}</span>
    </span>
  );
};

const Lines = memo(
  ({
    lines,
    wrap,
    lineNumbers,
    diff,
  }: {
    lines: HighlightedLine[];
    wrap: boolean;
    lineNumbers: boolean;
    diff: boolean;
  }) => {
    const digits = String(lines.length).length;
    return lines.map((tokens, index) => {
      const kind = diff ? diffLineKind(tokenText(tokens)) : null;
      return (
        <span
          key={index}
          className={cn("flex min-h-(--code-lh)", kind && DIFF_LINE[kind])}
        >
          {lineNumbers && (
            <span
              aria-hidden
              className="text-faint-foreground/70 sticky left-0 shrink-0 pr-3 pl-3 text-right tabular-nums select-none"
              style={{
                width: `calc(${digits}ch + 1.5rem)`,
                backgroundColor: kind ? undefined : SURFACE,
              }}
            >
              {index + 1}
            </span>
          )}
          <span
            className={cn(
              "min-w-0 flex-1 pr-3",
              !lineNumbers && "pl-3",
              wrap
                ? "[overflow-wrap:anywhere] break-words whitespace-pre-wrap"
                : "whitespace-pre",
            )}
          >
            {renderTokens(tokens)}
          </span>
        </span>
      );
    });
  },
);
Lines.displayName = "CodeLines";

const tokenText = (tokens: HighlightedLine) =>
  tokens.map(([text]) => text).join("");

const renderTokens = (tokens: HighlightedLine): ReactNode =>
  tokens.map(([text, className], index) =>
    className ? (
      <span key={index} className={className}>
        {text}
      </span>
    ) : (
      text
    ),
  );

/** Shown on hover and focus with a mouse, always with touch. */
const BlockTools = ({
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
  const [copied, setCopied] = useState(false);
  const [apply, setApply] = useState<"idle" | "busy" | "done">("idle");

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);
  useEffect(() => {
    if (apply !== "done") return;
    const timer = window.setTimeout(() => setApply("idle"), 2000);
    return () => window.clearTimeout(timer);
  }, [apply]);

  const copy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
  };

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
        className={cn(toolClass, lineNumbers && "bg-muted text-foreground")}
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
        onClick={() => void copy()}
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
    </div>
  );
};
