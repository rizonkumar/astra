"use client";

import { TextQuoteIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useStickToBottomContext } from "use-stick-to-bottom";

import { Button } from "@/components/ui/button";
import { useStableCallback } from "@/hooks/use-stable-callback";

import type { Id } from "../../../../convex/_generated/dataModel";
import { FIND_REGION } from "../lib/find-dom";
import { toQuote } from "../lib/quote";
import { useComposerStore } from "../store/use-composer-store";

/** Lets a selection settle: touch handles move it many times a second. */
const SETTLE_MS = 120;
const GAP = 6;

const elementOf = (node: Node) =>
  node instanceof Element ? node : node.parentElement;

/** What is selected in the messages, if it is text that was written there. */
const readSelection = (content: HTMLElement) => {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return null;
  }
  const range = selection.getRangeAt(0);
  const isWritten = (node: Node) => {
    const region = elementOf(node)?.closest(`[${FIND_REGION}]`);
    return Boolean(region && content.contains(region));
  };
  if (!isWritten(range.startContainer) || !isWritten(range.endContainer)) {
    return null;
  }
  const code = Boolean(
    elementOf(range.commonAncestorContainer)?.closest("pre"),
  );
  const quote = toQuote(selection.toString(), { code });
  return quote ? { range, quote } : null;
};

/**
 * "Quote" under text selected in the thread: puts it in the message box as a
 * quote, after what is typed there already.
 */
export const QuoteSelection = ({
  threadId,
}: {
  threadId: Id<"conversations">;
}) => {
  const { scrollRef, contentRef } = useStickToBottomContext();
  const barRef = useRef<HTMLDivElement>(null);
  const [quote, setQuote] = useState<string | null>(null);

  /** Under the end of the selection, or over its start when there's no room. */
  const place = useStableCallback(() => {
    const bar = barRef.current;
    const content = contentRef.current;
    const root = scrollRef.current?.parentElement;
    const selected = content && readSelection(content);
    if (!bar || !root || !selected) return;
    const rects = selected.range.getClientRects();
    const first = rects[0];
    const last = rects[rects.length - 1];
    if (!first || !last) return;
    const box = root.getBoundingClientRect();
    const below = last.bottom - box.top + GAP;
    const above = first.top - box.top - GAP - bar.offsetHeight;
    const isAbove = below + bar.offsetHeight > box.height - GAP && above >= GAP;
    const top = isAbove ? above : below;
    const left = Math.max(
      GAP,
      Math.min(
        (isAbove ? first.left : last.right - bar.offsetWidth) - box.left,
        box.width - bar.offsetWidth - GAP,
      ),
    );
    bar.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    bar.style.visibility = "visible";
  });

  const read = useStableCallback(() => {
    const content = contentRef.current;
    const selected = content && readSelection(content);
    setQuote(selected?.quote ?? null);
    if (selected) place();
  });

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    let timer: number | undefined;
    let pressed = false;
    const later = () => {
      window.clearTimeout(timer);
      // Not while the mouse is still selecting.
      if (!pressed) timer = window.setTimeout(read, SETTLE_MS);
    };
    const onDown = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      pressed = !barRef.current?.contains(event.target as Node);
    };
    const onUp = () => {
      pressed = false;
      later();
    };
    document.addEventListener("selectionchange", later);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
    scroller.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("selectionchange", later);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
      scroller.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [scrollRef, read, place]);

  // The bar has a size only once it is there.
  useEffect(() => {
    if (quote !== null) place();
  }, [quote, place]);

  if (quote === null) return null;
  return (
    <div
      ref={barRef}
      className="bg-popover shadow-overlay invisible absolute top-0 left-0 z-10 rounded-lg border p-1"
    >
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="text-foreground"
        // The press would clear the selection before the click is there.
        onPointerDown={(event) => event.preventDefault()}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          const { mode, setDraft } = useComposerStore.getState();
          setDraft({ text: `${quote}\n\n`, mode, add: true, threadId });
          document.getSelection()?.removeAllRanges();
          setQuote(null);
        }}
      >
        <TextQuoteIcon />
        Quote
      </Button>
    </div>
  );
};
