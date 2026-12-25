"use client";

import { useQuery } from "convex/react";
import { ArrowUpIcon, GitForkIcon, PaperclipIcon } from "lucide-react";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
} from "react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { FigmaFrames } from "@/features/figma/components/figma-frames";
import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { useAiSettings } from "@/features/settings/hooks/use-ai-settings";
import { useAvailableModels } from "@/features/settings/hooks/use-available-models";
import { supportsPdf, supportsVision } from "@/lib/ai/model-ref";
import { toastUndo } from "@/lib/undo-toast";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  attachmentKind,
  type AttachmentKind,
} from "../../../../convex/lib/attachments";
import {
  useAttachments,
  type ComposerFile,
  type ComposerFrame,
} from "../hooks/use-attachments";
import { useConversation } from "../hooks/use-conversations";
import { useMessageQueue } from "../hooks/use-message-queue";
import { useSendEdit } from "../hooks/use-send-edit";
import { ACCEPT_ATTACHMENTS } from "../lib/attachments";
import { baseName, clashDirs } from "../lib/context-files";
import { EMPTY_DRAFT, type ThreadDraft } from "../lib/drafts";
import {
  pickPdfModel,
  pickToolModel,
  pickVisionModel,
} from "../lib/model-fallback";
import {
  canSendEdit,
  describeEdit,
  editDraftKey,
  fileIds,
  isEdited,
  promptDraft,
  withItsFrame,
} from "../lib/prompt-edit";
import { flushDrafts, useDraftStore } from "../store/use-draft-store";
import { dropExtras, useExtraFiles } from "../store/use-extra-files";
import { usePromptEdit } from "../store/use-prompt-edit";
import type { AgentMode, Message } from "../types";
import {
  ComposerFiles,
  ToolsWarning,
  VisionWarning,
} from "./composer-attachments";
import { ContextChip, snippetLabel, useContextFileInfo } from "./context-chip";
import { ExtraFiles } from "./extra-files";
import { useTimeline } from "./timeline-context";

const NO_FILES: Id<"_storage">[] = [];

/** Opens a prompt in place, with an unfinished edit of it if there is one. */
export const startPromptEdit = (message: Message) => {
  const { edits, open } = usePromptEdit.getState();
  // One at a time, and never away from one that is being sent.
  if (edits[message.conversationId]?.sending) return;
  const key = editDraftKey(message._id);
  const drafts = useDraftStore.getState();
  if (!drafts.drafts[key]) drafts.update(key, () => promptDraft(message));
  open(message.conversationId, {
    messageId: message._id,
    kept: fileIds(message),
  });
};

/** Back to where editing started, once the button is there again. */
const focusEditButton = (messageId: Id<"messages">) =>
  requestAnimationFrame(() =>
    document
      .querySelector<HTMLElement>(`[data-edit-prompt="${messageId}"]`)
      ?.focus({ preventScroll: true }),
  );

/**
 * One of the reader's own prompts, opened where it stands. Sending it goes on
 * in a new thread, so nothing here is lost. Enter sends, Esc cancels.
 */
