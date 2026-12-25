"use client";

import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ExternalLinkIcon,
  RefreshCwIcon,
  ScanSearchIcon,
  SquareMousePointerIcon,
} from "lucide-react";
import { useState } from "react";

import { useAiFeatures } from "@/features/editor/store/use-editor-preferences";
import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { cn } from "@/lib/utils";

import type { PreviewFrameState } from "../hooks/use-preview-frame";
import { usePageCheckStore } from "../store/use-page-check-store";

const NOT_RUNNING = "The app isn't running yet";

interface ToolbarProps {
  state: PreviewFrameState;
  /** Whether the app has an address to show. */
  running: boolean;
}

export const PreviewNavigation = ({
  state,
  running,
  forwardClassName,
}: ToolbarProps & {
  /** For hiding Forward where there is no room. */
  forwardClassName?: string;
}) => (
  <>
    <IconButton
      label="Back"
      onClick={state.back}
      disabled={!running || !state.canGoBack}
      disabledReason={running ? "No earlier page" : NOT_RUNNING}
    >
      <ArrowLeftIcon strokeWidth={1.5} />
    </IconButton>
    <IconButton
      label="Forward"
      onClick={state.forward}
      disabled={!running || !state.canGoForward}
      disabledReason={running ? "No later page" : NOT_RUNNING}
      className={forwardClassName}
    >
      <ArrowRightIcon strokeWidth={1.5} />
    </IconButton>
    <IconButton
      label="Reload preview"
      onClick={state.reload}
      disabled={!running}
      disabledReason={NOT_RUNNING}
    >
      <RefreshCwIcon strokeWidth={1.5} />
    </IconButton>
  </>
);

/** The page's address inside the app; Enter opens what was typed. */
export const PreviewAddress = ({ state }: { state: PreviewFrameState }) => {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <form
      className="min-w-20 flex-1 @max-md:min-w-10"
      onSubmit={(event) => {
        event.preventDefault();
        if (!state.open(draft ?? state.path ?? "/")) return;
        setDraft(null);
        (document.activeElement as HTMLElement | null)?.blur();
      }}
    >
      <input
        type="text"
        inputMode="url"
        enterKeyHint="go"
        aria-label="Preview address"
        title={state.href ?? undefined}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        value={draft ?? state.path ?? "/"}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => setDraft(null)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || isComposingKey(event.nativeEvent))
            return;
          event.stopPropagation();
          setDraft(null);
          event.currentTarget.blur();
        }}
        className="bg-background text-foreground focus-visible:outline-ring h-6 w-full min-w-0 truncate rounded-sm border px-2 font-mono text-xs outline-none focus-visible:outline-2 pointer-coarse:h-8 pointer-coarse:text-base"
      />
    </form>
  );
};

/** Hidden while AI features are off: a picked element goes to the agent. */
export const PickElementButton = ({ state, running }: ToolbarProps) => {
  const aiFeatures = useAiFeatures();
  if (!aiFeatures) return null;
  return (
    <IconButton
      label={state.picking ? "Stop selecting" : "Select an element to change"}
      aria-pressed={state.picking}
      onClick={state.togglePick}
      disabled={!running || !state.ready}
      disabledReason={running ? "The page is still loading" : NOT_RUNNING}
      className={cn(state.picking && "bg-muted text-foreground")}
    >
      <SquareMousePointerIcon strokeWidth={1.5} />
    </IconButton>
  );
};

/** Looks for accessibility and speed problems on the page shown. */
export const CheckPageButton = ({
  state,
  running,
  onOpen,
  className,
}: ToolbarProps & {
  /** Shows where the results go. */
  onOpen: () => void;
  className?: string;
}) => {
  const checking = usePageCheckStore((store) => store.status === "checking");
  return (
    <IconButton
      label={checking ? "Checking the page…" : "Check this page"}
      onClick={() => {
        onOpen();
        void usePageCheckStore.getState().check();
      }}
      disabled={!running || !state.ready || checking}
      disabledReason={
        !running
          ? NOT_RUNNING
          : checking
            ? "It takes a few seconds"
            : "The page is still loading"
      }
      className={className}
    >
      <ScanSearchIcon strokeWidth={1.5} />
    </IconButton>
  );
};

export const OpenInNewTab = ({ state, running }: ToolbarProps) =>
  running && state.href ? (
    <IconButton label="Open in new tab" asChild>
      <a href={state.href} target="_blank" rel="noopener noreferrer">
        <ExternalLinkIcon strokeWidth={1.5} />
      </a>
    </IconButton>
  ) : (
    <IconButton label="Open in new tab" disabled disabledReason={NOT_RUNNING}>
      <ExternalLinkIcon strokeWidth={1.5} />
    </IconButton>
  );
