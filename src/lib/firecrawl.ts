import "server-only";

import Firecrawl from "@mendable/firecrawl-js";

import { isPrivateAddress, isPrivateName } from "@/lib/net/private-address";

import { cutText } from "../../convex/lib/text";

const SCRAPE_TIMEOUT_MS = 15_000;
const SEARCH_TIMEOUT_MS = 15_000;
/** Snippets are for picking a page to read, not for reading it. */
const MAX_SNIPPET_CHARS = 400;
const MAX_TITLE_CHARS = 200;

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

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

const oneLine = (text: string | undefined, max: number) =>
  cutText((text ?? "").replace(/\s+/g, " ").trim(), 0, max);

/**
 * Searches the web and returns public pages with a title, URL and snippet.
 * Throws a message that is safe to show when the search itself fails, so
 * "no results" and "search is down" stay different answers.
 */
export const searchWeb = async (
  query: string,
  limit: number,
): Promise<WebSearchResult[]> => {
  const firecrawl = getFirecrawl();
  if (!firecrawl) throw new Error("Web search isn't configured.");
  let found: Awaited<ReturnType<typeof firecrawl.search>>;
  try {
    found = await firecrawl.search(query, {
      limit,
      sources: ["web"],
      timeout: SEARCH_TIMEOUT_MS,
    });
  } catch (error) {
    // Never log the query or the API key: only the message.
    console.warn(
      "[firecrawl] search failed:",
      error instanceof Error ? error.message : String(error),
    );
    throw new Error("The web search failed. Try again later.");
  }
  const seen = new Set<string>();
  return (found.web ?? [])
    .flatMap((result) => {
      // Plain searches return flat results; a scraped one is a document.
      const page =
        "metadata" in result && result.metadata
          ? {
              url: result.metadata.sourceURL,
              title: result.metadata.title,
              description: result.metadata.description,
            }
          : (result as { url?: string; title?: string; description?: string });
      const { url } = page;
      if (!url || !isPublicHttpUrl(url) || seen.has(url)) return [];
      seen.add(url);
      return [
        {
          title: oneLine(page.title, MAX_TITLE_CHARS) || new URL(url).host,
          url,
          snippet: oneLine(page.description, MAX_SNIPPET_CHARS),
        },
      ];
    })
    .slice(0, limit);
};
