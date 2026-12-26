import "server-only";

import type { FilePart, ModelMessage, UserModelMessage } from "ai";

import { redactEnv, type EnvVars } from "@/features/env/lib/env-vars";

import { convex } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Doc } from "../../../../convex/_generated/dataModel";
import {
  attachmentKind,
  MAX_ATTACHMENT_BYTES,
} from "../../../../convex/lib/attachments";
import { cutText } from "../../../../convex/lib/text";
import { DEFAULT_CONTEXT_LIMIT } from "../lib/thread-memory";
import { escapeXmlAttribute, escapeXmlText } from "../lib/xml";

/** Attached text sent to the model: per file, and per run at most. */
const MAX_TEXT_FILE_CHARS = 30_000;
const MAX_RUN_TEXT_CHARS = 100_000;
/** Roughly, to keep the files within a share of a small model's context. */
const CHARS_PER_TOKEN = 4;
const TEXT_CONTEXT_SHARE = 0.4;

/** Images and PDFs sent to the model per run: the latest message's first, then earlier ones. */
const MAX_RUN_IMAGES = 8;

/** Downloading an image for inline use must finish in this long... */
const IMAGE_FETCH_TIMEOUT_MS = 15_000;
/** ...and stay under this size (project images can exceed upload attachments). */
const MAX_INLINE_IMAGE_BYTES = 2 * MAX_ATTACHMENT_BYTES;

export interface MessageImage {
  url: string;
  mimeType: string;
  name: string;
}

/** Images to show the model, keyed by message id. Serializable, so it can be a step result. */
export type MessageImages = Record<string, MessageImage[]>;

/** The attachments of the user's messages, newest message first. */
const attachmentsOf = (history: Doc<"messages">[]) =>
  history
    .filter((m) => m.role === "user")
    .reverse()
    .flatMap((m) =>
      (m.attachments ?? []).map((attachment) => ({
        messageId: m._id,
        attachment,
      })),
    );

/**
 * Signed URLs for the images and PDFs in `history` that the model can read,
 * newest messages first, capped at `MAX_RUN_IMAGES`. Those left out are named
 * in text instead.
 */
export const loadMessageImages = async (
  internalKey: string,
  history: Doc<"messages">[],
  { vision = true, pdf = false }: { vision?: boolean; pdf?: boolean } = {},
): Promise<MessageImages> => {
  const reads = { image: vision, pdf, text: false };
  const picked = attachmentsOf(history)
    .filter(({ attachment }) => reads[attachmentKind(attachment.mimeType)])
    .slice(0, MAX_RUN_IMAGES);
  if (picked.length === 0) return {};

  const urls = await convex.query(api.system.getAttachmentUrls, {
    internalKey,
    storageIds: picked.map(({ attachment }) => attachment.storageId),
  });

  const images: MessageImages = {};
  picked.forEach(({ messageId, attachment }, index) => {
    const url = urls[index];
    if (!url) return;
    (images[messageId] ??= []).push({
      url,
      mimeType: attachment.mimeType,
      name: attachment.name,
    });
  });
  return images;
};

/** Attached text files' contents, keyed by message id. A step result. */
export type MessageTexts = Record<
  string,
  {
    name: string;
    text: string;
    /** The Figma frame it outlines, by name. */
    figma?: string;
  }[]
>;

/**
 * The text of the files attached in `history`, newest messages first, with the
 * project's secret values redacted. Capped per file and in total; a file there
 * is no room for is only named to the model.
 */
export const loadMessageTexts = async (
  internalKey: string,
  history: Doc<"messages">[],
  {
    contextLimit = DEFAULT_CONTEXT_LIMIT,
    env,
  }: { contextLimit?: number; env: () => Promise<EnvVars> },
): Promise<MessageTexts> => {
  const picked = attachmentsOf(history).filter(
    ({ attachment }) => attachmentKind(attachment.mimeType) === "text",
  );
  if (picked.length === 0) return {};

  const [urls, secrets] = await Promise.all([
    convex.query(api.system.getAttachmentUrls, {
      internalKey,
      storageIds: picked.map(({ attachment }) => attachment.storageId),
    }),
    env(),
  ]);
  let budget = Math.min(
    MAX_RUN_TEXT_CHARS,
    contextLimit * CHARS_PER_TOKEN * TEXT_CONTEXT_SHARE,
  );
  const texts: MessageTexts = {};
  for (const [index, { messageId, attachment }] of picked.entries()) {
    const url = urls[index];
    if (!url || budget <= 0) continue;
    const response = await fetch(url, {
      signal: AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`Couldn't load the attached file "${attachment.name}".`);
    }
    const bytes = await readCapped(
      response,
      MAX_INLINE_IMAGE_BYTES,
      attachment.name,
    );
    // Redacted before clipping, so no secret is left half cut.
    const text = redactEnv(new TextDecoder().decode(bytes), secrets);
    const room = Math.floor(Math.min(MAX_TEXT_FILE_CHARS, budget));
    const clipped =
      text.length > room
        ? `${cutText(text, 0, room)}\n… [truncated ${text.length - room} characters]`
        : text;
    budget -= Math.min(text.length, room);
    (texts[messageId] ??= []).push({
      name: attachment.name,
      text: clipped,
      ...(attachment.figma && { figma: attachment.figma.name }),
    });
  }
  return texts;
};

