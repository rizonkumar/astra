"use client";

import { ImageIcon, SearchIcon } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from "react";

import { Textarea } from "@/components/ui/textarea";
import {
  onAskAgent,
  takePendingAgentRequest,
  type AskAgentDetail,
} from "@/features/editor/lib/agent-bridge";
import { useAvailableModels } from "@/features/settings/hooks/use-available-models";
import { matchesCommand } from "@/features/keybindings/use-shortcuts";
import { BudgetBanner } from "@/features/usage/components/budget-banner";
import { supportsVision } from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import {
  MAX_CONTEXT_PATHS,
  MAX_CONTEXT_SNIPPETS,
  MAX_SNIPPET_CHARS,
} from "../constants";
import { useImageAttachments } from "../hooks/use-image-attachments";
import { baseName, clashDirs } from "../lib/context-files";
import {
  expandSkill,
  findSlash,
  parseInvocation,
  takesArguments,
  type SlashCommand,
} from "../lib/slash-commands";
import { useMessageQueue } from "../hooks/use-message-queue";
import { useVoiceInput } from "../hooks/use-voice-input";
import { isPickKey, listboxStep, stepIndex } from "../lib/listbox-keys";
import { findMention } from "../lib/mention";
import { pickToolModel, pickVisionModel } from "../lib/model-fallback";
import {
  useComposerStore,
  type ComposerDraft,
} from "../store/use-composer-store";
import {
  AGENT_MODES,
  type AgentMode,
  type ContextSnippet,
  type Message,
  type ComposerSubmission,
} from "../types";
import { ComposerToolbar } from "./composer-toolbar";
import { QueuedMessages } from "./queued-messages";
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
import {
  SlashMenu,
  slashOptionId,
  useFilteredCommands,
  useSlashCommands,
} from "./slash-menu";
import { QuestionsCard } from "./questions-card";
import { requestRulesPopover } from "./rules-indicator";
import { McpApprovalCard } from "@/features/mcp/components/mcp-approval-card";
import { requestMcpPopover } from "@/features/mcp/components/mcp-indicator";
import { openSettings } from "@/features/settings/store/use-settings-dialog";
import { usePeople } from "@/features/members/hooks/use-people";

interface ComposerProps {
  projectId: Id<"projects">;
  /** "compact" for the editor's side panel, "roomy" for the Agent layout. */
  density: "compact" | "roomy";
  /** A reply is running: show Stop; messages sent now wait in a queue. */
  running: boolean;
  /** The open thread; each has its own queue. */
  threadId?: Id<"conversations"> | null;
  /** The thread's messages aren't here yet, so `running` can't be known. */
  loading?: boolean;
  /** The open thread's messages: drive the placeholder and agent questions. */
  messages?: Message[];
  modelRef: string;
  onModelChange: (modelRef: string) => void;
  /** Resolves `true` when the message was accepted, which clears the input. */
  onSubmit: (submission: ComposerSubmission) => Promise<boolean>;
  onStop: () => void;
  /** The editor's active file; attached by default until removed. */
  activeFilePath?: string | null;
  /** Starts a new thread (the /new command). */
  onNewThread?: () => void;
  /** Summarises the thread (the /compact command and the context meter). */
  onCompact?: () => void;
}

const toSnippet = (detail: AskAgentDetail): ContextSnippet => ({
  path: detail.fileName,
  fromLine: detail.fromLine,
  toLine: detail.toLine,
  code: detail.code.slice(0, MAX_SNIPPET_CHARS),
});

