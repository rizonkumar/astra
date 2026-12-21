import "server-only";

import { totalmem } from "node:os";

import { isLoopbackHost, resolvesToPrivate } from "@/lib/net/private-address";

import { ollamaFetch, serverOllamaBaseUrl } from "./ollama-fetch";

const DISCOVERY_TIMEOUT_MS = 1500;
const SHOW_CACHE_MAX_ENTRIES = 200;
/** Share of this machine's memory a local model may use. */
const LOCAL_MEMORY_SHARE = 0.5;
/** Models of at least this many parameters count as useful for autocomplete. */
const MIN_COMPLETION_PARAMETERS = 2e9;
/** Below this many parameters a size is shown in millions ("268M"), not billions. */
const BILLION_DISPLAY_THRESHOLD = 0.95e9;

export interface OllamaModel {
  /** Tag as Ollama reports it, e.g. `qwen2.5-coder:7b`. */
  id: string;
  sizeBytes?: number;
  parameterSize?: string;
  /**
   * What the model can do, from `/api/show` (e.g. "completion", "tools",
   * "vision", "thinking"). Absent when Ollama didn't say (older servers).
   */
  capabilities?: string[];
}

export type OllamaStatus =
  | { status: "running"; baseUrl: string; models: OllamaModel[] }
  | { status: "unreachable"; baseUrl: string; models: [] }
  | { status: "blocked"; baseUrl: string; models: [] };

export { resolvesToPrivate };

/**
 * The Ollama URL to use for a user. In production a user-supplied URL whose
 * host is, or resolves to, a private or loopback address is refused, so a
 * hosted Flint can't be used to probe its own network (SSRF); requests to it
 * also never follow redirects. Call right before each use so the DNS check is
 * fresh. Outside production, local Ollama URLs are allowed.
 */
export const resolveOllamaBaseUrl = async (userBaseUrl?: string | null) => {
  const fallback = serverOllamaBaseUrl();
  if (!userBaseUrl || userBaseUrl === fallback) {
    return { baseUrl: fallback, allowed: true };
  }
  try {
    const url = new URL(userBaseUrl);
    const allowed =
      (url.protocol === "http:" || url.protocol === "https:") &&
      (process.env.NODE_ENV !== "production" ||
        !(await resolvesToPrivate(url.hostname)));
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
    digest?: string;
    details?: { parameter_size?: string };
  }>;
}

interface ShowResponse {
  capabilities?: string[];
  details?: { parameter_size?: string };
}

interface ShowInfo {
  capabilities?: string[];
  parameterSize?: string;
}

/** `/api/show` answers keyed by base URL + model + digest; they never change for a digest. */
const showCache = new Map<string, Promise<ShowInfo | undefined>>();

/** What `/api/show` says about a model, cached per digest; undefined on failure. Never throws. */
const showModel = (
  baseUrl: string,
  modelId: string,
  digest = "",
): Promise<ShowInfo | undefined> => {
  const key = `${baseUrl}|${modelId}|${digest}`;
  const cached = showCache.get(key);
  if (cached) return cached;
  const pending = ollamaFetch(`${baseUrl}/api/show`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: modelId }),
    signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
    cache: "no-store",
  })
    .then(async (response): Promise<ShowInfo | undefined> => {
      if (!response.ok) return undefined;
      const body = (await response.json()) as ShowResponse;
      return {
        capabilities: Array.isArray(body.capabilities)
          ? body.capabilities
          : undefined,
        parameterSize: body.details?.parameter_size,
      };
    })
    .catch(() => undefined);
  // Oldest first (Map keeps insertion order), so the cache can't grow without bound.
  if (showCache.size >= SHOW_CACHE_MAX_ENTRIES) {
    const oldest = showCache.keys().next().value;
    if (oldest !== undefined) showCache.delete(oldest);
  }
  showCache.set(key, pending);
  // Forget failures so the next request asks again.
  void pending.then((value) => {
    if (value === undefined) showCache.delete(key);
  });
  return pending;
};

/**
 * The model's capabilities as Ollama reports them, or undefined when the
 * server didn't say. Cached per model digest; never throws.
 */
export const getOllamaCapabilities = async (
  baseUrl: string,
  modelId: string,
  digest = "",
): Promise<string[] | undefined> =>
  (await showModel(baseUrl, modelId, digest))?.capabilities;

/**
 * What a chat needs to know about an Ollama model, from one `/api/show`:
 * whether it can call tools (unknown, e.g. an older Ollama or a model that
 * couldn't be inspected, counts as yes so a model is never blocked on a
 * guess) and its parameter count (e.g. 3.2e9 for llama3.2) from Ollama or,
 * when it doesn't say, from a size in the tag ("gemma3:1b"); 0 when unknown.
 */
