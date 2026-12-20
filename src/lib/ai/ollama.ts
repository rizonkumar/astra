import "server-only";

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { totalmem } from "node:os";

import { DEFAULT_OLLAMA_BASE_URL, ollamaFetch } from "./providers";

const DISCOVERY_TIMEOUT_MS = 1500;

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

const PRIVATE_V4 = [
  /^0\./,
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^(22[4-9]|2[3-5]\d)\./,
];

/** `::ffff:7f00:1` → `127.0.0.1`; returns null for other IPv6 addresses. */
const mappedV4 = (address: string) => {
  const match = /^::ffff:(?:0:)?(.+)$/.exec(address);
  if (!match) return null;
  if (isIP(match[1]) === 4) return match[1];
  const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(match[1]);
  if (!hex) return null;
  const [high, low] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
};

/** Loopback, private, link-local, unique-local, CGNAT or multicast IPs. */
const isPrivateAddress = (raw: string) => {
  const address = raw.replace(/^\[|\]$/g, "").toLowerCase();
  const version = isIP(address);
  if (version === 4) return PRIVATE_V4.some((range) => range.test(address));
  if (version !== 6) return false;

  const v4 = mappedV4(address);
  if (v4) return isPrivateAddress(v4);
  return (
    address === "::1" ||
    address === "::" ||
    /^f[cd]/.test(address) ||
    /^fe[89ab]/.test(address) ||
    address.startsWith("ff")
  );
};

const isPrivateName = (host: string) =>
  host === "localhost" ||
  host.endsWith(".localhost") ||
  host.endsWith(".internal");

/**
 * True if `hostname` is, or currently resolves to, a private address. A name
 * that doesn't resolve is treated as private so it can't be swapped later.
 */
export const resolvesToPrivate = async (hostname: string) => {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isPrivateName(host)) return true;
  if (isIP(host)) return isPrivateAddress(host);
  try {
    const addresses = await lookup(host, { all: true });
    return (
      addresses.length === 0 ||
      addresses.some(({ address }) => isPrivateAddress(address))
    );
  } catch {
    return true;
  }
};

const serverBaseUrl = () =>
  (process.env.OLLAMA_BASE_URL?.trim() || DEFAULT_OLLAMA_BASE_URL).replace(
    /\/+$/,
    "",
  );

/**
 * The Ollama URL to use for a user. In production a user-supplied URL whose
 * host is, or resolves to, a private or loopback address is refused, so a
 * hosted Flint can't be used to probe its own network (SSRF); requests to it
 * also never follow redirects. Call right before each use so the DNS check is
 * fresh. Outside production, local Ollama URLs are allowed.
 */
export const resolveOllamaBaseUrl = async (userBaseUrl?: string | null) => {
  const fallback = serverBaseUrl();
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
 * The model's parameter count (e.g. 3.2e9 for llama3.2), from Ollama or, when
 * it doesn't say, from a size in the tag ("gemma3:1b"); 0 when unknown.
 */
export const getOllamaParameterCount = async (
  baseUrl: string,
  modelId: string,
) =>
  parseParameterCount((await showModel(baseUrl, modelId))?.parameterSize) ||
  parseParameterCount(/:(\d[\d.]*[mb])\b/i.exec(modelId)?.[1]);

/**
 * Whether an Ollama model can call tools. Unknown (older Ollama, or the model
 * couldn't be inspected) counts as yes, so a model is never blocked on a guess.
 */
export const ollamaModelSupportsTools = async (
  baseUrl: string,
  modelId: string,
) => {
  const capabilities = await getOllamaCapabilities(baseUrl, modelId);
  return capabilities === undefined || capabilities.includes("tools");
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
  if (count >= 0.95e9) return `${round(count / 1e9)}B`;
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
      .find((model) => parseParameterCount(model.parameterSize) >= 2e9) ??
    usable[0] ??
    bySize.at(-1);
  return { chat: chat?.id, completion: completion?.id };
};

/** Half of this machine's memory when `baseUrl` is an Ollama on this machine. */
export const localOllamaMemoryBudget = (baseUrl: string) => {
  try {
    const host = new URL(baseUrl).hostname.replace(/^\[|\]$/g, "");
    return isPrivateName(host) || host === "127.0.0.1" || host === "::1"
      ? totalmem() / 2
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
