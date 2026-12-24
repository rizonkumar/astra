"use client";

import {
  BracesIcon,
  CheckIcon,
  ChevronRightIcon,
  FileWarningIcon,
  ListChevronsDownUpIcon,
  ListChevronsUpDownIcon,
  ListFilterIcon,
  ListTreeIcon,
  MoreHorizontalIcon,
  XIcon,
} from "lucide-react";
import {
  memo,
  useDeferredValue,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLiveText } from "@/features/editor/hooks/use-live-text";
import { revealInEditor } from "@/features/editor/lib/editor-bridge";
import {
  formatKeybinding,
  isApplePlatform,
  matchesStroke,
  type KeyStroke,
} from "@/features/keybindings/core";
import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { useDebouncedValue } from "@/features/workbench/hooks/use-debounced-value";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useStableCallback } from "@/hooks/use-stable-callback";
import { formatCount, plural } from "@/lib/format";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { useVisibleRows } from "../hooks/use-visible-rows";
import {
  countLabel,
  isBranch,
  MAX_NODES,
  parseJson,
  pathOf,
  valueToCopy,
  type JsonKind,
  type JsonNode,
  type JsonProblem,
} from "../lib/json";
import {
  cutAround,
  findMatches,
  findTyped,
  levelsOf,
  rowsOf,
  setOpen,
  unfoldedTo,
  type Folds,
  type JsonRow,
} from "../lib/json-rows";
import { ViewBar } from "./view-bar";

const ROW_HEIGHT = 24;
const TOUCH_ROW_HEIGHT = 40;
/** A file with more values than this opens with its deeper ones folded. */
const MAX_UNFOLDED = 300;
const START_LEVEL = 2;
/** The levels the menu offers. */
const MAX_LEVELS = 6;
const INDENT = 14;
/** Deeper rows stay here, so their text keeps some room. */
const MAX_INDENTS = 12;
const MAX_VALUE_CHARS = 200;
const TYPE_AHEAD_MS = 600;
/** Text long enough that reading it at every key would be felt. */
const LONG_TEXT = 100_000;
const LONG_TEXT_DELAY_MS = 250;

const COPY_VALUE: KeyStroke = { key: "C", mod: true };
const COPY_PATH: KeyStroke = { key: "C", mod: true, alt: true };
const FIND: KeyStroke = { key: "F", mod: true };

const VALUE_COLORS: Record<JsonKind, string> = {
  object: "text-faint-foreground",
  array: "text-faint-foreground",
  string: "text-(--syn-string)",
  number: "text-(--syn-number)",
  literal: "text-(--syn-keyword)",
};

const copy = async (text: string, what: string) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`Copied the ${what}`, { id: "json-copy" });
  } catch {
    toast.error("Couldn't reach the clipboard", { id: "json-copy" });
  }
};

/** What a row is called: `name: "flint"`, `scripts: 12 keys`. */
const labelOf = (node: JsonNode) => {
  const value = isBranch(node)
    ? `${node.kind === "object" ? "object" : "list"}, ${countLabel(node)}`
    : node.text.slice(0, MAX_VALUE_CHARS) || "empty text";
  return node.key === null ? value : `${node.key}: ${value}`;
};

const Found = ({
  text,
  search,
  max = Infinity,
}: {
  text: string;
  search: string;
  max?: number;
}) => {
  const { before, match, after } = cutAround(text, search, max);
  return (
    <>
      {before}
      {match && (
        <mark className="bg-foreground/15 text-foreground outline-foreground/30 rounded-[2px] outline outline-1">
          {match}
        </mark>
      )}
      {after}
    </>
  );
};

