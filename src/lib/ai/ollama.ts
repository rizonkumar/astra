import "server-only";

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

import { DEFAULT_OLLAMA_BASE_URL, ollamaFetch } from "./providers";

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
const resolvesToPrivate = async (hostname: string) => {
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
    details?: { parameter_size?: string };
  }>;
}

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
