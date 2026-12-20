"use client";

import {
  ArrowUpIcon,
  AtSignIcon,
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  ClockIcon,
  ImageIcon,
  ListChecksIcon,
  SearchIcon,
  MessageCircleQuestionIcon,
  PlusIcon,
  SquareIcon,
  XIcon,
} from "lucide-react";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  onAskAgent,
  takePendingAgentRequest,
  type AskAgentDetail,
} from "@/features/editor/lib/agent-bridge";
import { ModelPicker } from "@/features/settings/components/model-picker";
import { useAvailableModels } from "@/features/settings/hooks/use-available-models";
import { matchesCommand } from "@/features/keybindings/use-shortcuts";
import { BudgetBanner } from "@/features/usage/components/budget-banner";
import {
  supportsVision,
  type AvailableModelsResponse,
} from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import { MAX_ATTACHMENTS } from "../../../../convex/lib/attachments";
import {
  MAX_CONTEXT_PATHS,
  MAX_CONTEXT_SNIPPETS,
  MAX_SNIPPET_CHARS,
} from "../constants";
import { useImageAttachments } from "../hooks/use-image-attachments";
import { ACCEPT_IMAGES } from "../lib/attachments";
import { baseName, clashDirs } from "../lib/context-files";
import { useComposerStore } from "../store/use-composer-store";
import {
  AGENT_MODES,
  type AgentMode,
  type ContextSnippet,
  type Message,
  type MessageAttachment,
  type MessageContext,
} from "../types";
import {
  ComposerImages,
  ToolsWarning,
  VisionWarning,
} from "./composer-attachments";
import { ContextChip, snippetLabel, useContextFileInfo } from "./context-chip";
import {
  ContextPicker,
  optionId,
  useContextPickerOptions,
  type PickerOption,
} from "./context-picker";
import { ContextRow, type ContextItem } from "./context-row";
import { QuestionsCard } from "./questions-card";
import { RulesIndicator } from "./rules-indicator";
import { McpApprovalCard } from "@/features/mcp/components/mcp-approval-card";
import { McpIndicator } from "@/features/mcp/components/mcp-indicator";

export interface ComposerSubmission {
  text: string;
  mode: AgentMode;
  context?: MessageContext;
  attachments?: MessageAttachment[];
}

interface ComposerProps {
  projectId: Id<"projects">;
  /** "compact" for the editor's side panel, "roomy" for the Agent layout. */
  density: "compact" | "roomy";
  /** A reply is running: show Stop; messages sent now wait in a queue. */
  running: boolean;
  /** The open thread; the queue is cleared when it changes. */
  threadId?: Id<"conversations"> | null;
  /** The open thread's messages: drive the placeholder and agent questions. */
  messages?: Message[];
  modelRef: string;
  onModelChange: (modelRef: string) => void;
  /** Resolves `true` when the message was accepted, which clears the input. */
  onSubmit: (submission: ComposerSubmission) => Promise<boolean>;
  onStop: () => void;
  /** The editor's active file; attached by default until removed. */
  activeFilePath?: string | null;
}

const MODE_ICONS: Record<AgentMode, ReactNode> = {
  agent: <BotIcon aria-hidden />,
  ask: <MessageCircleQuestionIcon aria-hidden />,
  plan: <ListChecksIcon aria-hidden />,
};

/** A message sent while a reply was running, sent when it settles. */
interface QueuedMessage {
  id: number;
  submission: ComposerSubmission;
}

/** "@que" right before the caret, if the user is typing a mention. */
const MENTION_PATTERN = /(^|\s)@([^\s@]*)$/;

const findMention = (value: string, caret: number) => {
  const match = MENTION_PATTERN.exec(value.slice(0, caret));
  return match ? { start: caret - match[2].length - 1, query: match[2] } : null;
};

const toSnippet = (detail: AskAgentDetail): ContextSnippet => ({
  path: detail.fileName,
  fromLine: detail.fromLine,
  toLine: detail.toLine,
  code: detail.code.slice(0, MAX_SNIPPET_CHARS),
});

/** The server's default chat model if it sees images, else the first available model that does. */
const pickVisionModel = (models: AvailableModelsResponse | null) => {
  if (!models) return null;
  const usable = models.models.filter(
    (model) => model.available && model.vision,
  );
  return (
    usable.find((model) => model.ref === models.defaults.chat)?.ref ??
    usable[0]?.ref ??
    null
  );
};

