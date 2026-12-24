"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { useStickToBottomContext } from "use-stick-to-bottom";

import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { nextFocusIndex } from "@/features/agent/lib/thread-focus";
import { useStableCallback } from "@/hooks/use-stable-callback";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { ThreadMessages } from "../hooks/use-conversations";
import {
  currentPrompt,
  markedPrompts,
  promptLabel,
  promptsIn,
} from "../lib/thread-prompts";
import { isAtEnd, markMessage, scrollThreadTo } from "../lib/thread-scroll";
import type { Message } from "../types";

/** Rests on the rail this long before the list opens, and leaves it this long. */
const OPEN_MS = 120;
const CLOSE_MS = 220;
/** A prompt counts as read from here down, and is put here when picked. */
const READ_LINE = 96;
const TOP_GAP = 20;

/** The thread's messages on the page, by id. */
const messageNodes = (content: HTMLElement | null) => {
  const nodes = new Map<string, HTMLElement>();
  for (const node of content?.children ?? []) {
    if (node instanceof HTMLElement && node.dataset.message) {
      nodes.set(node.dataset.message, node);
    }
  }
  return nodes;
};

/** The prompt being read, as the thread scrolls and grows. */
const useCurrentPrompt = (prompts: Message[]) => {
  const { scrollRef, contentRef, state } = useStickToBottomContext();
  const [current, setCurrent] = useState(prompts.length - 1);
  /** The one just picked stays current where the thread stopped for it. */
  const pickedRef = useRef<{ id: Id<"messages">; at: number } | null>(null);

  const update = useStableCallback(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    if (
      pickedRef.current &&
      Math.abs(scroller.scrollTop - pickedRef.current.at) < 2
    ) {
      const { id } = pickedRef.current;
      setCurrent(prompts.findIndex((prompt) => prompt._id === id));
      return;
    }
    pickedRef.current = null;
    const from = scroller.getBoundingClientRect().top;
    const nodes = messageNodes(contentRef.current);
    const tops = prompts.map(
      ({ _id }) => (nodes.get(_id)?.getBoundingClientRect().top ?? 0) - from,
    );
    // Sticking to the end counts as there, also while a reply outgrows it.
    const atEnd = state.isAtBottom || isAtEnd(scroller);
    setCurrent(currentPrompt(tops, READ_LINE, atEnd));
  });

  useLayoutEffect(() => update(), [prompts, update]);
  useEffect(() => {
    const scroller = scrollRef.current;
    const content = contentRef.current;
    if (!scroller || !content) return;
    let frame = 0;
    const later = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };
    const resize = new ResizeObserver(later);
    resize.observe(content);
    scroller.addEventListener("scroll", later, { passive: true });
    return () => {
      resize.disconnect();
      scroller.removeEventListener("scroll", later);
      cancelAnimationFrame(frame);
    };
  }, [scrollRef, contentRef, update]);

  return { current, pickedRef };
};

/** ↑/↓ move through the list, Home/End jump to its ends. */
const moveFocus = (event: KeyboardEvent<HTMLElement>) => {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const items = [
    ...event.currentTarget.querySelectorAll<HTMLElement>("button:enabled"),
  ];
  if (items.length === 0) return;
  event.preventDefault();
  const at = items.indexOf(document.activeElement as HTMLElement);
  items[nextFocusIndex(event.key, at, items.length)]?.focus();
};

/**
 * A thin rail at the thread's edge with a mark for each prompt, the one being
 * read brighter. Resting on it or pressing it opens the list of prompts to
 * jump to. On touch only the thread's menu opens the list.
 */
