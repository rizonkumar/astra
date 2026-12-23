const REDACTED = "[redacted]";
/** Whoever has such an address can post to the channel behind it. */
const CHAT_WEBHOOK =
  /(?:https?:\/\/)?(?:hooks\.slack(?:-gov)?\.com|(?:[\w-]+\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks)\/[^\s"'`<>)]+/gi;

/** Shorter literals would blank out ordinary words. */
const MIN_LITERAL_LENGTH = 6;

/**
 * Removes credentials from text before it is stored or shown: GitHub-style
 * tokens, Slack and Discord webhook addresses, `Bearer`/`Basic` values,
 * `user:password@` in URLs, common `token=`/`api_key=` query or JSON fields,
 * and any exact `secrets` given (such as the header values a request was
 * sent with).
 */
export const redactSecrets = (
  text: string,
  secrets: readonly string[] = [],
) => {
  let result = text
    .replace(/\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{10,}/g, REDACTED)
    .replace(CHAT_WEBHOOK, REDACTED)
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, `$1 ${REDACTED}`)
    .replace(/\/\/[^\s/@:]+:[^\s/@]+@/g, `//${REDACTED}@`)
    .replace(
      /\b(access_token|api[_-]?key|token|secret|password)(["']?\s*[:=]\s*["']?)[^\s"'&,}]+/gi,
      `$1$2${REDACTED}`,
    );
  for (const secret of secrets) {
    if (secret.length >= MIN_LITERAL_LENGTH) {
      result = result.split(secret).join(REDACTED);
    }
  }
  return result;
};
