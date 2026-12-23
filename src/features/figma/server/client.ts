import "server-only";

import { readCapped } from "@/features/conversations/server/message-images";
import { guardedFetch } from "@/lib/net/guarded-fetch";

import { formatWait, type FigmaErrorCode } from "../lib/errors";
import type { FigmaLink } from "../lib/figma-url";
import type { FigmaDocument } from "../lib/outline";

/** The only host a Figma token is ever sent to. */
const API = "https://api.figma.com";
const API_TIMEOUT_MS = 30_000;
const DOWNLOAD_TIMEOUT_MS = 20_000;
/** A frame's layers as JSON; more than this is no longer one screen. */
const MAX_JSON_BYTES = 12 * 1024 * 1024;
/** Error answers are only looked at for a few words. */
const MAX_ERROR_BYTES = 16 * 1024;

const STATUS: Record<FigmaErrorCode, number> = {
  no_token: 409,
  bad_token: 400,
  no_scope: 400,
  no_access: 403,
  not_found: 404,
  rate_limited: 429,
  too_large: 413,
  unavailable: 502,
};

/** A failure with a message for the user. Never holds the token. */
export class FigmaError extends Error {
  readonly status: number;
  constructor(
    readonly code: FigmaErrorCode,
    message: string,
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "FigmaError";
    this.status = STATUS[code];
  }
}

const TOO_LARGE =
  "This frame is too large to read. Paste a link to a smaller part of it.";

const isTimeout = (error: unknown) =>
  error instanceof Error &&
  (error.name === "TimeoutError" || error.name === "AbortError");

const unavailable = (error: unknown) =>
  new FigmaError(
    "unavailable",
    isTimeout(error)
      ? "Figma took too long to answer. Try again, or pick a smaller frame."
      : "Couldn't reach Figma. Try again in a moment.",
  );

const rateLimited = (response: Response) => {
  const seconds = Number(response.headers.get("retry-after"));
  const known = Number.isFinite(seconds) && seconds > 0;
  const low = response.headers.get("x-figma-rate-limit-type") === "low";
  return new FigmaError(
    "rate_limited",
    [
      "Figma's limit for your account is reached.",
      known ? `Try again in ${formatWait(seconds)}.` : "Try again later.",
      low && "View and Collab seats only get a few reads a month.",
    ]
      .filter(Boolean)
      .join(" "),
    known ? Math.ceil(seconds) : undefined,
  );
};

/** Figma's own wording is only searched, never shown. */
const toError = async (response: Response) => {
  if (response.status === 429) return rateLimited(response);
  const text = await readCapped(response, MAX_ERROR_BYTES, "error").then(
    (bytes) => new TextDecoder().decode(bytes),
    () => "",
  );
  switch (response.status) {
    case 401:
    case 403:
      if (/scope/i.test(text)) {
        return new FigmaError(
          "no_scope",
          "Your Figma token can't read files. Make a new one with the file_content:read scope and save it in Settings.",
        );
      }
      if (response.status === 401 || /token/i.test(text)) {
        return new FigmaError(
          "bad_token",
          "Your Figma token is wrong or has expired. Save a new one in Settings.",
        );
      }
      return new FigmaError(
        "no_access",
        "Your Figma account can't open this file. Ask its owner for access.",
      );
    case 404:
      return new FigmaError(
        "not_found",
        "Figma couldn't find this file. Check the link, and that your account can open it.",
      );
    case 400:
    case 413:
      return new FigmaError(
        "too_large",
        "Figma couldn't read this frame. It may be too large: paste a link to a smaller part of it.",
      );
    default:
      return new FigmaError(
        "unavailable",
        "Figma has a problem right now. Try again in a moment.",
      );
  }
};

/** One GET to Figma's API. Never retried: accounts get few of them. */
const get = async (
  token: string,
  path: string,
  params: Record<string, string> = {},
): Promise<unknown> => {
  const url = new URL(path, API);
  for (const [name, value] of Object.entries(params)) {
    url.searchParams.set(name, value);
  }
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { "X-Figma-Token": token },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch (error) {
    throw unavailable(error);
  }
  if (!response.ok) throw await toError(response);
  let bytes: Uint8Array;
  try {
    bytes = await readCapped(response, MAX_JSON_BYTES, "design");
  } catch (error) {
    if (isTimeout(error)) throw unavailable(error);
    throw new FigmaError("too_large", TOO_LARGE);
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new FigmaError(
      "unavailable",
      "Figma sent an answer Flint can't read. Try again in a moment.",
    );
  }
};

/**
 * Whether Figma knows the token. `/v1/me` has a scope of its own, so a token
 * that may only read files gets a refusal about scopes: it is a good one.
 */
export const checkFigmaToken = async (token: string) => {
  try {
    await get(token, "/v1/me");
  } catch (error) {
    if (error instanceof FigmaError && error.code === "no_scope") return;
    throw error;
  }
};

/** The layers of one frame. */
export const readFrame = async (
  token: string,
  { fileKey, nodeId }: FigmaLink,
): Promise<{ fileName: string; frame: FigmaDocument }> => {
  const answer = (await get(token, `/v1/files/${fileKey}/nodes`, {
    ids: nodeId,
  })) as {
    name?: string;
    nodes?: Record<string, FigmaDocument | null>;
  } | null;
  const frame = answer?.nodes?.[nodeId];
  if (!frame?.document) {
    throw new FigmaError(
      "not_found",
      "This frame isn't in the file any more. Copy its link again in Figma.",
    );
  }
  return { fileName: answer?.name ?? "", frame };
};

export type RenderFormat = "png" | "jpg" | "svg";

/** Links to renders of layers, by id; null for one Figma couldn't draw. */
export const renderLayers = async (
  token: string,
  fileKey: string,
  ids: string[],
  format: RenderFormat,
  scale = 1,
) => {
  const answer = (await get(token, `/v1/images/${fileKey}`, {
    ids: ids.join(","),
    format,
    ...(format !== "svg" && { scale: String(scale) }),
  })) as { images?: Record<string, string | null> } | null;
  return answer?.images ?? {};
};

/** Links to the pictures used in a file, by image reference. */
export const readImageFills = async (token: string, fileKey: string) => {
  const answer = (await get(token, `/v1/files/${fileKey}/images`)) as {
    meta?: { images?: Record<string, string> };
    images?: Record<string, string>;
  } | null;
  return answer?.meta?.images ?? answer?.images ?? {};
};

/** Where Figma keeps renders: its own hosts, or its S3 buckets. */
const isFigmaImageHost = (host: string) =>
  /(?:^|\.)figma\.com$/.test(host) ||
  /(?:^|\.)s3[.-](?:[\w-]+\.)*amazonaws\.com$/.test(host);

/** Downloads a picture Figma linked to. The token is not sent. */
export const downloadImage = async (link: string, maxBytes: number) => {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    throw new FigmaError("unavailable", "Figma sent a bad image link.");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443") ||
    !isFigmaImageHost(url.hostname.toLowerCase())
  ) {
    throw new FigmaError(
      "unavailable",
      "Figma linked to an image on a host Flint doesn't download from.",
    );
  }
  let response: Response;
  try {
    response = await guardedFetch(url, {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
  } catch (error) {
    throw unavailable(error);
  }
  if (!response.ok) {
    throw new FigmaError(
      "unavailable",
      "Couldn't download an image from Figma. Try again in a moment.",
    );
  }
  try {
    return await readCapped(response, maxBytes, "image");
  } catch (error) {
    if (isTimeout(error)) throw unavailable(error);
    throw new FigmaError("too_large", "This image is too large.");
  }
};
