import "server-only";

import type { FilePart, UserModelMessage } from "ai";

import { convex } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Doc } from "../../../../convex/_generated/dataModel";
import { MAX_ATTACHMENT_BYTES } from "../../../../convex/lib/attachments";

/** Images sent to the model per run: the latest message's first, then earlier ones. */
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

/**
 * Signed URLs for the images in `history`, newest messages first, capped at
 * `MAX_RUN_IMAGES`. Images left out are described in text instead.
 */
export const loadMessageImages = async (
  internalKey: string,
  history: Doc<"messages">[],
): Promise<MessageImages> => {
  const picked = history
    .filter((m) => m.role === "user")
    .reverse()
    .flatMap((m) =>
      (m.attachments ?? []).map((attachment) => ({
        messageId: m._id,
        attachment,
      })),
    )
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
    new Error(`The attached image "${name}" is too large to send.`);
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

/**
 * A user turn with its images. Attachments the model doesn't get (no vision,
 * or over the per-run cap) are named in text so it knows they exist.
 */
export const toUserModelMessage = (
  message: Doc<"messages">,
  imageParts: FilePart[] | undefined,
): UserModelMessage => {
  const attachments = message.attachments ?? [];
  const parts = imageParts ?? [];
  const unseen = attachments
    .slice(parts.length)
    .map((attachment) => `"${attachment.name}"`);
  const text = [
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