const composerPlaceholder = ({
  running,
  hasMessages,
  mode,
}: {
  running: boolean;
  hasMessages: boolean;
  mode: AgentMode;
}) => {
  if (running) return "Queue a follow-up…";
  if (hasMessages) return "Add follow-up…";
  if (mode === "ask") {
    return "Ask about this project, @ for context, / for commands";
  }
  return "Plan, build, @ for context, / for commands";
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
  loading = false,
  messages = [],
  modelRef,
  onModelChange,
  onSubmit,
  onStop,
  activeFilePath,
  onNewThread,
  onCompact,
}: ComposerProps) => {
  const [value, setValue] = useState(
    () => useComposerStore.getState().draft?.text ?? "",
  );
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
  /** "/que" being typed: the slash command menu is open. */
  const [slash, setSlash] = useState<{ start: number; query: string } | null>(
    null,
  );
  const [slashHighlight, setSlashHighlight] = useState(0);
  /** Bumped when the mode changes from the keyboard, to replay the pill's flash. */
  const [modeFlash, setModeFlash] = useState(0);
  const [dragging, setDragging] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  // Set synchronously, so a second Enter (or Enter + click) before React
  // re-renders can't send the same message twice.
  const inFlight = useRef(false);
  const images = useImageAttachments(projectId);
  const voice = useVoiceInput(setValue);
  const { data: availableModels } = useAvailableModels();
  const listId = useId();
  const inputId = useId();

  const mode = useComposerStore((store) => store.mode);
  const setMode = useComposerStore((store) => store.setMode);
  const modelPickerOpen = useComposerStore((store) => store.modelPickerOpen);
  const setModelPickerOpen = useComposerStore(
    (store) => store.setModelPickerOpen,
  );
  const setDraft = useComposerStore((store) => store.setDraft);

  // "Edit from here" puts a message back to be changed and resent. A draft
  // requested while this composer is open arrives through the subscription;
  // one requested before it mounted is the initial text (see `useState`).
  const takeDraft = useCallback(
    (draft: ComposerDraft) => {
      setMode(draft.mode);
      setDraft(null);
      requestAnimationFrame(() => {
        const textarea = textareaRef.current;
        textarea?.focus();
        textarea?.setSelectionRange(draft.text.length, draft.text.length);
      });
    },
    [setDraft, setMode],
  );
  useEffect(() => {
    const pending = useComposerStore.getState().draft;
    if (pending) takeDraft(pending);
    return useComposerStore.subscribe((state) => {
      if (!state.draft) return;
      const { text, add } = state.draft;
      const typed = add ? (textareaRef.current?.value.trimEnd() ?? "") : "";
      const next = typed && typed !== text ? `${typed}\n\n${text}` : text;
      setValue(next);
      takeDraft({ ...state.draft, text: next });
    });
  }, [takeDraft]);

  const {
    queue,
    enqueue,
    remove: removeQueued,
    retry: retryQueued,
  } = useMessageQueue({ threadId, running, loading, onSubmit });

  const pendingQuestions = messages.findLast(
    (message) =>
      message.role === "assistant" &&
      message.status === "processing" &&
      message.questions &&
      !message.questions.answers,
  );
  // Only whoever started a run may answer it: it uses their keys and browser.
  const { authorOf } = usePeople(projectId);
  const waitingFor = pendingQuestions && authorOf(pendingQuestions);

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
  const chipDirs = useMemo(
    () => clashDirs([...attached, ...snippets.map((snippet) => snippet.path)]),
    [attached, snippets],
  );

  const allCommands = useSlashCommands(projectId);
  const slashCommands = useFilteredCommands(allCommands, slash?.query ?? "");
  const activeSlash =
    slash && slashCommands.length > 0
      ? Math.min(slashHighlight, slashCommands.length - 1)
      : -1;
  const skills = useMemo(
    () =>
      new Map(
        allCommands.flatMap((command) =>
          command.kind === "skill" ? [[command.name, command] as const] : [],
        ),
      ),
    [allCommands],
  );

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
    const command = found ? null : findSlash(next, caret);
    setSlash(command);
    if (command?.query !== slash?.query) setSlashHighlight(0);
  };

  const cycleMode = (step: 1 | -1 = 1) => {
    const index = AGENT_MODES.findIndex((option) => option.value === mode);
    const next =
      AGENT_MODES[(index + step + AGENT_MODES.length) % AGENT_MODES.length];
    setMode(next.value);
    setModeFlash((count) => count + 1);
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
    const step = listboxStep(event);
    if (step !== 0) {
      event.preventDefault();
      const next = stepIndex(activeOption, step, options.length);
      setHighlight(next);
      document
        .getElementById(optionId(listId, next))
        ?.scrollIntoView({ block: "nearest" });
      return true;
    }
    if (isPickKey(event)) {
      event.preventDefault();
      if (!event.repeat) pickOption(options[activeOption]);
      return true;
    }
    return false;
  };

  /** The prompt without the typed "/command", and where it was. */
  const withoutSlash = () => {
    if (!slash) return { rest: value, at: value.length };
    const end = slash.start + 1 + slash.query.length;
    const rest = value.slice(0, slash.start) + value.slice(end);
    return { rest: rest.replace(/^ +/, ""), at: slash.start };
  };

  const focusAt = (caret: number) =>
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(caret, caret);
    });

  const pickCommand = (command: SlashCommand) => {
    const { rest, at } = withoutSlash();
    setSlash(null);
    if (command.kind === "mode") {
      setValue(rest);
      setMode(command.name);
      setModeFlash((count) => count + 1);
      focusAt(at);
      return;
    }
    if (command.kind === "action") {
      if (command.name === "help") {
        // Show the whole list again.
        const next = value.slice(0, at) + "/" + rest.slice(at);
        setValue(next);
        setSlash({ start: at, query: "" });
        setSlashHighlight(0);
        focusAt(at + 1);
        return;
      }
      setValue(command.name === "clear" ? "" : rest);
      if (command.name === "new") onNewThread?.();
      if (command.name === "compact") onCompact?.();
      if (command.name === "model") setModelPickerOpen(true);
      if (command.name === "rules" && !requestRulesPopover()) {
        openSettings("agent");
      }
      if (command.name === "mcp" && !requestMcpPopover()) openSettings("mcp");
      if (command.name === "clear") {
        setPaths([]);
        setSnippets([]);
      }
      // A popover that just opened keeps focus; refocusing the input would close it.
      if (!["model", "rules", "mcp"].includes(command.name)) {
        focusAt(command.name === "clear" ? 0 : at);
      }
      return;
    }
    // Skills: one that takes input waits for it ("/fix " + what to fix);
    // one that doesn't runs at once unless other text is typed.
    if (takesArguments(command.prompt) || rest.trim()) {
      const token = `/${command.name} `;
      const next = rest.trim()
        ? `${token}${rest.trim()}`
        : value.slice(0, at) + token + rest.slice(at);
      setValue(next);
      focusAt(rest.trim() ? next.length : at + token.length);
      return;
    }
    setValue("");
    void submit(expandSkill(command.prompt, ""));
  };

  /** Arrows (and ⇧Tab), Enter/Tab and Escape while the slash menu is open. */
  const handleSlashKey = (event: KeyboardEvent<HTMLElement>) => {
    if (!slash) return false;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setSlash(null);
      return true;
    }
    const count = slashCommands.length;
    if (count === 0) return false;
    const step = listboxStep(event);
    if (step !== 0) {
      event.preventDefault();
      const next = stepIndex(activeSlash, step, count);
      setSlashHighlight(next);
      document
        .getElementById(slashOptionId(listId, next))
        ?.scrollIntoView({ block: "nearest" });
      return true;
    }
    if (isPickKey(event)) {
      event.preventDefault();
      if (!event.repeat) pickCommand(slashCommands[activeSlash]);
      return true;
    }
    return false;
  };

  const submit = async (override?: string) => {
    // A typed "/skill args" sends the skill's prompt.
    const invoked = override
      ? null
      : parseInvocation(text, new Set(skills.keys()));
    const skill = invoked ? skills.get(invoked.name) : undefined;
    const outgoing =
      override ??
      (invoked && skill?.kind === "skill"
        ? expandSkill(skill.prompt, invoked.args)
        : text);
    const sendable =
      (outgoing.length > 0 || images.images.length > 0) &&
      !sending &&
      !images.uploading &&
      !visionBlocked &&
      !toolsBlocked;
    if (!sendable || inFlight.current) return;
    inFlight.current = true;
    voice.cancel();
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
      text: outgoing,
      mode,
      context,
      attachments: attachments.length > 0 ? attachments : undefined,
    };
    setSending(true);
    try {
      let accepted = true;
      if (running) {
        enqueue(submission);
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
        setSlash(null);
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
    if (slash && handleSlashKey(event)) return;

    // ⌘. (customisable) or ⇧Tab cycles Agent → Ask → Plan.
    if (
      matchesCommand(event.nativeEvent, "composer.cycleMode") ||
      (event.key === "Tab" && event.shiftKey)
    ) {
      event.preventDefault();
      cycleMode();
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

  const placeholder = composerPlaceholder({
    running,
    hasMessages: messages.length > 0,
    mode,
  });
  const currentMode =
    AGENT_MODES.find((option) => option.value === mode) ?? AGENT_MODES[0];

  let activeDescendant: string | undefined;
  if (mention && activeOption >= 0) {
    activeDescendant = optionId(listId, activeOption);
  } else if (slash && activeSlash >= 0) {
    activeDescendant = slashOptionId(listId, activeSlash);
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <BudgetBanner />
      <span className="sr-only" aria-live="polite">
        {modeFlash > 0 ? `${currentMode.label} mode` : ""}
      </span>
      {pendingQuestions && waitingFor ? (
        <p
          role="status"
          className="bg-card edge-paper text-muted-foreground rounded-xl px-3 py-2.5 text-[13px]"
        >
          The agent asked {waitingFor} something. It goes on once they answer.
        </p>
      ) : pendingQuestions?.questions?.approval ? (
        <McpApprovalCard
          key={`${pendingQuestions._id}-${pendingQuestions.questions.approval.tool}-${pendingQuestions.questions.approval.args}`}
          message={pendingQuestions}
          approval={pendingQuestions.questions.approval}
        />
      ) : (
        pendingQuestions?.questions && (
          <QuestionsCard
            key={`${pendingQuestions._id}-${JSON.stringify(pendingQuestions.questions.items)}`}
            message={pendingQuestions}
            questions={pendingQuestions.questions}
          />
        )
      )}
      <QueuedMessages
        queue={queue}
        onRemove={removeQueued}
        onRetry={retryQueued}
      />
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
        {slash && (
          <SlashMenu
            id={listId}
            commands={slashCommands}
            highlight={activeSlash}
            onHighlight={setSlashHighlight}
            onPick={pickCommand}
            className="absolute right-0 bottom-full left-0 z-20 mb-1.5"
          />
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
          aria-expanded={mention !== null || slash !== null}
          aria-controls={mention || slash ? listId : undefined}
          aria-activedescendant={activeDescendant}
          onChange={(event) => {
            // Typing takes over: more dictation would overwrite it.
            voice.cancel();
            setValue(event.target.value);
            updateMention(event.target.value, event.target.selectionStart);
          }}
          onSelect={(event) =>
            updateMention(
              event.currentTarget.value,
              event.currentTarget.selectionStart,
            )
          }
          onBlur={() => {
            setMention(null);
            setSlash(null);
          }}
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
        <ComposerToolbar
          projectId={projectId}
          threadId={threadId}
          mode={mode}
          modeFlash={modeFlash}
          onModeChange={setMode}
          modelRef={modelRef}
          onModelChange={onModelChange}
          modelPickerOpen={modelPickerOpen}
          onModelPickerOpenChange={setModelPickerOpen}
          availableModels={availableModels}
          imageCount={images.images.length}
          onAddImages={images.add}
          voice={voice}
          onToggleVoice={() => {
            if (voice.listening) voice.stop();
            else voice.start(value);
            textareaRef.current?.focus();
          }}
          onOpenPicker={openPicker}
          onNewThread={onNewThread}
          onCompact={onCompact}
          running={running}
          hasContent={text.length > 0 || images.images.length > 0}
          canSend={canSend}
          onStop={onStop}
        />
      </form>
    </div>
  );
};
