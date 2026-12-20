"use client";

import { useQuery } from "convex/react";
import {
  ArrowUpIcon,
  AtSignIcon,
  BookTextIcon,
  BotIcon,
  GitBranchIcon,
  ImageIcon,
  MessageCircleQuestionIcon,
  SquareIcon,
} from "lucide-react";
import {
  useDeferredValue,
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Textarea } from "@/components/ui/textarea";
import {
  onAskAgent,
  takePendingAgentRequest,
  type AskAgentDetail,
} from "@/features/editor/lib/agent-bridge";
import { ModelPicker } from "@/features/settings/components/model-picker";
import { useAvailableModels } from "@/features/settings/hooks/use-available-models";
import {
  supportsVision,
  type AvailableModelsResponse,
} from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  MAX_CONTEXT_PATHS,
  MAX_CONTEXT_SNIPPETS,
  MAX_SNIPPET_CHARS,
} from "../constants";
import { useImageAttachments } from "../hooks/use-image-attachments";
import {
  useOpenProjectFile,
  useProjectRules,
} from "../hooks/use-project-rules";
import { ACCEPT_IMAGES } from "../lib/attachments";
import { useComposerStore } from "../store/use-composer-store";
import {
  AGENT_MODES,
  type AgentMode,
  type ContextSnippet,
  type MessageAttachment,
  type MessageContext,
} from "../types";
import { ComposerImages, VisionWarning } from "./composer-attachments";
import { ContextChip, snippetLabel } from "./context-chip";
import { SegmentedControl } from "./segmented-control";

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
  /** A reply is running: show Stop. Sending still works and replaces it. */
  running: boolean;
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
};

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

const hasFiles = (event: DragEvent) =>
  event.dataTransfer.types.includes("Files");

const splitPath = (path: string) => {
  const index = path.lastIndexOf("/");
  return index === -1
    ? { dir: "", name: path }
    : { dir: path.slice(0, index + 1), name: path.slice(index + 1) };
};

/**
 * The prompt input shared by both layouts: Ask/Agent mode, model picker,
 * @-mentions of project files, context chips (current file, editor
 * selections), images (paste, drop or pick), the project-rules indicator,
 * Enter or ⌘Enter to send, Shift+Enter for a newline, ⌘L to focus from
 * anywhere and ⌘. to flip the mode.
 */