export const PromptEditor = ({ message }: { message: Message }) => {
  const { _id: messageId, conversationId, projectId } = message;
  const { running, onBranch } = useTimeline();
  const key = editDraftKey(messageId);
  const draft = useDraftStore((store) => store.drafts[key] ?? EMPTY_DRAFT);
  const updateDraft = useDraftStore((store) => store.update);
  const edit = usePromptEdit((store) => store.edits[conversationId]);
  const kept = edit?.kept ?? NO_FILES;
  const sending = edit?.sending ?? false;

  const added = useAttachments(projectId, key);
  const addingExtras = useExtraFiles((store) =>
    Boolean(store.offers[key]?.adding),
  );
  const urls = useQuery(api.conversations.attachmentUrls, { messageId });
  const { queue } = useMessageQueue(conversationId);
  const thread = useConversation(conversationId);
  const { chatModel } = useAiSettings();
  const { data: availableModels } = useAvailableModels();
  const [picked, setPicked] = useState<string | null>(null);
  const [mode, setMode] = useState<AgentMode>(message.mode ?? "agent");
  const send = useSendEdit(message);
  const modelRef = picked ?? thread?.modelRef ?? chatModel;

  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const noteId = useId();
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const field = textRef.current;
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(field.value.length, field.value.length);
    field?.closest("form")?.scrollIntoView({ block: "nearest" });
    return flushDrafts;
  }, []);

  const change = (next: Partial<ThreadDraft>) =>
    updateDraft(key, (current) => ({ ...current, ...next }));
  const focusText = () => requestAnimationFrame(() => textRef.current?.focus());

  // The prompt's own files and the ones just added, as one list.
  const urlOf = (id: Id<"_storage">) => urls?.[id];
  // One that is no longer stored can't be sent again.
  const own = (message.attachments ?? []).filter(
    ({ storageId }) => kept.includes(storageId) && urlOf(storageId) !== null,
  );
  const files: ComposerFile[] = [
    ...own
      .filter((file) => !file.figma)
      .map((file) => ({
        key: file.storageId,
        name: file.name,
        kind: attachmentKind(file.mimeType),
        size: file.size,
        url: urlOf(file.storageId) ?? undefined,
        progress: 1,
        ready: true,
      })),
    ...added.files,
  ];
  const frames: ComposerFrame[] = [];
  for (const { figma, storageId } of own) {
    if (!figma || frames.some((frame) => frame.files.includes(storageId))) {
      continue;
    }
    const ids = withItsFrame(own, storageId);
    const picture = own.find(
      (file) =>
        ids.includes(file.storageId) &&
        attachmentKind(file.mimeType) === "image",
    );
    frames.push({
      key: storageId,
      name: figma.name,
      url: picture ? urlOf(picture.storageId) : null,
      files: ids,
    });
  }
  const removeOwn = (ids: string[]) =>
    usePromptEdit.getState().patch(conversationId, messageId, {
      kept: kept.filter((id) => !ids.includes(id)),
    });
  const removeFile = (id: string) => {
    if (own.some((file) => file.storageId === id)) removeOwn([id]);
    else added.remove(id);
    focusText();
  };
  const addFiles = (picks: File[]) => {
    if (sending || picks.length === 0) return;
    added.add(picks, own.length);
  };

  const info = useContextFileInfo(projectId, draft.paths);
  const dirs = useMemo(
    () =>
      clashDirs([...draft.paths, ...draft.snippets.map(({ path }) => path)]),
    [draft.paths, draft.snippets],
  );

  const hasKind = (kind: AttachmentKind) =>
    files.some((file) => file.kind === kind) ||
    (kind === "image" && frames.some((frame) => frame.url !== null));
  const visionBlocked = hasKind("image") && !supportsVision(modelRef);
  const pdfBlocked = hasKind("pdf") && !supportsPdf(modelRef);
  const toolsBlocked =
    mode !== "ask" &&
    availableModels?.models.find((model) => model.ref === modelRef)?.tools ===
      false;
  const canSend =
    !sending &&
    // Its own model, if it has one, is known.
    thread !== undefined &&
    !added.uploading &&
    !addingExtras &&
    !visionBlocked &&
    !pdfBlocked &&
    !toolsBlocked &&
    canSendEdit(draft, own.length + added.files.length);

  const submit = () => {
    if (canSend) {
      void send({ mode, modelRef, kept: own.map((file) => file.storageId) });
    }
  };

  const cancel = () => {
    if (sending) return;
    const { close, open } = usePromptEdit.getState();
    const saved = useDraftStore.getState().drafts[key] ?? EMPTY_DRAFT;
    for (const file of added.files) if (!file.ready) added.remove(file.key);
    dropExtras(key);
    close(conversationId, messageId);
    updateDraft(key, () => EMPTY_DRAFT);
    focusEditButton(messageId);
    if (!isEdited(message, saved, kept)) return;
    toastUndo("Edit discarded", () => {
      updateDraft(key, () => saved);
      open(conversationId, { messageId, kept });
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (isComposingKey(event.nativeEvent)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    } else if (
      event.key === "Enter" &&
      event.target === textRef.current &&
      (event.metaKey || event.ctrlKey || !event.shiftKey)
    ) {
      event.preventDefault();
      if (!event.repeat) submit();
    }
  };

  const hasFiles = (event: DragEvent) =>
    event.dataTransfer.types.includes("Files");
  const hasContext = draft.paths.length > 0 || draft.snippets.length > 0;

  return (
    <form
      aria-label="Edit your message"
      aria-busy={sending}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      onKeyDown={handleKeyDown}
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
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setDragging(false);
        if (!sending) void added.addDropped(event.dataTransfer, own.length);
      }}
      className={cn(
        "bg-message has-[textarea:focus-visible]:outline-ring flex min-w-0 flex-col rounded-2xl outline-1 outline-transparent transition-[outline-color] duration-(--duration-fast)",
        dragging && "outline-ring",
      )}
    >
      {hasContext && (
        <ul
          aria-label="Attached context"
          className="flex flex-wrap gap-1 px-2.5 pt-2.5"
        >
          {draft.paths.map((path) => (
            <li key={path} className="min-w-0">
              <ContextChip
                kind="file"
                path={path}
                label={baseName(path)}
                dir={dirs.get(path)}
                info={info.get(path)}
                onRemove={
                  sending
                    ? undefined
                    : () => {
                        change({
                          paths: draft.paths.filter((other) => other !== path),
                        });
                        focusText();
                      }
                }
              />
            </li>
          ))}
          {draft.snippets.map((snippet, index) => (
            <li key={`${index}:${snippet.path}`} className="min-w-0">
              <ContextChip
                kind="snippet"
                path={snippet.path}
                label={snippetLabel(snippet)}
                onRemove={
                  sending
                    ? undefined
                    : () => {
                        change({
                          snippets: draft.snippets.filter(
                            (_, other) => other !== index,
                          ),
                        });
                        focusText();
                      }
                }
              />
            </li>
          ))}
        </ul>
      )}
      <fieldset disabled={sending} className="contents">
        {files.length > 0 && (
          <ComposerFiles files={files} onRemove={removeFile} />
        )}
        <FigmaFrames
          frames={frames}
          reads={[]}
          waiting={false}
          onRemoveFrame={(frame) => {
            removeOwn(frame.files);
            focusText();
          }}
          onRemoveRead={() => {}}
          onRetry={() => {}}
        />
        <ExtraFiles
          projectId={projectId}
          draft={key}
          threadId={conversationId}
          onBranch={onBranch}
          onDone={focusText}
        />
      </fieldset>
      {visionBlocked && (
        <VisionWarning
          fallbackRef={pickVisionModel(availableModels)}
          onSwitch={setPicked}
        />
      )}
      {pdfBlocked && (
        <VisionWarning
          message="This model can't read PDFs."
          fallbackRef={pickPdfModel(availableModels)}
          onSwitch={setPicked}
        />
      )}
      {toolsBlocked && (
        <ToolsWarning
          fallbackRef={pickToolModel(availableModels)}
          onSwitch={setPicked}
          onAskMode={() => setMode("ask")}
        />
      )}
      <Textarea
        ref={textRef}
        value={draft.text}
        rows={1}
        maxLength={20_000}
        readOnly={sending}
        aria-label="Edit your message"
        aria-describedby={noteId}
        onChange={(event) => change({ text: event.target.value })}
        onPaste={(event) => {
          const pasted = [...event.clipboardData.files];
          if (pasted.length === 0) return;
          // Copied files often carry their names as text too.
          const typed = event.clipboardData.getData("text/plain");
          if (!typed || pasted.every((file) => typed.includes(file.name))) {
            event.preventDefault();
          }
          addFiles(pasted);
        }}
        className="max-h-72 min-h-11 resize-none border-0 bg-transparent px-3.5 pt-2.5 pb-1 leading-relaxed shadow-none hover:border-0 focus-visible:bg-transparent focus-visible:outline-none md:text-[13.5px] dark:bg-transparent"
      />
      <p
        id={noteId}
        className="text-muted-foreground flex gap-1.5 px-3.5 py-1 text-xs leading-relaxed"
      >
        <GitForkIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        <span>{describeEdit({ onBranch, running, queued: queue.length })}</span>
      </p>
      <div className="flex items-center gap-1.5 p-2 pt-1">
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          accept={ACCEPT_ATTACHMENTS}
          onChange={(event) => {
            addFiles([...(event.target.files ?? [])]);
            event.target.value = "";
            focusText();
          }}
        />
        <IconButton
          type="button"
          size="icon-xs"
          label="Attach files"
          disabled={sending}
          onClick={() => fileRef.current?.click()}
          className="pointer-coarse:size-10"
        >
          <PaperclipIcon />
        </IconButton>
        {mode !== "agent" && (
          <span className="text-muted-foreground text-xs">
            {mode === "ask" ? "Ask mode" : "Plan mode"}
          </span>
        )}
        <span className="flex-1" />
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={sending}
          onClick={cancel}
          className="pointer-coarse:h-10"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          size="xs"
          disabled={!canSend}
          className="pointer-coarse:h-10"
        >
          {sending ? <Spinner /> : <ArrowUpIcon aria-hidden />}
          {sending ? "Sending…" : "Send in new thread"}
        </Button>
      </div>
    </form>
  );
};
