import "server-only";

import { createHash } from "node:crypto";

import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_DIMENSION,
  MAX_FIGMA_NAME_LENGTH,
  TEXT_MIME_TYPE,
} from "../../../../convex/lib/attachments";
import { cutText } from "../../../../convex/lib/text";
import { frameKey, type FigmaLink } from "../lib/figma-url";
import { imageTypeOf, MIME_TYPES } from "../lib/image-type";
import { buildOutline, usesPictures, type FigmaNode } from "../lib/outline";
import { downloadImage, FigmaError, readFrame, renderLayers } from "./client";
import { storeBytes } from "./storage";
import { requireFigmaToken } from "./token";

/** Figma draws at most 4x; twice is enough for a sharp picture. */
const MAX_SCALE = 2;
const MIN_SCALE = 0.01;
/**
 * A frame is kept this long for the person who read it, so trying again
 * doesn't use up their few monthly reads.
 */
const CACHE_MS = 5 * 60_000;
const MAX_CACHED = 8;

interface Frame {
  name: string;
  outline: string;
  /** Null when Figma couldn't draw it; the outline still describes it. */
  picture: { bytes: Uint8Array; mimeType: string } | null;
}

/** The picture's size, with its longest edge at what the models take. */
const scaleFor = ({ absoluteBoundingBox: box }: FigmaNode) => {
  const longest = Math.max(box?.width ?? 0, box?.height ?? 0);
  if (longest <= 0) return 1;
  const scale = Math.min(MAX_SCALE, MAX_ATTACHMENT_DIMENSION / longest);
  return Math.max(MIN_SCALE, Math.floor(scale * 100) / 100);
};

const drawFrame = async (
  token: string,
  { fileKey, nodeId }: FigmaLink,
  node: FigmaNode,
): Promise<Frame["picture"]> => {
  try {
    const images = await renderLayers(
      token,
      fileKey,
      [nodeId],
      usesPictures(node) ? "jpg" : "png",
      scaleFor(node),
    );
    const link = images[nodeId];
    if (!link) return null;
    const bytes = await downloadImage(link, MAX_ATTACHMENT_BYTES);
    const type = imageTypeOf(bytes);
    return type ? { bytes, mimeType: MIME_TYPES[type] } : null;
  } catch (error) {
    // The layers were read, and they are enough to build from.
    if (error instanceof FigmaError) return null;
    throw error;
  }
};

const readDesign = async (token: string, link: FigmaLink): Promise<Frame> => {
  const { fileName, frame } = await readFrame(token, link);
  const { document } = frame;
  if (document.type === "CANVAS" || document.type === "DOCUMENT") {
    throw new FigmaError(
      "too_large",
      "This link is to a whole page. Paste a link to one frame on it.",
    );
  }
  return {
    name:
      cutText(
        (document.name ?? "").replace(/\s+/g, " ").trim(),
        0,
        MAX_FIGMA_NAME_LENGTH,
      ) || "Frame",
    outline: buildOutline(frame, { fileKey: link.fileKey, fileName }),
    picture: await drawFrame(token, link, document),
  };
};

const cache = new Map<string, { at: number; frame: Promise<Frame> }>();

/** The frame, read with this person's own token and kept for them only. */
export const loadFrame = async (userId: string, link: FigmaLink) => {
  // Read even on a hit: a removed token stops working at once.
  const token = await requireFigmaToken(userId);
  const key = createHash("sha256")
    .update(JSON.stringify([userId, token, frameKey(link)]))
    .digest("hex");
  const now = Date.now();
  for (const [other, { at }] of cache) {
    if (now - at > CACHE_MS) cache.delete(other);
  }
  const hit = cache.get(key);
  if (hit) return await hit.frame;
  const frame = readDesign(token, link);
  cache.set(key, { at: now, frame });
  const oldest = cache.keys().next().value;
  if (cache.size > MAX_CACHED && oldest) cache.delete(oldest);
  try {
    return await frame;
  } catch (error) {
    cache.delete(key);
    throw error;
  }
};

/** "Sign in / Mobile" → "figma-sign-in-mobile". */
const fileNameOf = (name: string) => {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `figma-${slug || "frame"}`;
};

/** Stores a frame as the files a message carries it in: picture and outline. */
export const storeFrame = async ({ name, outline, picture }: Frame) => {
  const base = fileNameOf(name);
  const text = new TextEncoder().encode(outline);
  const files = [
    ...(picture
      ? [
          {
            bytes: picture.bytes,
            mimeType: picture.mimeType,
            name: `${base}.${picture.mimeType === MIME_TYPES.jpg ? "jpg" : "png"}`,
          },
        ]
      : []),
    { bytes: text, mimeType: TEXT_MIME_TYPE, name: `${base}.txt` },
  ];
  return await Promise.all(
    files.map(async ({ bytes, mimeType, name: fileName }) => ({
      storageId: await storeBytes(bytes, mimeType),
      mimeType,
      name: fileName,
      size: bytes.byteLength,
    })),
  );
};
