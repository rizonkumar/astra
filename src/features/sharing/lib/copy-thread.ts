import type { ConvexReactClient } from "convex/react";
import ky from "ky";
import { toast } from "sonner";

import { getApiErrorMessage } from "@/features/projects/utils/api-error";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  markdownFileName,
  threadToMarkdown,
  type CopiedThread,
} from "./thread-markdown";

/** The route's own limit (`maxDuration`), and a little for the way back. */
const TIMEOUT_MS = 130_000;
/** Gives the browser time to start the download before the blob URL is freed. */
const REVOKE_DELAY_MS = 10_000;

const readThread = async (
  convex: ConvexReactClient,
  conversationId: Id<"conversations">,
) => {
  const [thread, reader] = await Promise.all([
    ky
      .post("/api/threads/markdown", {
        json: { conversationId },
        timeout: TIMEOUT_MS,
        retry: 0,
      })
      .json<CopiedThread>(),
    convex.query(api.members.myName, {}).catch(() => "You"),
  ]);
  return { title: thread.title, text: threadToMarkdown(thread, reader) };
};

/**
 * Puts a text on the clipboard that isn't there yet. Safari only allows it
 * when it is asked for in the click itself, so the promise is handed over.
 */
const copyWhenReady = async (text: Promise<string>) => {
  if (typeof ClipboardItem === "undefined") {
    return navigator.clipboard.writeText(await text);
  }
  const blob = text.then((ready) => new Blob([ready], { type: "text/plain" }));
  // Reported below, also when the clipboard never gets to read it.
  blob.catch(() => undefined);
  try {
    await navigator.clipboard.write([
      new ClipboardItem({ "text/plain": blob }),
    ]);
  } catch {
    // The thread couldn't be read, or this browser wants the text itself.
    await navigator.clipboard.writeText(await text);
  }
};

const save = (text: string, name: string) => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([text], { type: "text/markdown;charset=utf-8" }),
  );
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), REVOKE_DELAY_MS);
};

const busy = new Set<string>();

/**
 * "Copy as Markdown" and "Download as Markdown", with a toast, so it can be
 * started from a menu that closes. A second ask while one runs does nothing.
 */
export const copyThreadAsMarkdown = async (
  convex: ConvexReactClient,
  conversationId: Id<"conversations">,
  to: "clipboard" | "file",
) => {
  if (busy.has(conversationId)) return;
  busy.add(conversationId);
  const id = `markdown-${conversationId}`;
  toast.loading("Reading the thread…", { id });
  try {
    const thread = readThread(convex, conversationId);
    if (to === "clipboard") {
      await copyWhenReady(thread.then(({ text }) => text));
      toast.success("Thread copied as Markdown", { id });
    } else {
      const { title, text } = await thread;
      const name = markdownFileName(title);
      save(text, name);
      toast.success(`Downloaded ${name}`, { id });
    }
  } catch (error) {
    toast.error(
      getApiErrorMessage(
        error,
        to === "clipboard"
          ? "Couldn't copy the thread. Try again."
          : "Couldn't download the thread. Try again.",
      ),
      { id },
    );
  } finally {
    busy.delete(conversationId);
  }
};
