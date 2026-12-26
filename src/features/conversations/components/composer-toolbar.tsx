"use client";

import {
  ArrowUpIcon,
  AtSignIcon,
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  ListChecksIcon,
  MicIcon,
  MessageCircleQuestionIcon,
  PaperclipIcon,
  PlusIcon,
  SquareIcon,
} from "lucide-react";
import { useRef, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { McpIndicator } from "@/features/mcp/components/mcp-indicator";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { ModelPicker } from "@/features/settings/components/model-picker";
import { CommandKbd } from "@/features/workbench/components/keybinding-kbd";
import type { AvailableModelsResponse } from "@/lib/ai/model-ref";
import { keepMovedFocus } from "@/lib/keep-moved-focus";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { MAX_ATTACHMENTS } from "../../../../convex/lib/attachments";
import { ACCEPT_ATTACHMENTS } from "../lib/attachments";
import type { VoiceInput } from "../hooks/use-voice-input";
import { isLocalModelRef } from "../lib/run-profile";
import { AGENT_MODES, type AgentMode } from "../types";
import { ContextMeter } from "./context-meter";
import { RulesIndicator } from "./rules-indicator";

const MODE_ICONS: Record<AgentMode, ReactNode> = {
  agent: <BotIcon aria-hidden />,
  ask: <MessageCircleQuestionIcon aria-hidden />,
  plan: <ListChecksIcon aria-hidden />,
};

const roundButton =
  "size-8 shrink-0 rounded-full pointer-coarse:size-10 [&_svg]:size-4";

interface ComposerToolbarProps {
  projectId: Id<"projects">;
  threadId: Id<"conversations"> | null;
  mode: AgentMode;
  /** Bumped when the mode changes from the keyboard, to replay the pill's flash. */
  modeFlash: number;
  onModeChange: (mode: AgentMode) => void;
  modelRef: string;
  onModelChange: (modelRef: string) => void;
  modelPickerOpen: boolean;
  onModelPickerOpenChange: (open: boolean) => void;
  availableModels: AvailableModelsResponse | null | undefined;
  fileCount: number;
  onAddFiles: (files: File[]) => void;
  /** Opens the "@" context picker. */
  onOpenPicker: () => void;
  onNewThread?: () => void;
  onCompact?: () => void;
  running: boolean;
  /** The message has text or files, so a run in progress can queue it. */
  hasContent: boolean;
  canSend: boolean;
  /** Told whether it was pressed without a mouse or finger. */
  onStop: (byKeyboard: boolean) => void;
  voice: VoiceInput;
  onToggleVoice: () => void;
}

/**
 * The composer's bottom row: + (context, files), the mode pill, the model
 * picker, the MCP / rules / context indicators, and the round send button
 * that becomes Stop (with a Queue button beside it) while a reply runs.
 */
export const ComposerToolbar = ({
  projectId,
  threadId,
  mode,
  modeFlash,
  onModeChange,
  modelRef,
  onModelChange,
  modelPickerOpen,
  onModelPickerOpenChange,
  availableModels,
  fileCount,
  onAddFiles,
  onOpenPicker,
  onNewThread,
  onCompact,
  running,
  hasContent,
  canSend,
  onStop,
  voice,
  onToggleVoice,
}: ComposerToolbarProps) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const modeByPointer = useRef(false);
  const currentMode =
    AGENT_MODES.find((option) => option.value === mode) ?? AGENT_MODES[0];

  return (
    <div className="flex items-center gap-1 px-2 pb-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton
            type="button"
            label="Add context or attach files"
            className="text-muted-foreground hover:text-foreground rounded-full"
          >
            <PlusIcon />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          side="top"
          className="w-56"
          onCloseAutoFocus={keepMovedFocus}
        >
          <DropdownMenuItem onSelect={onOpenPicker}>
            <AtSignIcon />
            Files and folders…
            <DropdownMenuShortcut>@</DropdownMenuShortcut>
          </DropdownMenuItem>
          {/* Past the limit, files are offered to the project instead. */}
          <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>
            <PaperclipIcon />
            Attach files…
            <DropdownMenuShortcut className="tabular-nums pointer-coarse:inline">
              {fileCount > 0 ? `${fileCount}/${MAX_ATTACHMENTS}` : "⌘V"}
            </DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPT_ATTACHMENTS}
        multiple
        hidden
        onChange={(event) => {
          onAddFiles([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Mode: ${currentMode.label}`}
                onPointerDown={() => (modeByPointer.current = true)}
                onKeyDown={() => (modeByPointer.current = false)}
                aria-keyshortcuts="Shift+Tab"
                className="bg-muted/70 hover:bg-muted text-foreground h-7 shrink-0 gap-1 rounded-full px-2 text-xs font-medium shadow-[0_1px_2px_oklch(0_0_0/0.2)] @[20rem]:gap-1.5 @[20rem]:px-2.5 [&_svg]:size-3.5 [&_svg]:stroke-[1.5]"
              >
                {/* Re-mounts on a keyboard switch, so the new mode fades in. */}
                <span
                  key={modeFlash}
                  className={cn(
                    "flex items-center gap-1 @[20rem]:gap-1.5",
                    modeFlash > 0 &&
                      "animate-in fade-in-0 zoom-in-90 duration-(--duration-normal) motion-reduce:animate-none",
                  )}
                >
                  {MODE_ICONS[mode]}
                  {/* Icon only while the composer is narrow (the editor's agent panel). */}
                  <span className="hidden @[20rem]:inline">
                    {currentMode.label}
                  </span>
                </span>
                <ChevronDownIcon className="text-muted-foreground -mr-0.5 pointer-coarse:@max-[24rem]:hidden" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={8}>
            Mode
            <Kbd>⇧Tab</Kbd>
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          align="start"
          side="top"
          className="w-72 max-w-[calc(100vw-1rem)] p-1"
          onPointerDown={() => (modeByPointer.current = true)}
          onKeyDown={() => (modeByPointer.current = false)}
          // With a mouse the button's tooltip would open on getting focus.
          onCloseAutoFocus={(event) => {
            if (modeByPointer.current) event.preventDefault();
          }}
        >
          {AGENT_MODES.map((option) => (
            <DropdownMenuItem
              key={option.value}
              role="menuitemradio"
              aria-checked={option.value === mode}
              onSelect={() => onModeChange(option.value)}
              className="h-auto min-h-0 gap-2 py-1.5"
            >
              {MODE_ICONS[option.value]}
              <span className="flex min-w-0 flex-1 items-baseline gap-2">
                <span className="shrink-0 text-[13px]">{option.label}</span>
                <span className="text-muted-foreground truncate text-[12px]">
                  {option.hint}
                </span>
              </span>
              <CheckIcon
                aria-hidden
                className={cn(
                  "ml-auto shrink-0",
                  option.value !== mode && "invisible",
                )}
              />
            </DropdownMenuItem>
          ))}
          <div
            aria-hidden
            className="text-faint-foreground border-border mt-1 flex items-center gap-1.5 border-t px-2 pt-1.5 pb-0.5 text-[11px] pointer-coarse:hidden"
          >
            <Kbd>⇧Tab</Kbd> to switch · <Kbd>Esc</Kbd> first to move back
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
      <div className="min-w-0 flex-1">
        <ModelPicker
          purpose="chat"
          value={modelRef}
          onChange={onModelChange}
          open={modelPickerOpen}
          onOpenChange={onModelPickerOpenChange}
          plain
        />
      </div>
      <McpIndicator
        projectId={projectId}
        threadId={threadId}
        localModel={isLocalModelRef(modelRef)}
      />
      <RulesIndicator projectId={projectId} />
      <ContextMeter
        threadId={threadId}
        modelRef={modelRef}
        availableModels={availableModels}
        onNewThread={onNewThread}
        onCompact={running ? undefined : onCompact}
      />
      {voice.supported && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Voice input"
              aria-pressed={voice.listening}
              onClick={onToggleVoice}
              className={cn(
                "shrink-0 rounded-full",
                voice.listening
                  ? "bg-foreground text-background hover:bg-foreground/90 hover:text-background dark:hover:bg-foreground/90"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <MicIcon
                className={cn(
                  voice.listening && "animate-pulse motion-reduce:animate-none",
                )}
              />
            </Button>
          </TooltipTrigger>
          <TooltipContent className="max-w-56">
            {voice.listening
              ? "Listening. Click to stop."
              : "Voice input. Your browser may send the audio to its speech service."}
          </TooltipContent>
        </Tooltip>
      )}
      {running && hasContent && (
        <Button
          type="submit"
          variant="secondary"
          aria-label="Queue message"
          title="Queue: sends when Flint finishes"
          disabled={!canSend}
          className={roundButton}
        >
          <ArrowUpIcon />
        </Button>
      )}
      {running ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              aria-label="Stop"
              onClick={(event) => onStop(event.detail === 0)}
              className={roundButton}
            >
              <SquareIcon className="!size-3 fill-current" />
            </Button>
          </TooltipTrigger>
          <TooltipContent className="flex items-center gap-1.5">
            Stop the agent
            <CommandKbd id="agent.stopRun" />
          </TooltipContent>
        </Tooltip>
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            {/* The span keeps the tooltip working while the button is disabled. */}
            <span className="rounded-full">
              <Button
                type="submit"
                aria-label="Send message"
                disabled={!canSend}
                className={cn(
                  roundButton,
                  "disabled:bg-muted disabled:text-faint-foreground disabled:opacity-100",
                )}
              >
                <ArrowUpIcon />
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent className="flex items-center gap-1.5">
            Send
            <Kbd>↵</Kbd>
            <span className="text-muted-foreground">New line</span>
            <KbdGroup>
              <Kbd>⇧</Kbd>
              <Kbd>↵</Kbd>
            </KbdGroup>
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
};