export const Composer = ({
  projectId,
  density,
  running,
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
  const [highlight, setHighlight] = useState(0);
  const [dragging, setDragging] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const images = useImageAttachments(projectId);
  const rules = useProjectRules(projectId);
  const openProjectFile = useOpenProjectFile(projectId);
  const { data: availableModels } = useAvailableModels();
  const listId = useId();
  const inputId = useId();

  const mode = useComposerStore((store) => store.mode);
  const setMode = useComposerStore((store) => store.setMode);

  const search = useDeferredValue(mention?.query ?? "");
  const matches = useQuery(
    api.conversations.mentionableFiles,
    mention && search ? { projectId, search } : "skip",
  );
  const options = (matches ?? []).filter((path) => !paths.includes(path));
  const menuOpen = mention !== null;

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

  const activeFile =
    activeFilePath &&
    activeFilePath !== dismissedActive &&
    !paths.includes(activeFilePath)
      ? activeFilePath
      : null;

  const text = value.trim();
  const visionBlocked = images.images.length > 0 && !supportsVision(modelRef);
  const canSend =
    (text.length > 0 || images.images.length > 0) &&
    !sending &&
    !images.uploading &&
    !visionBlocked;

  const updateMention = (next: string, caret: number) => {
    const found = findMention(next, caret);
    setMention(found);
    if (found?.query !== mention?.query) setHighlight(0);
  };

  const pickMention = (path: string) => {
    if (!mention) return;
    const caret = mention.start + 1 + mention.query.length;
    const next = value.slice(0, mention.start) + value.slice(caret);
    setValue(next);
    setPaths((current) =>
      current.includes(path)
        ? current
        : [...current, path].slice(-MAX_CONTEXT_PATHS),
    );
    setMention(null);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(mention.start, mention.start);
    });
  };

  const openMention = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const caret = textarea.selectionStart;
    const needsSpace = caret > 0 && !/\s/.test(value[caret - 1] ?? "");
    const insert = `${needsSpace ? " " : ""}@`;
    const next = value.slice(0, caret) + insert + value.slice(caret);
    setValue(next);
    setMention({ start: caret + insert.length - 1, query: "" });
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(caret + insert.length, caret + insert.length);
    });
  };

  const submit = async () => {
    if (!canSend) return;
    const contextPaths = activeFile ? [activeFile, ...paths] : paths;
    const context =
      contextPaths.length || snippets.length
        ? {
            paths: contextPaths.slice(0, MAX_CONTEXT_PATHS),
            snippets,
          }
        : undefined;

    const sent = { value, paths, snippets, images: images.images };
    setSending(true);
    try {
      const attachments = images.attachments;
      if (
        await onSubmit({
          text,
          mode,
          context,
          attachments: attachments.length > 0 ? attachments : undefined,
        })
      ) {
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
      setSending(false);
      textareaRef.current?.focus();
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    const mod = event.metaKey || event.ctrlKey;

    if (menuOpen) {
      if (event.key === "Escape") {
        event.preventDefault();
        setMention(null);
        return;
      }
      if (options.length > 0) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const step = event.key === "ArrowDown" ? 1 : -1;
          setHighlight((i) => (i + step + options.length) % options.length);
          return;
        }
        if ((event.key === "Enter" && !mod) || event.key === "Tab") {
          event.preventDefault();
          pickMention(options[Math.min(highlight, options.length - 1)]);
          return;
        }
      }
    }

    if (mod && event.key === ".") {
      event.preventDefault();
      setMode(mode === "agent" ? "ask" : "agent");
      return;
    }
    if (event.key === "Enter" && (mod || !event.shiftKey)) {
      event.preventDefault();
      void submit();
    }
  };

  const project = useQuery(
    api.projects.getById,
    density === "roomy" ? { id: projectId } : "skip",
  );

  const handleDrop = (event: DragEvent<HTMLFormElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    setDragging(false);
    images.add([...event.dataTransfer.files]);
  };

  const roomy = density === "roomy";
  const branch = project?.git?.branch;
  const activeRule = rules?.[0];
  const hasChips =
    activeFile !== null || paths.length > 0 || snippets.length > 0;

  return (
    <form
      className={cn(
        "border-input bg-muted/40 focus-within:border-ring focus-within:bg-background @container relative flex flex-col rounded-sm border transition-[border-color,background-color] duration-(--duration-fast)",
        roomy &&
          "bg-card focus-within:bg-card border-border/70 rounded-lg shadow-[0_8px_24px_-16px_oklch(0_0_0/0.5)]",
        dragging && "border-ring bg-background",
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
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDrop={handleDrop}
    >
      {dragging && (
        <div
          aria-hidden
          className="bg-background/85 text-muted-foreground pointer-events-none absolute inset-0 z-10 flex items-center justify-center gap-1.5 rounded-[inherit] text-[13px]"
        >
          <ImageIcon className="size-4 stroke-[1.5]" />
          Drop images to attach
        </div>
      )}
      {menuOpen && (
        <div
          id={listId}
          role="listbox"
          aria-label="Files to attach"
          className="bg-popover border-border shadow-overlay absolute right-0 bottom-full left-0 z-20 mb-1 max-h-64 overflow-y-auto rounded-lg border p-1"
        >
          {!search ? (
            <p className="text-muted-foreground px-2 py-1.5 text-xs">
              Type to search files in this project
            </p>
          ) : matches === undefined ? (
            <p className="text-muted-foreground px-2 py-1.5 text-xs">
              Searching…
            </p>
          ) : options.length === 0 ? (
            <p className="text-muted-foreground px-2 py-1.5 text-xs">
              No matching files
            </p>
          ) : (
            options.map((path, index) => {
              const { dir, name } = splitPath(path);
              return (
                <div
                  key={path}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={index === highlight}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    pickMention(path);
                  }}
                  onMouseEnter={() => setHighlight(index)}
                  className={cn(
                    "flex min-h-7 cursor-default items-center gap-1 truncate rounded-xs px-2 font-mono text-xs pointer-coarse:min-h-10",
                    index === highlight && "bg-muted",
                  )}
                >
                  <span className="text-foreground">{name}</span>
                  <span className="text-muted-foreground truncate">{dir}</span>
                </div>
              );
            })
          )}
        </div>
      )}

      {(hasChips || roomy) && (
        <ul
          aria-label="Attached context"
          className={cn(
            "flex flex-wrap items-center gap-1 px-2 pt-2",
            roomy && "px-2.5 pt-2.5",
          )}
        >
          {roomy && (
            <li>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={openMention}
                className="text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:outline-ring inline-flex h-6 items-center gap-1 rounded-sm border border-dashed px-1.5 text-[11px] transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:h-8"
              >
                <AtSignIcon aria-hidden className="size-3" />
                Add context
              </button>
            </li>
          )}
          {activeFile && (
            <li>
              <ContextChip
                kind="file"
                label={splitPath(activeFile).name}
                title={activeFile}
                note="current"
                onRemove={() => setDismissedActive(activeFile)}
              />
            </li>
          )}
          {paths.map((path) => (
            <li key={path}>
              <ContextChip
                kind="file"
                label={splitPath(path).name}
                title={path}
                onRemove={() =>
                  setPaths((current) => current.filter((p) => p !== path))
                }
              />
            </li>
          ))}
          {snippets.map((snippet, index) => (
            <li key={`${snippet.path}-${index}`}>
              <ContextChip
                kind="snippet"
                label={snippetLabel(snippet)}
                title={`Selection in ${snippet.path}`}
                onRemove={() =>
                  setSnippets((current) =>
                    current.filter((_, i) => i !== index),
                  )
                }
              />
            </li>
          ))}
          {roomy && branch && (
            <li className="ml-auto">
              <span
                title={`Branch ${branch}`}
                className="text-faint-foreground inline-flex h-6 items-center gap-1 font-mono text-[11px]"
              >
                <GitBranchIcon aria-hidden className="size-3" />
                {branch}
              </span>
            </li>
          )}
        </ul>
      )}

      {images.images.length > 0 && (
        <ComposerImages images={images.images} onRemove={images.remove} />
      )}
      {visionBlocked && (
        <VisionWarning
          fallbackRef={pickVisionModel(availableModels)}
          onSwitch={onModelChange}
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
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? listId : undefined}
        aria-activedescendant={
          menuOpen && options.length > 0
            ? `${listId}-${Math.min(highlight, options.length - 1)}`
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
        placeholder={
          running
            ? "Send to replace the current reply…"
            : mode === "ask"
              ? "Ask about this project… (@ to attach files)"
              : "Ask Flint to build, fix, or explain… (@ to attach files)"
        }
        rows={roomy ? 3 : 2}
        className={cn(
          "resize-none border-0 bg-transparent px-3 pt-2.5 shadow-none hover:border-0 focus-visible:bg-transparent focus-visible:outline-none",
          roomy
            ? "max-h-72 min-h-24 px-3.5 pt-2 text-[15px] leading-relaxed"
            : "max-h-52 min-h-14",
        )}
      />
      <div className="flex items-center gap-1 px-1.5 pb-1.5">
        <SegmentedControl
          label="Mode"
          className="@max-[26rem]:[&_[data-slot=segment-label]]:sr-only"
          value={mode}
          onChange={setMode}
          options={AGENT_MODES.map((option) => ({
            ...option,
            icon: MODE_ICONS[option.value],
            hint: `${option.hint} (⌘.)`,
          }))}
        />
        <div className="min-w-0 flex-1">
          <ModelPicker
            purpose="chat"
            value={modelRef}
            onChange={onModelChange}
            compact
          />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Attach a file"
          title="Attach a file (@)"
          className={cn("@max-[26rem]:hidden", roomy && "hidden")}
          onMouseDown={(event) => event.preventDefault()}
          onClick={openMention}
        >
          <AtSignIcon />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Attach images"
          title="Attach images (or paste / drop them)"
          onClick={() => fileInputRef.current?.click()}
        >
          <ImageIcon />
        </Button>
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
        {activeRule && (
          <Button
            type="button"
            variant="ghost"
            size={roomy ? "sm" : "icon-sm"}
            aria-label={`Project rules active: ${rules.map((rule) => rule.path).join(", ")}. Open ${activeRule.path}`}
            title={`Agent follows ${rules.map((rule) => rule.path).join(" and ")}`}
            onClick={() => void openProjectFile(activeRule.fileId)}
          >
            <BookTextIcon />
            {roomy && <span className="@max-[30rem]:sr-only">Rules</span>}
          </Button>
        )}
        {roomy && (
          <span className="text-faint-foreground hidden items-center gap-1 px-1 text-[11px] @min-[34rem]:pointer-fine:flex">
            <Kbd>↵</Kbd>
            send
            <KbdGroup className="ml-1.5">
              <Kbd>⇧</Kbd>
              <Kbd>↵</Kbd>
            </KbdGroup>
            new line
          </span>
        )}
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
