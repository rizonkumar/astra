"use client";

import { useEffect, useRef, useState } from "react";
import { useStickToBottomContext } from "use-stick-to-bottom";

import { FindBar } from "@/components/find-bar";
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

/** The find bar of a thread. Work logs are left out: they are folded away. */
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
  const { barRef, step, count, text } = useFind(query, thread);

  return (
    <>
      <style>{FIND_STYLES}</style>
      <FindBar
        ref={barRef}
        label="Find in thread"
        query={query}
        onQueryChange={setQuery}
        asked={asked}
        count={count}
        text={text}
        onStep={step}
        onClose={onClose}
      />
    </>
  );
};
