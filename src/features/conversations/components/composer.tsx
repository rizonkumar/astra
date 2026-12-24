"use client";

import { PaperclipIcon, SearchIcon } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type SetStateAction,
} from "react";
import { toast } from "sonner";

import { Textarea } from "@/components/ui/textarea";
import {
  onAskAgent,
  onStopRun,
  takePendingAgentRequest,
  type AskAgentDetail,
} from "@/features/editor/lib/agent-bridge";
import { FigmaFrames } from "@/features/figma/components/figma-frames";
import { useFigmaFrames } from "@/features/figma/hooks/use-figma-frames";
import {
  isReading,
  readsOf,
  whenRead,
} from "@/features/figma/store/use-frame-reads";
import { useAvailableModels } from "@/features/settings/hooks/use-available-models";
import {
  matchesCommand,
  useShortcuts,
} from "@/features/keybindings/use-shortcuts";
import { BudgetBanner } from "@/features/usage/components/budget-banner";
import { ensureModel } from "@/features/onboarding/store/use-connect-model";
import { supportsPdf, supportsVision } from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { AttachmentKind } from "../../../../convex/lib/attachments";
import {
  MAX_CONTEXT_PATHS,
  MAX_CONTEXT_SNIPPETS,
  MAX_SNIPPET_CHARS,
} from "../constants";
import { moveUploads, useAttachments } from "../hooks/use-attachments";
import { addSnippet, baseName, clashDirs } from "../lib/context-files";
import {
  expandSkill,
  findSlash,
  parseInvocation,
  takesArguments,
  type SlashCommand,
} from "../lib/slash-commands";
import { useConversation } from "../hooks/use-conversations";
import { useMessageQueue } from "../hooks/use-message-queue";
import { useVoiceInput } from "../hooks/use-voice-input";
import { isPickKey, listboxStep, stepIndex } from "../lib/listbox-keys";
import { findMention } from "../lib/mention";
import {
  pickPdfModel,
  pickToolModel,
  pickVisionModel,
} from "../lib/model-fallback";
import { draftKey, EMPTY_DRAFT, type ThreadDraft } from "../lib/drafts";
import { isRecalled, promptsOf, recallPrompt } from "../lib/prompt-history";
import {
  useComposerStore,
  type ComposerDraft,
} from "../store/use-composer-store";
import {
  flushDrafts,
  syncDrafts,
  useDraftStore,
} from "../store/use-draft-store";
import { useExtraFiles } from "../store/use-extra-files";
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
  ComposerFiles,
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
import { ExtraFiles } from "./extra-files";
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
  /** Which thread opens isn't known yet; what is typed follows into it. */
  resolving?: boolean;
  /** The open thread's messages: drive the placeholder and agent questions. */
  messages?: Message[];
  modelRef: string;
  onModelChange: (modelRef: string) => void;
  /** Resolves `true` when the message was accepted, which clears the input. */
  onSubmit: (submission: ComposerSubmission) => Promise<boolean>;
  onStop: () => void;
  /** The editor's active file; attached by default until removed. */
  activeFilePath?: string | null;
  /** A thread started from here gets a branch of its own. */
  startsOnBranch?: boolean;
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

/** "/new do this": the rest goes on in the thread it opens. */
let carried: { from: string; text: string; at: number } | null = null;
const CARRY_MS = 10_000;
const carryText = (from: string, text: string) => {
  carried = { from, text, at: Date.now() };
};
const takeCarried = () => {
  const carry = carried;
  carried = null;
  return carry && Date.now() - carry.at <= CARRY_MS ? carry : null;
};

const hasFiles = (event: DragEvent) =>
  event.dataTransfer.types.includes("Files");

/**
 * The prompt input shared by both layouts: a raised box with the context
 * chips, the auto-growing input, and a bottom row of + (context, files), the
 * Agent/Ask pill, the model name and a round send button that becomes Stop
 * while a reply runs. Messages sent during a run are queued above it and go
 * out when the run settles; the agent's open questions show above it too.
 * Enter or ⌘Enter sends, Shift+Enter is a newline, ↑ recalls earlier prompts,
 * ⌘L focuses from anywhere, ⌘. flips the mode and ⌘⇧. stops the run. What is
 * typed or attached is kept per thread, across reloads.
 */
