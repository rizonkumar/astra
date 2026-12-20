import "server-only";

import Firecrawl from "@mendable/firecrawl-js";

const apiKey = process.env.FIRECRAWL_API_KEY;

/** Firecrawl client, or null when `FIRECRAWL_API_KEY` is not configured. */
export const firecrawl = apiKey ? new Firecrawl({ apiKey }) : null;

export const URL_PATTERN = /https?:\/\/[^\s)>\]"'`]+/g;

/** Unique http(s) URLs found in free text, capped at `max`. */
export const extractUrls = (text: string, max = 3) =>
  [...new Set(text.match(URL_PATTERN) ?? [])].slice(0, max);

/**
 * Scrapes each URL to markdown. Returns only successful scrapes; returns an
 * empty list when Firecrawl isn't configured. Never throws.
 */
export const scrapeUrls = async (
  urls: string[],
): Promise<Array<{ url: string; markdown: string }>> => {
  const client = firecrawl;
  if (!client || urls.length === 0) return [];
  const results = await Promise.all(
    urls.map(async (url) => {
      try {
        const doc = await client.scrape(url, {
          formats: ["markdown"],
          timeout: 15_000,
        });
        return doc.markdown ? { url, markdown: doc.markdown } : null;
      } catch {
        return null;
      }
    }),
  );
  return results.filter((result) => result !== null);
};