export const getOllamaModelMeta = async (baseUrl: string, modelId: string) => {
  const info = await showModel(baseUrl, modelId);
  return {
    supportsTools:
      info?.capabilities === undefined || info.capabilities.includes("tools"),
    parameterCount:
      parseParameterCount(info?.parameterSize) ||
      parseParameterCount(/:(\d[\d.]*[mb])\b/i.exec(modelId)?.[1]),
  };
};

/** "31.3B" → 31.3e9, "268.10M" → 2.681e8; 0 when unknown. */
export const parseParameterCount = (size?: string) => {
  const match = /^([\d.]+)\s*([KMBT])?/i.exec(size?.trim() ?? "");
  if (!match) return 0;
  const scale = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[
    (match[2] ?? "").toUpperCase() as "K" | "M" | "B" | "T"
  ];
  return Number(match[1]) * (scale ?? 1);
};

/**
 * A short, readable model size: "268.10M" → "268M", "999.89M" → "1B",
 * "3.2B" → "3.2B", "31.3B" → "31B". Undefined when Ollama gave no size.
 */
export const formatParameterSize = (size?: string) => {
  const count = parseParameterCount(size);
  if (!count) return undefined;
  const round = (value: number) =>
    value >= 10 ? String(Math.round(value)) : String(Number(value.toFixed(1)));
  if (count >= BILLION_DISPLAY_THRESHOLD) return `${round(count / 1e9)}B`;
  if (count >= 1e6) return `${Math.round(count / 1e6)}M`;
  return `${Math.round(count / 1e3)}K`;
};

/**
 * Defaults for a machine with only Ollama: the largest model that can call
 * tools for chat, and the smallest one of at least 2B parameters (fast, but
 * still useful) for autocomplete. With `memoryBudget` (bytes; for an Ollama
 * on this machine) models that wouldn't fit are skipped, since a model that
 * swaps is slower than a smaller one that doesn't.
 */
export const pickOllamaDefaults = (
  models: OllamaModel[],
  memoryBudget?: number,
) => {
  const fits = (model: OllamaModel) =>
    !memoryBudget || !model.sizeBytes || model.sizeBytes <= memoryBudget;
  const bySize = [...models].sort(
    (a, b) =>
      parseParameterCount(b.parameterSize) -
      parseParameterCount(a.parameterSize),
  );
  const usable = bySize.filter(fits);
  const chat =
    usable.find((model) => model.capabilities?.includes("tools")) ??
    usable.find((model) => !model.capabilities) ??
    bySize.find((model) => model.capabilities?.includes("tools"));
  const completion =
    [...usable]
      .reverse()
      .find(
        (model) =>
          parseParameterCount(model.parameterSize) >= MIN_COMPLETION_PARAMETERS,
      ) ??
    usable[0] ??
    bySize.at(-1);
  return { chat: chat?.id, completion: completion?.id };
};

/** Half of this machine's memory when `baseUrl` is an Ollama on this machine. */
export const localOllamaMemoryBudget = (baseUrl: string) => {
  try {
    return isLoopbackHost(new URL(baseUrl).hostname)
      ? totalmem() * LOCAL_MEMORY_SHARE
      : undefined;
  } catch {
    return undefined;
  }
};

/** Lists locally installed Ollama models. Never throws: failure means "not running". */
export const discoverOllama = async (
  userBaseUrl?: string | null,
): Promise<OllamaStatus> => {
  const { baseUrl, allowed } = await resolveOllamaBaseUrl(userBaseUrl);
  if (!allowed) return { status: "blocked", baseUrl, models: [] };

  try {
    const response = await ollamaFetch(`${baseUrl}/api/tags`, {
      signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) return { status: "unreachable", baseUrl, models: [] };
    const body = (await response.json()) as TagsResponse;
    const models = await Promise.all(
      (body.models ?? []).flatMap((entry) => {
        const id = entry.model ?? entry.name;
        if (!id) return [];
        return [
          getOllamaCapabilities(baseUrl, id, entry.digest).then(
            (capabilities): OllamaModel => ({
              id,
              sizeBytes: entry.size,
              parameterSize: entry.details?.parameter_size,
              ...(capabilities && { capabilities }),
            }),
          ),
        ];
      }),
    );
    return { status: "running", baseUrl, models };
  } catch {
    return { status: "unreachable", baseUrl, models: [] };
  }
};