export const Composer = ({
  projectId,
  density,
  running,
  threadId = null,
  resolving = false,
  messages = [],
  modelRef,
  onModelChange,
  onSubmit,
  onStop,
  activeFilePath,
  startsOnBranch = false,
  onNewThread,
  onCompact,
}: ComposerProps) => {
  // What is typed and attached belongs to the thread (or to the project's
  // next thread), so it stays there and survives a reload.
  const key = resolving
    ? `pending:${projectId}`
    : draftKey(projectId, threadId);
  const draft = useDraftStore((store) => store.drafts[key] ?? EMPTY_DRAFT);
  const updateDraft = useDraftStore((store) => store.update);
  const moveDraft = useDraftStore((store) => store.move);
  const { text: value, paths, snippets } = draft;
  const keyRef = useRef(key);
  const setField = useCallback(
    <F extends "text" | "paths" | "snippets">(
      field: F,
      next: SetStateAction<ThreadDraft[F]>,
    ) =>
      useDraftStore.getState().update(keyRef.current, (current) => {
        const resolved =
          typeof next === "function"
            ? (next as (value: ThreadDraft[F]) => ThreadDraft[F])(
                current[field],
              )
            : next;
        return resolved === current[field]
          ? current
          : { ...current, [field]: resolved };
      }),
    [],
  );
  const setValue = useCallback(
    (next: SetStateAction<string>) => setField("text", next),
    [setField],
  );
  const setPaths = (next: SetStateAction<string[]>) => setField("paths", next);
  const setSnippets = useCallback(
    (next: SetStateAction<ContextSnippet[]>) => setField("snippets", next),
    [setField],
  );
  const [sending, setSending] = useState(false);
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
  /** Escape was the last key: ⇧Tab then moves back instead of changing mode. */
  const escaped = useRef(false);
  const attachments = useAttachments(projectId, key);
  const addingExtras = useExtraFiles((store) =>
    Boolean(store.offers[key]?.adding),
  );
  const thread = useConversation(threadId);
  const figma = useFigmaFrames(projectId, key);
  /** What had focus is gone. On a phone this would only open the keyboard. */
  const focusAfterRemoval = () => {
    if (window.matchMedia("(pointer: coarse)").matches) return;
    textareaRef.current?.focus();
  };
  const formRef = useRef<HTMLFormElement>(null);
  // A new thread in the Agent layout begins with typing, however it was opened.
  const startsThread = density === "roomy" && threadId === null;
  useEffect(() => {
    if (startsThread) focusAfterRemoval();
  }, [startsThread, projectId]);
  /** Send was pressed while a Figma frame was still being read. */
  const [waiting, setWaiting] = useState(false);
  const waitId = useRef(0);
  const voice = useVoiceInput(setValue);
  const cancelVoice = voice.cancel;
  /** The earlier prompt ↑ last put in the input. */
  const recalled = useRef<number | null>(null);
  const prompts = useMemo(() => promptsOf(messages), [messages]);
  const { data: availableModels } = useAvailableModels();
  const listId = useId();
  const inputId = useId();

  const [shownKey, setShownKey] = useState(key);
  if (shownKey !== key) {
    setShownKey(key);
    setMention(null);
    setBrowsing(null);
    setSlash(null);
    setExpanded(false);
    setWaiting(false);
  }

  const mode = useComposerStore((store) => store.mode);
  const setMode = useComposerStore((store) => store.setMode);
  const modelPickerOpen = useComposerStore((store) => store.modelPickerOpen);
  const setModelPickerOpen = useComposerStore(
    (store) => store.setModelPickerOpen,
  );
  const request = useComposerStore((store) => store.draft);
  const setRequest = useComposerStore((store) => store.setDraft);

  // Read before anything below writes to the drafts.
  useEffect(() => syncDrafts(), []);

  useEffect(() => {
    const previous = keyRef.current;
    keyRef.current = key;
    if (previous === key) return;
    flushDrafts();
    recalled.current = null;
    cancelVoice();
    if (previous.startsWith("pending:")) {
      moveDraft(previous, key);
      moveUploads(previous, key);
    }
    const carry = takeCarried();
    if (!carry || carry.from === key) return;
    updateDraft(carry.from, (current) =>
      current.text === carry.text ? { ...current, text: "" } : current,
    );
    updateDraft(key, (current) => ({
      ...current,
      text: [current.text, carry.text].filter(Boolean).join("\n\n"),
    }));
  }, [key, cancelVoice, moveDraft, updateDraft]);

  // "Go back to here" puts a message back to be changed and resent, in the
  // thread it names; one asked for before this composer mounted waits for it.
  const takeRequest = useCallback(
    (pending: ComposerDraft) => {
      let length = 0;
      updateDraft(key, (current) => {
        const typed = pending.add ? current.text.trimEnd() : "";
        const next =
          typed && typed !== pending.text
            ? `${typed}\n\n${pending.text}`
            : pending.text;
        length = next.length;
        return { ...current, text: next };
      });
      setMode(pending.mode);
      setRequest(null);
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
        textareaRef.current?.setSelectionRange(length, length);
      });
    },
    [key, setMode, setRequest, updateDraft],
  );
  useEffect(() => {
    const pending = useComposerStore.getState().draft;
    if (!pending || (pending.threadId && pending.threadId !== threadId)) return;
    takeRequest(pending);
  }, [request, threadId, takeRequest]);

  const {
    queue,
    enqueue,
    edit: editQueued,
    hold: holdQueued,
    remove: removeQueued,
    retry: retryQueued,
  } = useMessageQueue(threadId);
  /** A reply runs, or messages still wait their turn. */
  const queues = running || queue.some((item) => !item.failed);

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
          addSnippet(current, toSnippet(snippet)).slice(-MAX_CONTEXT_SNIPPETS),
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
  }, [setSnippets, setValue]);

  useShortcuts([{ id: "agent.stopRun", run: onStop, enabled: running }]);
  // The same, picked in the command palette.
  useEffect(
    () =>
      onStopRun(() => {
        if (running) onStop();
      }),
    [running, onStop],
  );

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
  const hasKind = (kind: AttachmentKind) =>
    attachments.files.some((file) => file.kind === kind);
  const visionBlocked = hasKind("image") && !supportsVision(modelRef);
  const pdfBlocked = hasKind("pdf") && !supportsPdf(modelRef);
  // Agent and Plan mode work through tools; some local models have none.
  const toolsBlocked =
    mode !== "ask" &&
    availableModels?.models.find((model) => model.ref === modelRef)?.tools ===
      false;
  const fileCount = attachments.files.length + attachments.frames.length;
  const hasContent = text.length > 0 || fileCount > 0;
  const ready =
    !sending &&
    !resolving &&
    !attachments.uploading &&
    !addingExtras &&
    !visionBlocked &&
    !pdfBlocked &&
    !toolsBlocked;
  const canSend = hasContent && ready;

  const updateMention = (next: string, caret: number) => {
    // A recalled "/command" is only shown: the arrows stay with the history.
    if (isRecalled(prompts, recalled.current, next)) {
      setMention(null);
      setSlash(null);
      return;
    }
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
      if (command.name === "new" && onNewThread) {
        if (rest.trim()) {
          carryText(key, rest);
        }
        onNewThread();
      }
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

  /** Sends once the frames are read; a second press sends without them. */
  const sendWhenRead = () => {
    const id = ++waitId.current;
    setWaiting(true);
    const awaited = readsOf(key)
      .filter(isReading)
      .map((read) => read.key);
    void whenRead(key).then(() => {
      requestAnimationFrame(() => {
        // Another thread is open, or it was sent meanwhile.
        if (waitId.current !== id || keyRef.current !== key) return;
        setWaiting(false);
        const failed = readsOf(key).find((read) => awaited.includes(read.key));
        if (failed) {
          toast("Sending without a Figma frame", {
            description: failed.message,
          });
        }
        formRef.current?.requestSubmit();
      });
    });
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
    const sendable = (outgoing.length > 0 || fileCount > 0) && ready;
    if (!sendable || inFlight.current) return;
    if (figma.loading && !override) {
      if (!waiting) {
        sendWhenRead();
        return;
      }
      figma.skipLoading();
    }
    waitId.current += 1;
    setWaiting(false);
    inFlight.current = true;
    voice.cancel();
    recalled.current = null;
    const contextPaths = activeFile ? [activeFile, ...paths] : paths;
    const context =
      contextPaths.length || snippets.length
        ? {
            paths: contextPaths.slice(0, MAX_CONTEXT_PATHS),
            snippets,
          }
        : undefined;

    const sentFrom = key;
    const sent = { value, paths, snippets, files: attachments.attachments };
    const submission: ComposerSubmission = {
      text: outgoing,
      mode,
      context,
      attachments:
        sent.files.length > 0
          ? sent.files.map(({ storageId, mimeType, name, size }) => ({
              storageId,
              mimeType,
              name,
              size,
            }))
          : undefined,
    };
    // Off the Send button before Stop takes its place.
    if (formRef.current?.contains(document.activeElement)) {
      textareaRef.current?.focus();
    }
    setSending(true);
    try {
      let accepted: boolean;
      if (queues) {
        accepted = await enqueue(submission, () => ensureModel(modelRef));
        if (accepted && queue.some((item) => item.failed)) {
          toast("Queued behind a message that couldn't send", {
            description: "Retry or remove it to send this one.",
          });
        }
      } else {
        accepted = await onSubmit(submission);
      }
      if (accepted) {
        // Keep anything added while the message was sending.
        updateDraft(sentFrom, (current) => ({
          ...current,
          text: current.text === sent.value ? "" : current.text,
          paths: current.paths.filter((path) => !sent.paths.includes(path)),
          snippets: current.snippets.filter(
            (snippet) => !sent.snippets.includes(snippet),
          ),
        }));
        attachments.release(
          sent.files.map((file) => file.storageId),
          sentFrom,
        );
        figma.clearFailed();
        setMention(null);
        setSlash(null);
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

    if (
      (event.key === "ArrowUp" || event.key === "ArrowDown") &&
      !mod &&
      !event.shiftKey &&
      !event.altKey
    ) {
      const { selectionStart, selectionEnd } = event.currentTarget;
      const found = recallPrompt({
        prompts,
        index: recalled.current,
        value,
        selectionStart,
        selectionEnd,
        key: event.key,
      });
      if (found) {
        event.preventDefault();
        recalled.current = found.index;
        setValue(found.value);
        focusAt(found.value.length);
        return;
      }
    }

    // Pressing Shift itself is not a key in between.
    if (event.key !== "Shift") {
      const wasEscaped = escaped.current;
      escaped.current = event.key === "Escape";
      if (wasEscaped && event.key === "Tab") return;
    }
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
    void attachments.addDropped(event.dataTransfer);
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
        key={key}
        queue={queue}
        running={running}
        onEdit={editQueued}
        onHold={holdQueued}
        onRemove={removeQueued}
        onRetry={retryQueued}
        onRescue={(text) =>
          setValue((current) => [current, text].filter(Boolean).join("\n\n"))
        }
      />
      <form
        ref={formRef}
        data-toasts-above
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
            <PaperclipIcon className="size-4 stroke-[1.5]" />
            Drop files to attach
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

        {attachments.files.length > 0 && (
          <ComposerFiles
            files={attachments.files}
            onRemove={attachments.remove}
          />
        )}
        <FigmaFrames
          frames={attachments.frames}
          reads={figma.reads}
          waiting={waiting && figma.loading}
          onRemoveFrame={(frame) => {
            attachments.release(frame.files);
            focusAfterRemoval();
          }}
          onRemoveRead={(read) => {
            figma.remove(read);
            focusAfterRemoval();
          }}
          onRetry={figma.retry}
        />
        <ExtraFiles
          projectId={projectId}
          draft={key}
          threadId={threadId}
          reserved={activeFile ? 1 : 0}
          onBranch={threadId ? thread?.onBranch === true : startsOnBranch}
          onDone={focusAfterRemoval}
        />
        {visionBlocked && (
          <VisionWarning
            fallbackRef={pickVisionModel(availableModels)}
            onSwitch={onModelChange}
          />
        )}
        {pdfBlocked && (
          <VisionWarning
            message="This model can't read PDFs."
            fallbackRef={pickPdfModel(availableModels)}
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
        <span id={`${inputId}-keys`} hidden>
          Shift+Tab changes the mode. To move back with it, press Escape first.
        </span>
        <Textarea
          id={inputId}
          data-composer-input
          ref={textareaRef}
          value={value}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={mention !== null || slash !== null}
          aria-controls={mention || slash ? listId : undefined}
          aria-activedescendant={activeDescendant}
          aria-describedby={`${inputId}-keys`}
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
            escaped.current = false;
            flushDrafts();
            setMention(null);
            setSlash(null);
          }}
          onKeyDown={handleKeyDown}
          onPaste={(event) => {
            const pasted = [...event.clipboardData.files];
            if (pasted.length === 0) {
              figma.addFrom(event.clipboardData.getData("text/plain"));
              return;
            }
            // Copied files often carry their names as text too.
            const typed = event.clipboardData.getData("text/plain");
            if (!typed || pasted.every((file) => typed.includes(file.name))) {
              event.preventDefault();
            }
            attachments.add(pasted);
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
          fileCount={attachments.attachments.length}
          onAddFiles={attachments.add}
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
          hasContent={hasContent}
          canSend={canSend}
          onStop={(byKeyboard) => {
            // Stop goes away with the run.
            if (byKeyboard) textareaRef.current?.focus();
            onStop();
          }}
        />
      </form>
    </div>
  );
};