/**
 * The response body, refusing one over `maxBytes` (by its Content-Length, or
 * while streaming when that is missing or wrong).
 */
export const readCapped = async (
  response: Response,
  maxBytes: number,
  name: string,
): Promise<Uint8Array> => {
  const tooLarge = () =>
    new Error(`The attached file "${name}" is too large to send.`);
  const declared = Number(response.headers.get("content-length"));
  if (declared > maxBytes) throw tooLarge();
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw tooLarge();
    return bytes;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
};

/**
 * Providers fetch https URLs themselves; anything else (a local Convex
 * deployment), and every image for a model that can't fetch URLs (Ollama),
 * is downloaded here and sent inline. Inline images are base64 strings, not
 * bytes: ollama-ai-provider-v2 fails on `Uint8Array` file data.
 */
const toFilePart = async (
  image: MessageImage,
  inline: boolean,
): Promise<FilePart> => {
  const url = new URL(image.url);
  if (url.protocol === "https:" && !inline) {
    return {
      type: "file",
      mediaType: image.mimeType,
      filename: image.name,
      data: url,
    };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`Couldn't load the attached image "${image.name}".`);
  }
  const response = await fetch(url, {
    signal: AbortSignal.timeout(IMAGE_FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Couldn't load the attached image "${image.name}".`);
  }
  return {
    type: "file",
    mediaType: image.mimeType,
    filename: image.name,
    data: Buffer.from(
      await readCapped(response, MAX_INLINE_IMAGE_BYTES, image.name),
    ).toString("base64"),
  };
};

/** File parts for each message's images. `inline` sends them as base64, never as URLs. */
export const toImageParts = async (
  images: MessageImages,
  { inline = false }: { inline?: boolean } = {},
): Promise<Record<string, FilePart[]>> =>
  Object.fromEntries(
    await Promise.all(
      Object.entries(images).map(
        async ([messageId, list]) =>
          [
            messageId,
            await Promise.all(list.map((image) => toFilePart(image, inline))),
          ] as const,
      ),
    ),
  );

/** The screenshots as a user turn: a tool result can only carry text everywhere. */
export const toScreenshotMessage = async (
  taken: MessageImage[],
  inline: boolean,
): Promise<UserModelMessage> => {
  const names = taken.map(({ name }) => name).join(", ");
  try {
    const { taken: parts = [] } = await toImageParts({ taken }, { inline });
    return {
      role: "user",
      content: [{ type: "text", text: `[${names}]` }, ...parts],
    };
  } catch (error) {
    console.warn("[process-message] couldn't load a screenshot", error);
    return {
      role: "user",
      content: `[${names}: the image couldn't be loaded.]`,
    };
  }
};

/** Downloads the files `messages` link to, for a model that can't fetch URLs. */
export const inlineFiles = (messages: ModelMessage[]) =>
  Promise.all(
    messages.map(async (message): Promise<ModelMessage> => {
      if (message.role !== "user" || typeof message.content === "string") {
        return message;
      }
      const content = await Promise.all(
        message.content.map((part) =>
          part.type === "file" && part.data instanceof URL
            ? toFilePart(
                {
                  url: part.data.href,
                  mimeType: part.mediaType,
                  name: part.filename ?? "file",
                },
                true,
              )
            : part,
        ),
      );
      return { role: "user", content };
    }),
  );

/** A text file as the model reads it; a Figma frame says whose words it holds. */
const quoteText = ({ name, text, figma }: MessageTexts[string][number]) =>
  figma === undefined
    ? `<attached_file name="${escapeXmlAttribute(name)}">\n${escapeXmlText(text, "attached_file")}\n</attached_file>`
    : `<figma_frame name="${escapeXmlAttribute(figma)}">\n${escapeXmlText(text, "figma_frame")}\n</figma_frame>`;

/**
 * A user turn with its files: text files quoted before the message, images and
 * PDFs as parts. Attachments the model doesn't get (it can't read them, or
 * they are over a cap) are named in text so it knows they exist.
 */
export const toUserModelMessage = (
  message: Doc<"messages">,
  imageParts: FilePart[] | undefined,
  texts: MessageTexts[string] = [],
): UserModelMessage => {
  const parts = imageParts ?? [];
  const delivered = [
    ...parts.map((part) => part.filename),
    ...texts.map((file) => file.name),
  ];
  const unseen = (message.attachments ?? []).flatMap((attachment) => {
    const index = delivered.indexOf(attachment.name);
    if (index === -1) return [`"${attachment.name}"`];
    delivered.splice(index, 1);
    return [];
  });
  const files = texts.map(quoteText);
  const text = [
    ...files,
    message.content,
    unseen.length > 0 &&
      `[The user attached ${unseen.join(", ")}, which you can't see.]`,
  ]
    .filter(Boolean)
    .join("\n\n");

  return parts.length === 0
    ? { role: "user", content: text }
    : {
        role: "user",
        content: [...(text ? [{ type: "text" as const, text }] : []), ...parts],
      };
};

/** Puts `prefix` before a user turn's text, keeping any images after it. */
export const prependUserText = (message: UserModelMessage, prefix: string) => {
  if (typeof message.content === "string") {
    message.content = prefix + message.content;
    return;
  }
  const first = message.content[0];
  if (first?.type === "text") {
    first.text = prefix + first.text;
  } else {
    message.content.unshift({ type: "text", text: prefix });
  }
};
