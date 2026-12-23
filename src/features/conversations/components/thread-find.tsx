"use client";

import { ChevronDownIcon, ChevronUpIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useStickToBottomContext } from "use-stick-to-bottom";

import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useStableCallback } from "@/hooks/use-stable-callback";

import type { ThreadMessages } from "../hooks/use-conversations";
import {
  canHighlight,
  FIND_REGION,
  FIND_STYLES,
  findRanges,
  paintMatches,
  revealInside,
} from "../lib/find-dom";
import { describeFind, stepMatch } from "../lib/find-text";
import { markMessage, scrollThreadTo } from "../lib/thread-scroll";

/** After typing stops. */
const TYPING_MS = 100;
/** A streaming reply changes many times a second. */
const CHANGES_MS = 200;
/** Room kept free around a match: the bar covers the top. */
const COVERED_TOP = 72;
const COVERED_BOTTOM = 24;

const NOTHING = {
  query: "",
  oldestId: undefined as string | undefined,
  count: 0,
  current: -1,
};

/**
 * Finds `query` in the prompts and replies on the page, and again whenever
 * they change. Loads the rest of the thread while there is a query.
 */
const useFind = (query: string, thread: ThreadMessages) => {
  const stick = useStickToBottomContext();
  const { contentRef, scrollRef, escapedFromLock, stopScroll } = stick;
  const { messages, canLoadEarlier, loadingEarlier, loadEarlier } = thread;
  const oldestId = messages[0]?._id;
  const [result, setResult] = useState(NOTHING);

  const barRef = useRef<HTMLDivElement>(null);
  const ranges = useRef<Range[]>([]);
  /** Matches per region, so a streaming reply is the only one read again. */
  const known = useRef({ query: "", regions: new Map<Element, Range[]>() });
  /** Which match is shown: the nth of its region. */
  const shown = useRef<{ region: Element; nth: number } | null>(null);
  /** Where the shown match sits on screen, until the user scrolls. */
  const heldTop = useRef<number | null>(null);

  const topOf = (range: Range, scroller: HTMLElement) =>
    range.getBoundingClientRect().top - scroller.getBoundingClientRect().top;

  const show = (index: number) => {
    const range = ranges.current[index];
    const scroller = scrollRef.current;
    // Collapsed: its text just changed, and it is about to be found again.
    if (!range || range.collapsed || !scroller) return;
    revealInside(range, scroller);
    const { height } = range.getBoundingClientRect();
    const top = topOf(range, scroller);
    const inView =
      top >= COVERED_TOP &&
      top + height <= scroller.clientHeight - COVERED_BOTTOM;
    scrollThreadTo(
      stick,
      inView
        ? scroller.scrollTop
        : scroller.scrollTop + top - scroller.clientHeight / 2,
    );
    heldTop.current = topOf(range, scroller);

    const region = range.startContainer.parentElement?.closest(
      `[${FIND_REGION}]`,
    );
    const inRegion = region && known.current.regions.get(region);
    shown.current = inRegion ? { region, nth: inRegion.indexOf(range) } : null;
    if (!canHighlight()) {
      const message = region?.closest<HTMLElement>("[data-message]");
      if (message) markMessage(message);
    }
  };

  /** Reads what changed, paints the matches, and says which one is shown. */
  const search = useStableCallback(() => {
    const content = contentRef.current;
    const scroller = scrollRef.current;
    if (!content || !scroller) return -1;
    if (known.current.query !== query) {
      known.current = { query, regions: new Map() };
      shown.current = null;
      heldTop.current = null;
    }

    const regions = new Map<Element, Range[]>();
    const found: Range[] = [];
    let current = -1;
    if (query.trim()) {
      for (const region of content.querySelectorAll(`[${FIND_REGION}]`)) {
        const matches =
          known.current.regions.get(region) ?? findRanges(region, query);
        regions.set(region, matches);
        if (region === shown.current?.region && matches.length > 0) {
          current =
            found.length + Math.min(shown.current.nth, matches.length - 1);
        }
        for (const match of matches) found.push(match);
      }
    }
    known.current.regions = regions;
    ranges.current = found;

    if (current === -1 && found.length > 0) {
      // From where the reader is: the next match down, else the last one up.
      const next = found.findIndex((range) => topOf(range, scroller) >= 0);
      current = next === -1 ? found.length - 1 : next;
      show(current);
    } else if (current !== -1 && heldTop.current !== null) {
      // Messages loaded above moved it, where the browser didn't make up for it.
      const moved = topOf(found[current], scroller) - heldTop.current;
      if (Math.abs(moved) > 4) {
        scrollThreadTo(stick, scroller.scrollTop + moved);
      }
    }
    paintMatches(found, current);
    setResult({ query, oldestId, count: found.length, current });
    return current;
  });

  useEffect(() => {
    const timer = window.setTimeout(search, TYPING_MS);
    return () => window.clearTimeout(timer);
  }, [query, oldestId, search]);

  useEffect(() => {
    const content = contentRef.current;
    const root = scrollRef.current?.parentElement;
    if (!content || !root) return;

    let timer: number | undefined;
    const observer = new MutationObserver((changes) => {
      for (const { target } of changes) {
        const element =
          target instanceof Element ? target : target.parentElement;
        const region = element?.closest(`[${FIND_REGION}]`);
        if (region) known.current.regions.delete(region);
      }
      timer ??= window.setTimeout(() => {
        timer = undefined;
        search();
      }, CHANGES_MS);
    });
    observer.observe(content, {
      childList: true,
      characterData: true,
      subtree: true,
    });

    // The user moves on by themselves: stop holding the match in place.
    const letGo = (event: Event) => {
      if (!barRef.current?.contains(event.target as Node)) {
        heldTop.current = null;
      }
    };
    const moves = ["wheel", "touchmove", "pointerdown", "click", "keydown"];
    for (const move of moves) {
      root.addEventListener(move, letGo, { passive: true, capture: true });
    }
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
      for (const move of moves) {
        root.removeEventListener(move, letGo, { capture: true });
      }
      paintMatches([], -1);
    };
  }, [contentRef, scrollRef, search]);

  // A reply that shrinks near the end would make the thread stick to it again.
  useEffect(() => {
    if (!escapedFromLock && heldTop.current !== null) stopScroll();
  }, [escapedFromLock, stopScroll]);

  const wanted = query.trim() !== "";
  useEffect(() => {
    if (wanted && canLoadEarlier) loadEarlier();
  });

  const step = (direction: 1 | -1) => {
    // Right after typing, the first match is the one to go to.
    const isNew = known.current.query !== query;
    // A streaming reply may have changed since: its matches are read again.
    const current = search();
    if (isNew) return;
    const next = stepMatch(current, ranges.current.length, direction);
    if (next === -1) return;
    show(next);
    paintMatches(ranges.current, next);
    setResult((before) => ({ ...before, current: next }));
  };

  return {
    barRef,
    step,
    count: result.count,
    text: describeFind({
      query,
      count: result.count,
      current: result.current,
      counted: result.query === query && result.oldestId === oldestId,
      complete: !canLoadEarlier && !loadingEarlier,
    }),
  };
};

