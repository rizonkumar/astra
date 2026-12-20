import "server-only";

import { isIP } from "node:net";

import { DEFAULT_OLLAMA_BASE_URL } from "./providers";

const DISCOVERY_TIMEOUT_MS = 1500;

export interface OllamaModel {
  /** Tag as Ollama reports it, e.g. `qwen2.5-coder:7b`. */
  id: string;
  sizeBytes?: number;
  parameterSize?: string;
}

export type OllamaStatus =
  | { status: "running"; baseUrl: string; models: OllamaModel[] }
  | { status: "unreachable"; baseUrl: string; models: [] }
  | { status: "blocked"; baseUrl: string; models: [] };

const PRIVATE_V4 = [
  /^0\./,
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
];

const isPrivateHost = (hostname: string) => {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  const version = isIP(host);
  if (version === 4) return PRIVATE_V4.some((range) => range.test(host));
  if (version === 6) {
    return (
      host === "::1" ||
      host === "::" ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("fe80") ||
      host.startsWith("::ffff:")
    );
  }
  return false;
};

const serverBaseUrl = () =>
  (process.env.OLLAMA_BASE_URL?.trim() || DEFAULT_OLLAMA_BASE_URL).replace(
    /\/+$/,
    "",
  );

/**
 * The Ollama URL to use for a user. A user-supplied URL pointing at a private
 * or loopback address is only honored outside production, so a hosted Vela
 * can't be used to probe its own network (SSRF). Literal-IP and hostname
 * checks only; DNS rebinding is out of scope for this local-model feature.
 */
export const resolveOllamaBaseUrl = (userBaseUrl?: string | null) => {
  const fallback = serverBaseUrl();
  if (!userBaseUrl || userBaseUrl === fallback) {
    return { baseUrl: fallback, allowed: true };
  }
  try {
    const url = new URL(userBaseUrl);
    const allowed =
      (url.protocol === "http:" || url.protocol === "https:") &&
      (process.env.NODE_ENV !== "production" || !isPrivateHost(url.hostname));
    return { baseUrl: userBaseUrl.replace(/\/+$/, ""), allowed };
  } catch {
    return { baseUrl: userBaseUrl, allowed: false };
  }
};

interface TagsResponse {
  models?: Array<{
    name?: string;
    model?: string;
    size?: number;
    details?: { parameter_size?: string };
  }>;
}

/** Lists locally installed Ollama models. Never throws: failure means "not running". */
export const discoverOllama = async (
  userBaseUrl?: string | null,
): Promise<OllamaStatus> => {
  const { baseUrl, allowed } = resolveOllamaBaseUrl(userBaseUrl);
  if (!allowed) return { status: "blocked", baseUrl, models: [] };

  try {
    const response = await fetch(`${baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
      cache: "no-store",
      redirect: "error",
    });
    if (!response.ok) return { status: "unreachable", baseUrl, models: [] };
    const body = (await response.json()) as TagsResponse;
    const models = (body.models ?? []).flatMap((entry) => {
      const id = entry.model ?? entry.name;
      return id
        ? [
            {
              id,
              sizeBytes: entry.size,
              parameterSize: entry.details?.parameter_size,
            },
          ]
        : [];
    });
    return { status: "running", baseUrl, models };
  } catch {
    return { status: "unreachable", baseUrl, models: [] };
  }
};