/** The server's default chat model if it can call tools, else the first available one that can. */
const pickToolModel = (models: AvailableModelsResponse | null) => {
  if (!models) return null;
  const usable = models.models.filter(
    (model) => model.available && model.tools !== false,
  );
  return (
    usable.find((model) => model.ref === models.defaults.chat)?.ref ??
    usable[0]?.ref ??
    null
  );
};

const hasFiles = (event: DragEvent) =>
  event.dataTransfer.types.includes("Files");

/**
 * The prompt input shared by both layouts: a raised box with the context
 * chips, the auto-growing input, and a bottom row of + (files, images), the
 * Agent/Ask pill, the model name and a round send button that becomes Stop
 * while a reply runs. Messages sent during a run are queued above it and go
 * out when the run settles; the agent's open questions show above it too.
 * Enter or ⌘Enter sends, Shift+Enter is a newline, ⌘L focuses from anywhere
 * and ⌘. flips the mode.
 */
export const Composer = ({
  projectId,
  density,
  running,
  threadId = null,
  messages = [],
  modelRef,
  onModelChange,
  onSubmit,
  onStop,
  activeFilePath,
}: ComposerProps) => {
  const [value, setValue] = useState("");
  const [sending, setSending] = useState(false);
  const [paths, setPaths] = useState<string[]>([]);
  const [snippets, setSnippets] = useState<ContextSnippet[]>([]);
  const [dismissedActive, setDismissedActive] = useState<string | null>(null);
  const [mention, setMention] = useState<{
    start: number;
    query: string;
  } | null>(null);
  /** The picker opened from "Add context": its own search text. */
  const [browsing, setBrowsing] = useState<string | null>(null);
  const [highlight, setHighlight] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [queue, setQueue] = useState<QueuedMessage[]>([]);
  const [queueThread, setQueueThread] = useState(threadId);
  if (queueThread !== threadId) {
    setQueueThread(threadId);
    setQueue([]);
  }
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // Set synchronously, so a second Enter (or Enter + click) before React
  // re-renders can't send the same message twice.
  const inFlight = useRef(false);
  const images = useImageAttachments(projectId);
  const { data: availableModels } = useAvailableModels();
  const listId = useId();
  const inputId = useId();

  const mode = useComposerStore((store) => store.mode);
  const setMode = useComposerStore((store) => store.setMode);
  const modelPickerOpen = useComposerStore((store) => store.modelPickerOpen);
  const setModelPickerOpen = useComposerStore(
    (store) => store.setModelPickerOpen,
  );
  const draft = useComposerStore((store) => store.draft);
  const setDraft = useComposerStore((store) => store.setDraft);

  // "Edit from here" puts a message back to be changed and resent.
  const [draftNonce, setDraftNonce] = useState<number | null>(null);
  if (draft && draft.nonce !== draftNonce) {
    setDraftNonce(draft.nonce);
    setValue(draft.text);
  }
  useEffect(() => {
    if (!draft) return;
    setMode(draft.mode);
    setDraft(null);
    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      textarea?.focus();
      textarea?.setSelectionRange(draft.text.length, draft.text.length);
    });
  }, [draft, setDraft, setMode]);

  // Queued messages go out one at a time, once the running reply settles.
  const dispatching = useRef(false);
  useEffect(() => {
    if (running || queue.length === 0 || dispatching.current) return;
    const [next, ...rest] = queue;
    dispatching.current = true;
    setQueue(rest);
    void onSubmit(next.submission)
      .then((sent) => {
        if (!sent) {
          setValue((current) => current || next.submission.text);
        }
      })
      .finally(() => {
        dispatching.current = false;
      });
  }, [running, queue, onSubmit]);

  const pendingQuestions = messages.findLast(
    (message) =>
      message.role === "assistant" &&
      message.status === "processing" &&
      message.questions &&
      !message.questions.answers,
  );

  useEffect(() => {
    void useComposerStore.persist.rehydrate();
  }, []);

  useEffect(() => {
    const consumePending = () => {
      const request = takePendingAgentRequest();
      if (!request) return;
      const { snippet, prefill } = request;
      if (snippet) {
        setSnippets((current) =>
          [...current, toSnippet(snippet)].slice(-MAX_CONTEXT_SNIPPETS),
        );
      }
      if (prefill) setValue((current) => current || prefill);
      textareaRef.current?.focus();
    };
    // The panel may have been revealed (⌘L / "Ask agent") just before mount.
    consumePending();

    const focusOnShortcut = (event: globalThis.KeyboardEvent) => {
      if (matchesCommand(event, "agent.focus")) {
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

  const activeFile =
    activeFilePath &&
    activeFilePath !== dismissedActive &&
    !paths.includes(activeFilePath)
      ? activeFilePath
      : null;

  const menuOpen = mention !== null || browsing !== null;
  const pickerQuery = mention?.query ?? browsing ?? "";
  const attached = useMemo(
    () => (activeFile ? [activeFile, ...paths] : paths),
    [activeFile, paths],
  );
  const { options, loading: optionsLoading } = useContextPickerOptions({
    projectId,
    open: menuOpen,
    query: pickerQuery,
    attached: paths,
    activeFilePath,
  });
  const activeOption =
    options.length > 0 ? Math.min(highlight, options.length - 1) : -1;

  const fileInfo = useContextFileInfo(projectId, attached);
  const chipDirs = clashDirs([
    ...attached,
    ...snippets.map((snippet) => snippet.path),
  ]);

  const text = value.trim();
  const visionBlocked = images.images.length > 0 && !supportsVision(modelRef);
  // Agent and Plan mode work through tools; some local models have none.
  const toolsBlocked =
    mode !== "ask" &&
    availableModels?.models.find((model) => model.ref === modelRef)?.tools ===
      false;
  const canSend =
    (text.length > 0 || images.images.length > 0) &&
    !sending &&
    !images.uploading &&
    !visionBlocked &&
    !toolsBlocked;

  const updateMention = (next: string, caret: number) => {
    const found = findMention(next, caret);
    setMention(found);
    if (found?.query !== mention?.query) setHighlight(0);
  };

  const addPaths = (added: string[]) =>
    setPaths((current) =>
      [...current, ...added.filter((path) => !current.includes(path))].slice(
        -MAX_CONTEXT_PATHS,
      ),
    );

  const closePicker = () => {
    setMention(null);
    setBrowsing(null);
  };

  const pickOption = (option: PickerOption) => {
    if (option.kind === "file") addPaths([option.result.file.path]);
    if (option.kind === "tabs") addPaths(option.paths);
    if (option.kind === "selection") {
      setSnippets((current) =>
        [...current, toSnippet(option.snippet)].slice(-MAX_CONTEXT_SNIPPETS),
      );
    }
    // Typed "@query" is replaced by the chip.
    let caret: number | null = null;
    if (mention) {
      const end = mention.start + 1 + mention.query.length;
      setValue(value.slice(0, mention.start) + value.slice(end));
      caret = mention.start;
    }
    closePicker();
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      if (caret !== null) textareaRef.current?.setSelectionRange(caret, caret);
    });
  };

  const openPicker = () => {
    setMention(null);
    setBrowsing("");
    setHighlight(0);
    requestAnimationFrame(() => searchRef.current?.focus());
  };

  /** Arrows, Enter/Tab and Escape for whichever input drives the picker. */
  const handlePickerKey = (event: KeyboardEvent<HTMLElement>) => {
    if (!menuOpen) return false;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      const fromSearch = browsing !== null;
      closePicker();
      if (fromSearch) textareaRef.current?.focus();
      return true;
    }
    if (options.length === 0) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = (activeOption + step + options.length) % options.length;
      setHighlight(next);
      document
        .getElementById(optionId(listId, next))
        ?.scrollIntoView({ block: "nearest" });
      return true;
    }
    const mod = event.metaKey || event.ctrlKey;
    if (
      (event.key === "Enter" && !mod && !event.shiftKey) ||
      (event.key === "Tab" && !event.shiftKey)
    ) {
      event.preventDefault();
      if (!event.repeat) pickOption(options[activeOption]);
      return true;
    }
    return false;
  };

  const submit = async () => {
    if (!canSend || inFlight.current) return;
    inFlight.current = true;
    const contextPaths = activeFile ? [activeFile, ...paths] : paths;
    const context =
      contextPaths.length || snippets.length
        ? {
            paths: contextPaths.slice(0, MAX_CONTEXT_PATHS),
            snippets,
          }
        : undefined;

    const sent = { value, paths, snippets, images: images.images };
    const attachments = images.attachments;
    const submission: ComposerSubmission = {
      text,
      mode,
      context,
      attachments: attachments.length > 0 ? attachments : undefined,
    };
    setSending(true);
    try {
      let accepted = true;
      if (running) {
        setQueue((current) => [...current, { id: Date.now(), submission }]);
      } else {
        accepted = await onSubmit(submission);
      }
      if (accepted) {
        // Keep anything added while the message was sending.
        setValue((current) => (current === sent.value ? "" : current));
        setPaths((current) =>
          current.filter((path) => !sent.paths.includes(path)),
        );
        setSnippets((current) =>
          current.filter((snippet) => !sent.snippets.includes(snippet)),
        );
        setMention(null);
        images.release(sent.images.map((image) => image.key));
      }
    } finally {
      inFlight.current = false;
      setSending(false);
      textareaRef.current?.focus();
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    const mod = event.metaKey || event.ctrlKey;

    if (mention && handlePickerKey(event)) return;

    // ⌘. (customisable) or ⇧Tab cycles Agent → Ask → Plan.
    if (
      matchesCommand(event.nativeEvent, "composer.cycleMode") ||
      (event.key === "Tab" && event.shiftKey)
    ) {
      event.preventDefault();
      const index = AGENT_MODES.findIndex((option) => option.value === mode);
      setMode(AGENT_MODES[(index + 1) % AGENT_MODES.length].value);
      return;
    }
    if (event.key === "Enter" && (mod || !event.shiftKey)) {
      event.preventDefault();
      // A held Enter repeats; only the first press sends.
      if (!event.repeat) void submit();
    }
  };

  const handleDrop = (event: DragEvent<HTMLFormElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    setDragging(false);
    images.add([...event.dataTransfer.files]);
  };

  const roomy = density === "roomy";
  const contextItems: ContextItem[] = [
    ...(activeFile
      ? [
          {
            key: `auto:${activeFile}`,
            chip: (
              <ContextChip
                kind="file"
                path={activeFile}
                label={baseName(activeFile)}
                dir={chipDirs.get(activeFile)}
                info={fileInfo.get(activeFile)}
                auto
                onPin={() => addPaths([activeFile])}
                onRemove={() => setDismissedActive(activeFile)}
              />
            ),
          },
        ]
      : []),
    ...paths.map((path) => ({
      key: `path:${path}`,
      chip: (
        <ContextChip
          kind="file"
          path={path}
          label={baseName(path)}
          dir={chipDirs.get(path)}
          info={fileInfo.get(path)}
          onRemove={() =>
            setPaths((current) => current.filter((p) => p !== path))
          }
        />
      ),
    })),
    ...snippets.map((snippet, index) => ({
      key: `snippet:${index}:${snippet.path}`,
      chip: (
        <ContextChip
          kind="snippet"
          path={snippet.path}
          label={snippetLabel(snippet)}
          onRemove={() =>
            setSnippets((current) => current.filter((_, i) => i !== index))
          }
        />
      ),
    })),
  ];

  const placeholder = running
    ? "Queue a follow-up…"
    : messages.length > 0
      ? "Add follow-up…"
      : mode === "ask"
        ? "Ask about this project, @ for context"
        : "Plan, build, @ for context";
  const currentMode =
    AGENT_MODES.find((option) => option.value === mode) ?? AGENT_MODES[0];
  const roundButton =
    "size-8 shrink-0 rounded-full pointer-coarse:size-10 [&_svg]:size-4";

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <BudgetBanner />
      {pendingQuestions?.questions?.approval ? (
        <McpApprovalCard
          key={`${pendingQuestions._id}-${pendingQuestions.questions.approval.tool}-${pendingQuestions.questions.approval.args}`}
          message={pendingQuestions}
          approval={pendingQuestions.questions.approval}
        />
      ) : (
        pendingQuestions?.questions && (
          <QuestionsCard
            key={pendingQuestions._id}
            message={pendingQuestions}
            questions={pendingQuestions.questions}
          />
        )
      )}
      {queue.length > 0 && (
        <ul aria-label="Queued messages" className="flex flex-col gap-1 px-1">
          {queue.map((item) => (
            <li
              key={item.id}
              className="bg-muted/50 flex h-8 min-w-0 items-center gap-2 rounded-lg pr-1 pl-2.5 text-[13px]"
            >
              <ClockIcon
                aria-hidden
                className="text-faint-foreground size-3.5 shrink-0 stroke-[1.5]"
              />
              <span className="text-muted-foreground min-w-0 flex-1 truncate">
                {item.submission.text || "Images"}
              </span>
              <span className="text-faint-foreground shrink-0 text-[11px] max-sm:hidden">
                Sends when Flint finishes
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Remove queued message"
                onClick={() =>
                  setQueue((current) =>
                    current.filter((queued) => queued.id !== item.id),
                  )
                }
              >
                <XIcon />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className={cn(
          "bg-card edge-paper @container relative flex flex-col rounded-2xl shadow-[0_10px_30px_-14px_oklch(0_0_0/0.45)] transition-shadow duration-(--duration-fast) focus-within:shadow-[0_0_0_1px_var(--ring),0_10px_30px_-14px_oklch(0_0_0/0.45)]",
          dragging && "shadow-[0_0_0_1px_var(--ring)]",
        )}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        onDragOver={(event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
          setDragging(true);
        }}
        onDragLeave={(event) => {
          if (
            !event.currentTarget.contains(event.relatedTarget as Node | null)
          ) {
            setDragging(false);
          }
        }}
        onDrop={handleDrop}
      >
        {dragging && (
          <div
            aria-hidden
            className="bg-card/90 text-muted-foreground pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-1.5 rounded-[inherit] text-[13px]"
          >
            <ImageIcon className="size-4 stroke-[1.5]" />
            Drop images to attach
          </div>
        )}
        {menuOpen && (
          <ContextPicker
            id={listId}
            options={options}
            loading={optionsLoading}
            query={pickerQuery}
            highlight={activeOption}
            onHighlight={setHighlight}
            onPick={pickOption}
            className="absolute right-0 bottom-full left-0 z-20 mb-1.5"
            search={
              browsing !== null && (
                <div className="border-border flex h-9 items-center gap-2 border-b px-2.5">
                  <SearchIcon
                    aria-hidden
                    className="text-faint-foreground size-3.5 shrink-0"
                  />
                  <input
                    ref={searchRef}
                    value={browsing}
                    role="combobox"
                    aria-label="Search files to add as context"
                    aria-autocomplete="list"
                    aria-expanded
                    aria-controls={listId}
                    aria-activedescendant={
                      activeOption >= 0
                        ? optionId(listId, activeOption)
                        : undefined
                    }
                    placeholder="Search files…"
                    onChange={(event) => {
                      setBrowsing(event.target.value);
                      setHighlight(0);
                    }}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing) return;
                      handlePickerKey(event);
                    }}
                    onBlur={(event) => {
                      // The toggle closes it itself; closing here would reopen it.
                      const next = event.relatedTarget as HTMLElement | null;
                      if (next?.closest("[data-context-add]")) return;
                      setBrowsing(null);
                    }}
                    className="placeholder:text-faint-foreground min-w-0 flex-1 bg-transparent text-[13px] outline-none"
                  />
                </div>
              )
            }
          />
        )}

        <ContextRow
          items={contextItems}
          expanded={expanded}
          onExpandedChange={setExpanded}
          compactButton={contextItems.length > 0}
          pickerOpen={browsing !== null}
          onAddContext={() =>
            browsing !== null ? closePicker() : openPicker()
          }
        />

        {images.images.length > 0 && (
          <ComposerImages images={images.images} onRemove={images.remove} />
        )}
        {visionBlocked && (
          <VisionWarning
            fallbackRef={pickVisionModel(availableModels)}
            onSwitch={onModelChange}
          />
        )}
        {toolsBlocked && (
          <ToolsWarning
            fallbackRef={pickToolModel(availableModels)}
            onSwitch={onModelChange}
            onAskMode={() => setMode("ask")}
          />
        )}

        <label htmlFor={inputId} className="sr-only">
          Message the Flint agent
        </label>
        <Textarea
          id={inputId}
          ref={textareaRef}
          value={value}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={mention !== null}
          aria-controls={mention ? listId : undefined}
          aria-activedescendant={
            mention && activeOption >= 0
              ? optionId(listId, activeOption)
              : undefined
          }
          onChange={(event) => {
            setValue(event.target.value);
            updateMention(event.target.value, event.target.selectionStart);
          }}
          onSelect={(event) =>
            updateMention(value, event.currentTarget.selectionStart)
          }
          onBlur={() => setMention(null)}
          onKeyDown={handleKeyDown}
          onPaste={(event) => {
            const pasted = [...event.clipboardData.files].filter((file) =>
              file.type.startsWith("image/"),
            );
            if (pasted.length === 0) return;
            if (!event.clipboardData.getData("text/plain"))
              event.preventDefault();
            images.add(pasted);
          }}
          placeholder={placeholder}
          rows={1}
          className={cn(
            "placeholder:text-faint-foreground resize-none border-0 bg-transparent px-3.5 pt-3 pb-1 shadow-none hover:border-0 focus-visible:bg-transparent focus-visible:outline-none dark:bg-transparent",
            roomy
              ? "max-h-72 min-h-16 text-[14px] leading-relaxed max-sm:min-h-11"
              : "max-h-52 min-h-11 text-[13px]",
          )}
        />
        <div className="flex items-center gap-1 px-2 pb-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Attach files or images"
                className="text-muted-foreground hover:text-foreground rounded-full"
              >
                <PlusIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              side="top"
              className="w-56"
              onCloseAutoFocus={(event) => event.preventDefault()}
            >
              <DropdownMenuItem onSelect={() => openPicker()}>
                <AtSignIcon />
                Files and folders
                <DropdownMenuShortcut>@</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={images.images.length >= MAX_ATTACHMENTS}
                onSelect={() => fileInputRef.current?.click()}
              >
                <ImageIcon />
                Images
                <DropdownMenuShortcut className="tabular-nums">
                  {images.images.length > 0
                    ? `${images.images.length}/${MAX_ATTACHMENTS}`
                    : "⌘V"}
                </DropdownMenuShortcut>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPT_IMAGES}
            multiple
            hidden
            onChange={(event) => {
              images.add([...(event.target.files ?? [])]);
              event.target.value = "";
            }}
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Mode: ${currentMode.label}`}
                title={`${currentMode.hint} (⌘. to switch)`}
                className="bg-muted/70 hover:bg-muted text-foreground h-7 shrink-0 gap-1 rounded-full px-2 text-xs font-medium shadow-[0_1px_2px_oklch(0_0_0/0.2)] @[20rem]:gap-1.5 @[20rem]:px-2.5 [&_svg]:size-3.5 [&_svg]:stroke-[1.5]"
              >
                {MODE_ICONS[mode]}
                {/* Icon only while the composer is narrow (the editor's agent panel). */}
                <span className="hidden @[20rem]:inline">
                  {currentMode.label}
                </span>
                <ChevronDownIcon className="text-muted-foreground -mr-0.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              side="top"
              className="w-60"
              onCloseAutoFocus={(event) => event.preventDefault()}
            >
              {AGENT_MODES.map((option) => (
                <DropdownMenuItem
                  key={option.value}
                  onSelect={() => setMode(option.value)}
                  className="items-start py-2"
                >
                  <span className="mt-0.5">{MODE_ICONS[option.value]}</span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span>{option.label}</span>
                    <span className="text-muted-foreground text-xs">
                      {option.hint}
                    </span>
                  </span>
                  {option.value === mode && (
                    <CheckIcon className="mt-0.5" aria-label="Selected" />
                  )}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="min-w-0 flex-1">
            <ModelPicker
              purpose="chat"
              value={modelRef}
              onChange={onModelChange}
              open={modelPickerOpen}
              onOpenChange={setModelPickerOpen}
              plain
            />
          </div>
          <McpIndicator
            projectId={projectId}
            threadId={threadId}
            localModel={modelRef.startsWith("ollama:")}
          />
          <RulesIndicator projectId={projectId} />
          {running && text && (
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
            <Button
              type="button"
              aria-label="Stop"
              title="Stop the agent"
              onClick={onStop}
              className={roundButton}
            >
              <SquareIcon className="!size-3 fill-current" />
            </Button>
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
      </form>
    </div>
  );
};
