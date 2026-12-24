"use client";

import { useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  getModelLabel,
  type AvailableModelsResponse,
} from "@/lib/ai/model-ref";
import { formatTokens } from "@/lib/format";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { contextLevel, contextPercent, meterFor } from "../lib/context-meter";

const CLOSE_DELAY = 150;
const ACTION =
  "text-foreground h-auto p-0 text-xs underline underline-offset-2 pointer-coarse:h-10";

const shortLabel = (ref: string) =>
  getModelLabel(ref)
    .replace(/:latest$/, "")
    .replace(/^[\w.-]+\//, "");

const Ring = ({ percent, warn }: { percent: number; warn: boolean }) => {
  const radius = 6;
  const length = 2 * Math.PI * radius;
  return (
    <svg viewBox="0 0 16 16" aria-hidden className="size-4 -rotate-90">
      <circle
        cx="8"
        cy="8"
        r={radius}
        fill="none"
        strokeWidth="2"
        className="stroke-border"
      />
      <circle
        cx="8"
        cy="8"
        r={radius}
        fill="none"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={length}
        strokeDashoffset={length * (1 - percent / 100)}
        className={cn(
          "transition-[stroke-dashoffset] duration-(--duration-slow)",
          warn ? "stroke-warning" : "stroke-muted-foreground",
        )}
      />
    </svg>
  );
};

interface ContextMeterProps {
  threadId: Id<"conversations"> | null;
  modelRef: string;
  availableModels: AvailableModelsResponse | null | undefined;
  onNewThread?: () => void;
  /** Summarises the thread; absent while a reply runs. */
  onCompact?: () => void;
}

/**
 * A 16px ring by the send button showing how full the thread's context was
 * at its last reply. Hover, focus or tap shows the numbers. Nothing shows
 * until a reply has recorded them.
 */
export const ContextMeter = ({
  threadId,
  modelRef,
  availableModels,
  onNewThread,
  onCompact,
}: ContextMeterProps) => {
  const usage = useQuery(
    api.conversations.threadContext,
    threadId ? { conversationId: threadId } : "skip",
  );
  const [open, setOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  /** The ring gets focus back, which must not open the numbers again. */
  const returning = useRef(false);
  /** For when they close with the focus in them. */
  const giveBack = () => {
    if (!contentRef.current?.contains(document.activeElement)) return;
    returning.current = true;
    triggerRef.current?.focus();
    returning.current = false;
  };
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  if (!threadId || !usage || !(usage.used > 0)) return null;

  const windowOf = (ref: string) =>
    availableModels?.models.find((model) => model.ref === ref)?.context;
  const meter = meterFor(usage, modelRef, windowOf);
  const percent = contextPercent(meter.used, meter.limit);
  const level = contextLevel(percent);
  const lastModel = shortLabel(usage.modelId ?? modelRef);
  let model = lastModel;
  if (meter.basis === "current") model = `for ${shortLabel(modelRef)}`;
  else if (meter.basis === "lastReply") {
    model = `${lastModel} (last reply's model)`;
  }

  const show = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setOpen(true);
  };
  const hide = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setOpen(false), CLOSE_DELAY);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          ref={triggerRef}
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Context: ${percent}% used`}
          onPointerEnter={(event) => {
            if (event.pointerType === "mouse") show();
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === "mouse") hide();
          }}
          onClick={(event) => {
            // Focus has opened it already: Enter goes on to its buttons.
            if (event.detail !== 0) return;
            event.preventDefault();
            show();
            requestAnimationFrame(() =>
              contentRef.current?.querySelector("button")?.focus(),
            );
          }}
          onFocus={(event) => {
            if (returning.current) return;
            if (event.currentTarget.matches(":focus-visible")) show();
          }}
          onBlur={hide}
          className="size-7 shrink-0 rounded-full pointer-coarse:size-10"
        >
          <Ring percent={percent} warn={level !== "ok"} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        ref={contentRef}
        aria-label="Context"
        side="top"
        align="end"
        sideOffset={8}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onFocus={show}
        onBlur={hide}
        onEscapeKeyDown={giveBack}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onPointerEnter={show}
        onPointerLeave={hide}
        className="flex w-auto max-w-72 flex-col gap-1 px-2.5 py-2 text-xs"
      >
        <p>
          <span className="font-medium tabular-nums">{percent}%</span> of
          context used{" "}
          <span className="text-muted-foreground tabular-nums">
            · {formatTokens(meter.used)} of {formatTokens(meter.limit)} tokens ·{" "}
            {model}
          </span>
        </p>
        <p className="text-muted-foreground">
          {level === "ok"
            ? "Older messages are summarised as the thread grows."
            : "Compact summarises the thread so far; a new thread starts empty."}
        </p>
        {level !== "ok" && (onCompact || onNewThread) && (
          <div className="flex gap-3">
            {onCompact && (
              <Button
                type="button"
                variant="link"
                size="xs"
                className={ACTION}
                onClick={() => {
                  giveBack();
                  setOpen(false);
                  onCompact();
                }}
              >
                Compact
              </Button>
            )}
            {onNewThread && (
              <Button
                type="button"
                variant="link"
                size="xs"
                className={ACTION}
                onClick={() => {
                  giveBack();
                  setOpen(false);
                  onNewThread();
                }}
              >
                New thread
              </Button>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
};