export const PromptRail = ({
  thread,
  asked,
  authorOf,
  returnFocus,
}: {
  thread: ThreadMessages;
  /** Goes up each time the thread's menu asks for the list. */
  asked: number;
  authorOf: (message: Message) => string | null;
  /** Where focus goes when the list, opened from the menu, is closed. */
  returnFocus: () => void;
}) => {
  const stick = useStickToBottomContext();
  const { messages, canLoadEarlier, loadingEarlier, loadEarlier } = thread;
  const prompts = useMemo(() => promptsIn(messages), [messages]);
  const { current, pickedRef } = useCurrentPrompt(prompts);
  /** "peek" is open under the pointer only: focus stays where it was. */
  const [open, setOpen] = useState<false | "peek" | "focus">(false);
  const [handled, setHandled] = useState(asked);
  const [fromMenu, setFromMenu] = useState(false);
  if (handled !== asked) {
    setHandled(asked);
    setFromMenu(true);
    setOpen("focus");
  }

  const railRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLButtonElement>(null);
  /** The message to focus once the list is gone. */
  const target = useRef<HTMLElement | null>(null);
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const soon = (next: () => void, delay: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(next, delay);
  };
  const peek = () => soon(() => setOpen((before) => before || "peek"), OPEN_MS);
  const leave = () =>
    soon(
      () =>
        setOpen((before) =>
          before === "peek" &&
          !listRef.current?.contains(document.activeElement)
            ? false
            : before,
        ),
      CLOSE_MS,
    );

  /** Opening with a key or press puts focus on the current prompt. */
  const focusList = () =>
    (currentRef.current ?? listRef.current?.querySelector("button"))?.focus();
  // The list was open already, under the pointer.
  useEffect(() => {
    if (open !== "focus") return;
    (currentRef.current ?? listRef.current?.querySelector("button"))?.focus();
  }, [open]);

  const jump = (prompt: Message) => {
    const scroller = stick.scrollRef.current;
    const node = messageNodes(stick.contentRef.current).get(prompt._id);
    if (!scroller || !node) return;
    const top =
      node.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    pickedRef.current = null;
    scrollThreadTo(stick, scroller.scrollTop + top - TOP_GAP);
    pickedRef.current = { id: prompt._id, at: scroller.scrollTop };
    markMessage(node);
    target.current = node;
    setOpen(false);
  };

  const [from, to] = markedPrompts(prompts.length, current);

  return (
    <Popover
      open={open !== false}
      onOpenChange={(next) => !next && setOpen(false)}
    >
      <PopoverAnchor asChild>
        <span
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-0"
        />
      </PopoverAnchor>
      <button
        ref={railRef}
        type="button"
        title="Jump to a prompt"
        aria-label="Jump to a prompt"
        aria-haspopup="dialog"
        aria-expanded={open !== false}
        onPointerEnter={(event) => event.pointerType === "mouse" && peek()}
        onPointerLeave={leave}
        onClick={() => {
          window.clearTimeout(timer.current);
          setFromMenu(false);
          setOpen((before) => (before === "focus" ? false : "focus"));
        }}
        className="group/rail focus-visible:outline-ring absolute top-1/2 left-0 z-[5] flex min-h-7 w-3 -translate-y-1/2 flex-col items-start justify-center gap-[5px] rounded-sm py-2 pl-0.5 focus-visible:outline-2 focus-visible:-outline-offset-2 @min-[52rem]/thread:w-7 @min-[52rem]/thread:pl-2 pointer-coarse:hidden"
      >
        {prompts.slice(from, to).map((prompt, index) => (
          <span
            key={prompt._id}
            aria-hidden
            className={cn(
              "h-0.5 rounded-full transition-colors duration-(--duration-fast)",
              from + index === current
                ? "bg-foreground w-2.5"
                : "bg-muted-foreground/40 group-hover/rail:bg-muted-foreground/70 w-1.5",
            )}
          />
        ))}
      </button>
      <PopoverContent
        ref={listRef}
        side="right"
        sideOffset={8}
        aria-label="Jump to a prompt"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          if (open === "focus") focusList();
          else currentRef.current?.scrollIntoView({ block: "nearest" });
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const node = target.current;
          target.current = null;
          if (node) return node.focus({ preventScroll: true });
          // Only under the pointer: focus never left where it was.
          if (
            document.activeElement &&
            document.activeElement !== document.body
          ) {
            return;
          }
          if (fromMenu) returnFocus();
          else railRef.current?.focus({ preventScroll: true });
        }}
        onInteractOutside={(event) => {
          if (railRef.current?.contains(event.target as Node)) {
            event.preventDefault();
          }
        }}
        onPointerEnter={() => window.clearTimeout(timer.current)}
        onPointerLeave={leave}
        onKeyDown={moveFocus}
        className="flex max-h-[min(24rem,60dvh)] w-[min(20rem,calc(100vw-2rem))] flex-col p-1"
      >
        <p className="text-faint-foreground shrink-0 px-2 pt-1 pb-1.5 text-[11.5px] font-medium">
          Prompts in this thread
        </p>
        <div className="min-h-0 overflow-y-auto overscroll-contain">
          {(canLoadEarlier || loadingEarlier) && (
            <button
              type="button"
              aria-disabled={loadingEarlier}
              onClick={() => !loadingEarlier && loadEarlier()}
              className="text-faint-foreground hover:text-foreground focus-visible:outline-ring h-8 w-full rounded-sm px-2 text-left text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10"
            >
              {loadingEarlier ? "Loading…" : "Load earlier prompts"}
            </button>
          )}
          <ol className="flex flex-col gap-px">
            {prompts.map((prompt, index) => {
              const author = authorOf(prompt);
              const label = promptLabel(prompt);
              return (
                <li key={prompt._id}>
                  <button
                    ref={index === current ? currentRef : undefined}
                    type="button"
                    title={label}
                    aria-current={index === current ? "true" : undefined}
                    onClick={() => jump(prompt)}
                    className={cn(
                      "focus-visible:outline-ring block h-8 w-full truncate rounded-sm px-2 text-left text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10",
                      index === current
                        ? "bg-muted text-foreground"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                    )}
                  >
                    {author && (
                      <span className="text-faint-foreground">{author}: </span>
                    )}
                    {label}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </PopoverContent>
    </Popover>
  );
};