const Row = memo(function Row({
  row: { node, isOpen, position, siblings },
  id,
  isActive,
  search,
  height,
}: {
  row: JsonRow;
  id: string;
  isActive: boolean;
  search: string;
  height: number;
}) {
  const { key, kind, depth, line, children, text } = node;
  const isList = isBranch(node);
  const canOpen = children.length > 0;
  let value = null;
  if (!isList) {
    value = (
      <>
        {kind === "string" && '"'}
        <Found text={text} search={search} max={MAX_VALUE_CHARS} />
        {kind === "string" && '"'}
      </>
    );
  } else if (!isOpen) {
    const [start, end] = kind === "object" ? ["{", "}"] : ["[", "]"];
    value = canOpen ? (
      <>
        {`${start}…${end} `}
        <span className="tabular-nums">{countLabel(node)}</span>
      </>
    ) : (
      start + end
    );
  } else if (key === null) {
    value = <span className="tabular-nums">{countLabel(node)}</span>;
  }
  return (
    <div
      id={id}
      role="treeitem"
      aria-level={depth + 1}
      aria-posinset={position}
      aria-setsize={siblings}
      aria-expanded={canOpen ? isOpen : undefined}
      aria-selected={isActive}
      aria-label={`${labelOf(node)}, line ${line}`}
      data-row={node.id}
      style={{
        height,
        paddingLeft: 6 + Math.min(depth, MAX_INDENTS) * INDENT,
      }}
      className={cn(
        "group/row hover:bg-muted/50 flex cursor-pointer items-center gap-1 pr-1 select-none",
        isActive &&
          "bg-muted hover:bg-muted group-focus-visible/tree:outline-ring group-focus-visible/tree:outline-2 group-focus-visible/tree:-outline-offset-2",
      )}
    >
      <span
        data-chevron={canOpen || undefined}
        className="text-muted-foreground flex size-4 shrink-0 items-center justify-center pointer-coarse:h-full pointer-coarse:w-7"
      >
        {canOpen && (
          <ChevronRightIcon className={cn("size-3.5", isOpen && "rotate-90")} />
        )}
      </span>
      {key !== null && (
        <span
          className={cn(
            "max-w-[60%] min-w-0 shrink-0 truncate",
            typeof key === "string"
              ? "text-(--syn-property)"
              : "text-faint-foreground tabular-nums",
          )}
        >
          {typeof key === "string" ? (
            <Found text={key || '""'} search={search} max={MAX_VALUE_CHARS} />
          ) : (
            key
          )}
          <span className="text-muted-foreground">:</span>
        </span>
      )}
      <span
        title={
          text.length > 40 ? text.slice(0, MAX_VALUE_CHARS * 3) : undefined
        }
        className={cn("min-w-0 flex-1 truncate", VALUE_COLORS[kind])}
      >
        {value}
      </span>
      <button
        type="button"
        data-more
        // The tree is one stop for the keyboard; its keys do the same.
        tabIndex={-1}
        aria-label={`More for ${key ?? "the whole file"}`}
        className={cn(
          "text-muted-foreground hover:text-foreground flex h-full w-6 shrink-0 items-center justify-center opacity-0 group-hover/row:opacity-100 pointer-coarse:w-10 pointer-coarse:opacity-100",
          isActive && "opacity-100",
        )}
      >
        <MoreHorizontalIcon className="size-3.5" />
      </button>
    </div>
  );
});

interface GoodTree {
  root: JsonNode;
  nodes: number;
  isCut: boolean;
  /** What it was read from. */
  text: string;
}

