/**
 * What a search that found nothing says. `partial` means some projects or
 * messages were never looked at, so it can't claim there is no match.
 */
export const noMatchText = (query: string, partial: boolean) =>
  partial
    ? `No matches for “${query}” in what was searched. Older projects and messages may have been left out.`
    : `Nothing matches “${query}”.`;

/** Under message matches that are only some of them. */
export const PARTIAL_MATCHES_TEXT =
  "Showing the closest matches. Add words to narrow them.";
