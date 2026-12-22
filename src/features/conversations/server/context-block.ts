import "server-only";

import { convex } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import {
  describeBinaryFile,
  imageTypeOf,
  type BinaryInfo,
} from "../lib/binary-files";
import { isPickedElement } from "../lib/context-files";
import { escapeXmlAttribute, escapeXmlText } from "../lib/xml";
import type { ContextSnippet, MessageContext } from "../types";
import type { MessageImage } from "./message-images";

/** Attached files are capped per file and in total to protect the context window. */
const MAX_CONTEXT_FILE_CHARS = 30_000;
const MAX_CONTEXT_TOTAL_CHARS = 100_000;

const fence = (path: string, code: string, range?: string) =>
  `<file path="${escapeXmlAttribute(path)}"${range ? ` lines="${range}"` : ""}>\n${escapeXmlText(code, "file")}\n</file>`;

const snippetLines = ({ path, fromLine, toLine }: ContextSnippet) => {
  if (isPickedElement(path)) return undefined;
  return fromLine === toLine ? `${fromLine}` : `${fromLine}-${toLine}`;
};

/**
 * Reads the files and snippets attached to the user's message into a block
 * that is prepended to it, so the model starts with what the user pointed at.
 * Binary files are never sent as text: an image goes to a vision model as an
 * image (`images`), and anything else becomes a one-line note.
 */
export const buildContextBlock = async (
  internalKey: string,
  projectId: Id<"projects">,
  context: MessageContext | undefined,
  { branchId, vision }: { branchId?: Id<"branches">; vision: boolean },
): Promise<{ text: string; images: MessageImage[] }> => {
  if (!context || (!context.paths.length && !context.snippets.length)) {
    return { text: "", images: [] };
  }

  const files = context.paths.length
    ? await convex.query(api.system.readFiles, {
        internalKey,
        projectId,
        branchId,
        paths: context.paths,
      })
    : [];

  let budget = MAX_CONTEXT_TOTAL_CHARS;
  const take = (text: string) => {
    const limit = Math.min(MAX_CONTEXT_FILE_CHARS, Math.max(budget, 0));
    const clipped =
      text.length > limit
        ? `${text.slice(0, limit)}\n… [truncated ${text.length - limit} characters]`
        : text;
    budget -= clipped.length;
    return clipped;
  };

  const images: MessageImage[] = [];
  const describeBinary = (
    path: string,
    binary: BinaryInfo & { url?: string },
  ) => {
    const mimeType = imageTypeOf(path, binary);
    if (vision && mimeType && binary.url) {
      images.push({ url: binary.url, mimeType, name: path });
      return `<file path="${escapeXmlAttribute(path)}">The user attached this image; it is included below as an image.</file>`;
    }
    return `<file path="${escapeXmlAttribute(path)}">${escapeXmlText(describeBinaryFile(path, binary), "file")} If the request is about code, read the project's source files instead.</file>`;
  };

  const blocks = [
    ...files.map((file) => {
      if (file.content !== undefined)
        return fence(file.path, take(file.content));
      if (file.binary !== undefined) {
        return describeBinary(file.path, file.binary);
      }
      return `<file path="${escapeXmlAttribute(file.path)}">This file couldn't be read: ${escapeXmlText(file.error ?? "", "file")}</file>`;
    }),
    ...context.snippets.map((snippet) =>
      fence(snippet.path, take(snippet.code), snippetLines(snippet)),
    ),
  ];

  return {
    text: `<attached_context>\nThe user attached these files and selections to their message.\n${blocks.join("\n")}\n</attached_context>\n\n`,
    images,
  };
};