const JsonTree = ({
  fileId,
  name,
  tree,
  problem,
}: {
  fileId: Id<"files">;
  name: string;
  tree: GoodTree;
  /** Why the text as it is now can't be read: `tree` is from before. */
  problem: JsonProblem | null;
}) => {
  const { root, text } = tree;
  const treeId = useId();
  const treeRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const isTouch = useMediaQuery("(pointer: coarse)");
  const height = isTouch ? TOUCH_ROW_HEIGHT : ROW_HEIGHT;

  const [folds, setFolds] = useState(() =>
    unfoldedTo(tree.nodes > MAX_UNFOLDED ? START_LEVEL : Infinity),
  );
  const [typed, setTyped] = useState("");
  const search = useDeferredValue(typed);
  const matches = useMemo(() => findMatches(root, search), [root, search]);
  /** A filter opens what it finds; the folds from before come back after it. */
  const [found, setFound] = useState<{ search: string; folds: Folds }>({
    search: "",
    folds: unfoldedTo(Infinity),
  });
  const foundFolds = useMemo(
    () => (found.search === search ? found.folds : unfoldedTo(Infinity)),
    [found, search],
  );
  const shownFolds = matches ? foundFolds : folds;
  const changeFolds = (next: Folds) =>
    matches ? setFound({ search, folds: next }) : setFolds(next);

  const rows = useMemo(
    () => rowsOf(root, shownFolds, matches),
    [root, shownFolds, matches],
  );
  const places = useMemo(
    () => new Map(rows.map(({ node }, index) => [node.id, index])),
    [rows],
  );
  const levels = useMemo(() => levelsOf(root, MAX_LEVELS), [root]);
  const { scroller, from, to } = useVisibleRows(rows.length, height);

  const [activeId, setActiveId] = useState("");
  /** The active row, or the one it is folded into or was taken out of. */
  let shownId = activeId;
  while (shownId && !places.has(shownId)) {
    shownId = shownId.slice(0, shownId.lastIndexOf("/"));
  }
  const active = places.get(shownId) ?? -1;
  const activeNode = rows[active]?.node;

  const moveTo = (index: number) => {
    const next = rows[index];
    const view = scroller.current;
    if (!next || !view) return;
    setActiveId(next.node.id);
    const top = index * height;
    const bottom = top + height - view.clientHeight;
    if (top < view.scrollTop) view.scrollTo({ top });
    else if (bottom > view.scrollTop) view.scrollTo({ top: bottom });
  };

  const goTo = (node: JsonNode) => {
    const lineStart =
      Math.max(
        text.lastIndexOf("\n", node.start - 1),
        text.lastIndexOf("\r", node.start - 1),
      ) + 1;
    revealInEditor(fileId, {
      line: node.line,
      column: node.start > 0 ? node.start - lineStart : 0,
      // Text that changed since may have moved the line.
      ...(problem && {
        lines: [
          text.slice(node.start > 0 ? lineStart : 0).split(/\r|\n/, 1)[0],
        ],
      }),
    });
  };
  const copyValue = (node: JsonNode) =>
    void copy(valueToCopy(node, text), "value");
  const copyPath = (node: JsonNode) => void copy(pathOf(node), "path");
  const toggle = ({ node, isOpen }: JsonRow) =>
    changeFolds(setOpen([node], !isOpen, shownFolds, matches));

  const rowAt = (target: EventTarget) => {
    const element =
      target instanceof Element && target.closest<HTMLElement>("[data-row]");
    const index = element ? places.get(element.dataset.row ?? "") : undefined;
    return index === undefined ? null : rows[index];
  };

  const handleClick = (event: MouseEvent<HTMLElement>) => {
    const row = rowAt(event.target);
    if (!row) return;
    const target = event.target as Element;
    const more = target.closest("[data-more]");
    if (more) {
      // One menu for the whole tree, where a right click would open it.
      const { left, bottom } = more.getBoundingClientRect();
      more.dispatchEvent(
        new window.MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: left,
          clientY: bottom,
        }),
      );
      return;
    }
    setActiveId(row.node.id);
    if (target.closest("[data-chevron]")) toggle(row);
    else goTo(row.node);
  };

  const typeAhead = useRef({ text: "", at: 0 });
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (isComposingKey(event.nativeEvent)) return;
    const apple = isApplePlatform();
    const row = rows[active];
    if (matchesStroke(event.nativeEvent, FIND, apple)) {
      // The browser's own search only sees the rows in view.
      event.preventDefault();
      event.stopPropagation();
      fieldRef.current?.focus();
      fieldRef.current?.select();
      return;
    }
    if (!row) return;
    const { node, isOpen } = row;
    if (matchesStroke(event.nativeEvent, COPY_VALUE, apple)) {
      event.preventDefault();
      return copyValue(node);
    }
    if (matchesStroke(event.nativeEvent, COPY_PATH, apple)) {
      event.preventDefault();
      if (node.parent) copyPath(node);
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    const isTyping = event.timeStamp - typeAhead.current.at < TYPE_AHEAD_MS;
    const page = Math.max(
      1,
      Math.floor((scroller.current?.clientHeight ?? height) / height) - 1,
    );
    switch (event.key) {
      case "ArrowDown":
        moveTo(active + 1);
        break;
      case "ArrowUp":
        moveTo(active - 1);
        break;
      case "PageDown":
        moveTo(Math.min(active + page, rows.length - 1));
        break;
      case "PageUp":
        moveTo(Math.max(active - page, 0));
        break;
      case "Home":
        moveTo(0);
        break;
      case "End":
        moveTo(rows.length - 1);
        break;
      case "ArrowRight":
        if (isOpen) moveTo(active + 1);
        else toggle(row);
        break;
      case "ArrowLeft":
        if (isOpen) toggle(row);
        else if (node.parent) moveTo(places.get(node.parent.id) ?? -1);
        break;
      case "Enter":
        goTo(node);
        break;
      case "Escape":
        if (!typed) return;
        setTyped("");
        break;
      case "*":
        changeFolds(
          setOpen(node.parent?.children ?? [node], true, shownFolds, matches),
        );
        break;
      default: {
        if (event.key === " " && !isTyping) {
          toggle(row);
          break;
        }
        if (event.key.length !== 1) return;
        const next = (isTyping ? typeAhead.current.text : "") + event.key;
        typeAhead.current = { text: next, at: event.timeStamp };
        moveTo(findTyped(rows, active, next));
      }
    }
    event.preventDefault();
  };

  const focusTree = () => {
    const first = rows.findIndex(({ node }) => matches?.hits.has(node));
    if (first !== -1) moveTo(first);
    treeRef.current?.focus();
  };

  /** The row a finger or the mouse went down on; the menu is about it. */
  const pressed = useRef<string | null>(null);
  const notePressed = useStableCallback((target: EventTarget) => {
    pressed.current = rowAt(target)?.node.id ?? null;
  });
  /** What the menu does once it has closed and lets go of the focus. */
  const afterMenu = useRef<(() => void) | null>(null);

  const total = matches?.hits.size ?? null;
  const hasFolds = levels > 0;
  /** The level everything is unfolded to, if it is one of the menu's. */
  let levelNow: number | null = null;
  if (shownFolds.flipped.size === 0) {
    if (shownFolds.level <= levels) levelNow = shownFolds.level;
    else if (levels < MAX_LEVELS) levelNow = levels;
  }
  const shortcut = (stroke: KeyStroke) =>
    isTouch ? null : (
      <ContextMenuShortcut>
        {formatKeybinding(stroke, isApplePlatform())}
      </ContextMenuShortcut>
    );

  return (
    <div className="flex size-full min-w-0 flex-col">
      <ViewBar label="Tree">
        <div className="bg-muted/40 focus-within:outline-ring flex h-6 min-w-0 flex-1 items-center gap-1.5 rounded-sm border pl-2 focus-within:outline-2 focus-within:-outline-offset-1 pointer-coarse:h-9">
          <ListFilterIcon
            aria-hidden
            className="text-faint-foreground size-3.5 shrink-0 stroke-[1.5]"
          />
          <input
            ref={fieldRef}
            type="text"
            aria-label="Filter by key or value"
            aria-controls={treeId}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="Filter keys and values"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => {
              if (isComposingKey(event.nativeEvent)) return;
              if (event.key === "Escape") {
                if (typed) setTyped("");
                else focusTree();
              } else if (event.key === "ArrowDown" || event.key === "Enter") {
                if (rows.length > 0) focusTree();
              } else return;
              event.preventDefault();
            }}
            className="placeholder:text-faint-foreground min-w-0 flex-1 bg-transparent text-xs outline-none pointer-coarse:text-base"
          />
          {total !== null && (
            <span
              aria-hidden
              className="text-faint-foreground shrink-0 font-mono text-[11px] tabular-nums"
            >
              {formatCount(total)}
            </span>
          )}
          {typed && (
            <button
              type="button"
              aria-label="Clear filter"
              onClick={() => {
                setTyped("");
                fieldRef.current?.focus();
              }}
              className="text-faint-foreground hover:text-foreground focus-visible:outline-ring mr-0.5 flex size-5 shrink-0 items-center justify-center rounded-xs focus-visible:outline-2 pointer-coarse:mr-0 pointer-coarse:size-9"
            >
              <XIcon className="size-3.5" />
            </button>
          )}
        </div>
        <p role="status" className="sr-only">
          {total !== null && plural(total, "match", "matches")}
        </p>
        <IconButton
          label="Fold all"
          disabled={!hasFolds}
          className="size-6 pointer-coarse:size-10"
          onClick={() => changeFolds(unfoldedTo(1))}
        >
          <ListChevronsDownUpIcon />
        </IconButton>
        <IconButton
          label="Unfold all"
          disabled={!hasFolds}
          className="size-6 pointer-coarse:size-10"
          onClick={() => changeFolds(unfoldedTo(Infinity))}
        >
          <ListChevronsUpDownIcon />
        </IconButton>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Unfold to a level"
              title="Unfold to a level"
              disabled={!hasFolds}
              className="text-muted-foreground hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground size-6 rounded-sm pointer-coarse:size-10 [&_svg:not([class*='size-'])]:size-4"
            >
              <ListTreeIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40">
            {Array.from({ length: levels }, (_, index) => index + 1).map(
              (level) => (
                <DropdownMenuItem
                  key={level}
                  aria-current={levelNow === level || undefined}
                  onSelect={() => changeFolds(unfoldedTo(level))}
                >
                  {level === 1 ? "1 level" : `${level} levels`}
                  {levelNow === level && (
                    <CheckIcon
                      aria-hidden
                      className="ml-auto size-3.5 stroke-[1.5]"
                    />
                  )}
                </DropdownMenuItem>
              ),
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </ViewBar>

      <div
        ref={scroller}
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain"
      >
        {matches && rows.length === 0 && (
          <EmptyState icon={ListFilterIcon} size="inline" className="px-3 py-3">
            No key or value matches.
          </EmptyState>
        )}
        <ContextMenu
          onOpenChange={(open) => {
            if (!open) return;
            if (pressed.current !== null) setActiveId(pressed.current);
            pressed.current = null;
          }}
        >
          <ContextMenuTrigger asChild disabled={rows.length === 0}>
            <div
              ref={treeRef}
              id={treeId}
              role="tree"
              aria-label={`Contents of ${name}`}
              aria-activedescendant={
                active >= from && active < to
                  ? `${treeId}-${active}`
                  : undefined
              }
              tabIndex={rows.length > 0 ? 0 : -1}
              onClick={handleClick}
              onKeyDown={handleKeyDown}
              onPointerDown={(event) => notePressed(event.target)}
              onContextMenu={(event) => notePressed(event.target)}
              style={{
                height: rows.length * height,
                paddingTop: from * height,
              }}
              className="group/tree font-mono text-xs outline-none"
            >
              {rows.slice(from, to).map((row, offset) => (
                <Row
                  key={row.node.id}
                  row={row}
                  id={`${treeId}-${from + offset}`}
                  isActive={from + offset === active}
                  search={search}
                  height={height}
                />
              ))}
            </div>
          </ContextMenuTrigger>
          <ContextMenuContent
            className="w-56"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              const run = afterMenu.current;
              afterMenu.current = null;
              if (run) run();
              else treeRef.current?.focus({ preventScroll: true });
            }}
          >
            {activeNode && (
              <>
                <ContextMenuItem
                  onSelect={() => {
                    afterMenu.current = () => goTo(activeNode);
                  }}
                >
                  Go to line {activeNode.line}
                  {!isTouch && <ContextMenuShortcut>↵</ContextMenuShortcut>}
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => copyValue(activeNode)}>
                  Copy value
                  {shortcut(COPY_VALUE)}
                </ContextMenuItem>
                {activeNode.parent && (
                  <ContextMenuItem onSelect={() => copyPath(activeNode)}>
                    Copy path
                    {shortcut(COPY_PATH)}
                  </ContextMenuItem>
                )}
                {activeNode.children.length > 0 && (
                  <>
                    <ContextMenuSeparator />
                    <ContextMenuItem onSelect={() => toggle(rows[active])}>
                      {rows[active].isOpen ? "Fold" : "Unfold"}
                    </ContextMenuItem>
                  </>
                )}
              </>
            )}
          </ContextMenuContent>
        </ContextMenu>
      </div>

      {(problem || tree.isCut) && (
        <div className="text-muted-foreground shrink-0 border-t px-3 py-1.5 text-xs leading-5">
          {problem ? (
            <>
              <button
                type="button"
                onClick={() => revealInEditor(fileId, { line: problem.line })}
                className="text-foreground focus-visible:outline-ring rounded-xs underline-offset-2 outline-none hover:underline focus-visible:outline-2 pointer-coarse:py-2"
              >
                Line {problem.line}
              </button>
              : {problem.message}.{" "}
              <span role="status">This is how it last looked.</span>
            </>
          ) : (
            `Shows the first ${formatCount(MAX_NODES)} values of this file.`
          )}
        </div>
      )}
    </div>
  );
};

