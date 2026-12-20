"use client";

import { ArrowUpIcon, SquareIcon } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Textarea } from "@/components/ui/textarea";
import {
  formatSnippet,
  onAskAgent,
  takePendingAgentRequest,
} from "@/features/editor/lib/agent-bridge";
import { ModelPicker } from "@/features/settings/components/model-picker";

interface PromptComposerProps {
  /** A reply is running: show Stop. Sending still works and replaces it. */
  running: boolean;
  modelRef: string;
  onModelChange: (modelRef: string) => void;
  /** Resolves `true` when the message was accepted, which clears the input. */
  onSubmit: (text: string) => Promise<boolean>;
  onStop: () => void;
}

/**
 * Agent prompt input: auto-growing, Enter sends, Shift+Enter adds a newline,
 * and ⌘L / Ctrl+L focuses it from anywhere in the app.
 */
export const PromptComposer = ({
  running,
  modelRef,
  onModelChange,
  onSubmit,
  onStop,
}: PromptComposerProps) => {
  const [value, setValue] = useState("");
  const [sending, setSending] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const consumePending = () => {
      const request = takePendingAgentRequest();
      if (!request) return;
      const { snippet } = request;
      if (snippet) setValue((current) => formatSnippet(snippet) + current);
      textareaRef.current?.focus();
    };
    // The panel may have been revealed (⌘L / "Ask agent") just before mount.
    consumePending();

    const focusOnShortcut = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "l") {
        event.preventDefault();
        takePendingAgentRequest();
        textareaRef.current?.focus();
      }
    };
    window.addEventListener("keydown", focusOnShortcut);
    const stopAskAgent = onAskAgent(consumePending);
    return () => {
      window.removeEventListener("keydown", focusOnShortcut);
      stopAskAgent();
    };
  }, []);

  const text = value.trim();
  const canSend = text.length > 0 && !sending;

  const submit = async () => {
    if (!canSend) return;
    setSending(true);
    try {
      if (await onSubmit(text)) setValue("");
    } finally {
      setSending(false);
      textareaRef.current?.focus();
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <form
      className="border-input bg-muted/40 focus-within:border-ring focus-within:bg-background flex flex-col rounded-sm border transition-[border-color,background-color] duration-(--duration-fast)"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <label htmlFor="agent-prompt" className="sr-only">
        Message the Vela agent
      </label>
      <Textarea
        id="agent-prompt"
        ref={textareaRef}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={
          running
            ? "Send to replace the current reply…"
            : "Ask Vela to build, fix, or explain…"
        }
        rows={2}
        className="max-h-52 min-h-14 resize-none border-0 bg-transparent px-3 pt-2.5 shadow-none hover:border-0 focus-visible:bg-transparent focus-visible:outline-none"
      />
      <div className="flex items-center gap-2 px-1.5 pb-1.5">
        <div className="min-w-0 flex-1">
          <ModelPicker
            purpose="chat"
            value={modelRef}
            onChange={onModelChange}
            compact
          />
        </div>
        <span className="text-muted-foreground hidden items-center gap-1 text-[11px] pointer-fine:flex">
          <Kbd>⌘L</Kbd>
        </span>
        {running && (
          <Button
            type="button"
            variant="secondary"
            size="icon-sm"
            aria-label="Stop reply"
            onClick={onStop}
          >
            <SquareIcon className="size-3 fill-current" />
          </Button>
        )}
        {(!running || text) && (
          <Button
            type="submit"
            size="icon-sm"
            aria-label="Send message"
            disabled={!canSend}
          >
            <ArrowUpIcon />
          </Button>
        )}
      </div>
    </form>
  );
};
