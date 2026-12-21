import "server-only";

import Firecrawl from "@mendable/firecrawl-js";

import { isPrivateAddress, isPrivateName } from "@/lib/net/private-address";

const SCRAPE_TIMEOUT_MS = 15_000;

let client: Firecrawl | null | undefined;

/** Firecrawl client, or null when `FIRECRAWL_API_KEY` is not configured. Read lazily. */
export const getFirecrawl = () => {
  if (client === undefined) {
    const apiKey = process.env.FIRECRAWL_API_KEY;
    client = apiKey ? new Firecrawl({ apiKey }) : null;
  }
  return client;
};

export const URL_PATTERN = /https?:\/\/[^\s)>\]"'`]+/g;

/** Strips punctuation that ends a sentence rather than a URL. */
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;

const isPublicHttpUrl = (value: string) => {
  try {
    const { protocol, hostname } = new URL(value);
    const host = hostname.replace(/^\[|\]$/g, "");
    return (
      (protocol === "http:" || protocol === "https:") &&
      !isPrivateName(host) &&
      !isPrivateAddress(host)
    );
  } catch {
    return false;
  }
};

/**
 * Unique, well-formed public http(s) URLs found in free text, capped at `max`.
 * Trailing sentence punctuation is dropped ("see https://x.dev/docs.").
 */
export const extractUrls = (text: string, max = 3) => {
  const urls = (text.match(URL_PATTERN) ?? [])
    .map((url) => url.replace(TRAILING_PUNCTUATION, ""))
    .filter(isPublicHttpUrl);
  return [...new Set(urls)].slice(0, max);
};

/** Rejects as soon as `signal` aborts, so a closed request stops waiting. */
const abortable = async <T>(promise: Promise<T>, signal?: AbortSignal) => {
  if (!signal) return promise;
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    if (signal.aborted) return reject(signal.reason);
    onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([promise, aborted]);
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
};

/**
 * Scrapes each URL to markdown. Returns only successful scrapes; returns an
 * empty list when Firecrawl isn't configured. Never throws.
 */
export const scrapeUrls = async (
  urls: string[],
  signal?: AbortSignal,
): Promise<Array<{ url: string; markdown: string }>> => {
  const firecrawl = getFirecrawl();
  if (!firecrawl || urls.length === 0) return [];
  const results = await Promise.all(
    urls.map(async (url) => {
      try {
        const doc = await abortable(
          firecrawl.scrape(url, {
            formats: ["markdown"],
            timeout: SCRAPE_TIMEOUT_MS,
          }),
          signal,
        );
        return doc.markdown ? { url, markdown: doc.markdown } : null;
      } catch (error) {
        // Never log the API key: only the host and the message.
        console.warn(
          `[firecrawl] scrape of ${URL.canParse(url) ? new URL(url).host : "an invalid URL"} failed:`,
          error instanceof Error ? error.message : String(error),
        );
        return null;
      }
    }),
  );
  return results.filter((result) => result !== null);
};