/** A JSON file as a tree, following its editors as they change it. */
export const JsonView = ({
  fileId,
  name,
  saved,
}: {
  fileId: Id<"files">;
  name: string;
  /** The file's saved text. */
  saved: string;
}) => {
  const live = useLiveText(fileId, saved);
  const settled = useDebouncedValue(live, LONG_TEXT_DELAY_MS);
  const text = useDeferredValue(live.length > LONG_TEXT ? settled : live);
  const parsed = useMemo(() => parseJson(text), [text]);
  /** The last text that could be read: half-typed values don't empty the tree. */
  const [good, setGood] = useState<GoodTree | null>(null);
  if (parsed.root && good?.root !== parsed.root) setGood({ ...parsed, text });

  if (!parsed.root && !parsed.problem) {
    return (
      <EmptyState icon={BracesIcon} className="size-full">
        This file is empty. What you write shows here.
      </EmptyState>
    );
  }
  if (!good) {
    const { problem } = parsed;
    // `setGood` above is about to render again.
    if (!problem) return null;
    return (
      <EmptyState
        icon={FileWarningIcon}
        title="This JSON can't be read"
        className="size-full"
        action={
          <Button
            variant="outline"
            size="sm"
            className="pointer-coarse:h-10"
            onClick={() => revealInEditor(fileId, { line: problem.line })}
          >
            Go to line {problem.line}
          </Button>
        }
      >
        Line {problem.line}: {problem.message}.
      </EmptyState>
    );
  }
  return (
    <JsonTree
      fileId={fileId}
      name={name}
      tree={good}
      problem={parsed.problem ?? null}
    />
  );
};