const BarButton = ({
  label,
  keys,
  disabled,
  onClick,
  children,
}: {
  label: string;
  keys: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
      >
        {children}
      </Button>
    </TooltipTrigger>
    <TooltipContent>
      {label} <span className="text-muted-foreground">{keys}</span>
    </TooltipContent>
  </Tooltip>
);

/**
 * The find bar over the top of a thread. Enter and Shift+Enter go through the
 * matches, Escape closes it. Work logs are left out: they are folded away.
 */
export const ThreadFind = ({
  thread,
  asked,
  onClose,
}: {
  thread: ThreadMessages;
  /** Goes up each time find is asked for, also while it is open. */
  asked: number;
  onClose: () => void;
}) => {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const { barRef, step, count, text } = useFind(query, thread);

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.select();
  }, [asked]);

  return (
    <div
      ref={barRef}
      role="search"
      aria-label="Find in thread"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      className="bg-popover text-popover-foreground shadow-overlay animate-in fade-in-0 absolute top-2 right-3 left-3 z-10 ml-auto max-w-80 rounded-lg border p-1 duration-(--duration-fast) motion-reduce:animate-none"
    >
      <style>{FIND_STYLES}</style>
      <div className="flex items-center gap-0.5">
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            step(event.shiftKey ? -1 : 1);
          }}
          aria-label="Find in thread"
          placeholder="Find in thread"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="next"
          className="placeholder:text-faint-foreground focus-visible:outline-ring h-7 min-w-0 flex-1 rounded-sm bg-transparent px-2 text-[13px] focus-visible:outline-1 focus-visible:-outline-offset-1 pointer-coarse:h-10"
        />
        <span
          aria-hidden
          className="text-muted-foreground shrink-0 px-1 text-xs tabular-nums"
        >
          {text.count}
        </span>
        <BarButton
          label="Previous match"
          keys="⇧↵"
          disabled={count === 0}
          onClick={() => step(-1)}
        >
          <ChevronUpIcon />
        </BarButton>
        <BarButton
          label="Next match"
          keys="↵"
          disabled={count === 0}
          onClick={() => step(1)}
        >
          <ChevronDownIcon />
        </BarButton>
        <BarButton label="Close" keys="Esc" onClick={onClose}>
          <XIcon />
        </BarButton>
      </div>
      {text.note && (
        <p
          aria-hidden
          className="text-faint-foreground px-2 pt-0.5 pb-1 text-xs"
        >
          {text.note}
        </p>
      )}
      <p role="status" className="sr-only">
        {[text.count, text.note].filter(Boolean).join(". ")}
      </p>
    </div>
  );
};
