"use client";

import { ChevronDownIcon, ChevronUpIcon, XIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode, type Ref } from "react";

import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { isComposingKey } from "@/features/keybindings/use-shortcuts";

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
 * The find bar over the top of what it looks in, which has to be `relative`.
 * Enter and Shift+Enter go through the matches, Escape closes it.
 */
export const FindBar = ({
  label,
  query,
  onQueryChange,
  asked,
  count,
  text,
  onStep,
  onClose,
  ref,
}: {
  /** "Find in thread" */
  label: string;
  query: string;
  onQueryChange: (query: string) => void;
  /** Goes up each time find is asked for, also while it is open. */
  asked: number;
  /** How many matches there are. */
  count: number;
  /** "3 of 12", and what else there is to say. */
  text: { count: string; note: string | null };
  onStep: (direction: 1 | -1) => void;
  onClose: () => void;
  ref?: Ref<HTMLDivElement>;
}) => {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.select();
  }, [asked]);

  return (
    <div
      ref={ref}
      role="search"
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || isComposingKey(event.nativeEvent)) return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      className="bg-popover text-popover-foreground shadow-overlay animate-in fade-in-0 absolute top-2 right-3 left-3 z-10 ml-auto max-w-80 rounded-lg border p-1 font-sans duration-(--duration-fast) motion-reduce:animate-none"
    >
      <div className="flex items-center gap-0.5">
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || isComposingKey(event.nativeEvent))
              return;
            event.preventDefault();
            onStep(event.shiftKey ? -1 : 1);
          }}
          aria-label={label}
          placeholder={label}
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
          onClick={() => onStep(-1)}
        >
          <ChevronUpIcon />
        </BarButton>
        <BarButton
          label="Next match"
          keys="↵"
          disabled={count === 0}
          onClick={() => onStep(1)}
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
