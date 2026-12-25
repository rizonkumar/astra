/** Stands in for a value that isn't shown, copied or given to the agent. */
export const HIDDEN = "[hidden]";

const SECRET_NAME =
  /(?:^|[-_.])(?:token|secret|password|passwd|passphrase|pwd|apikey|(?:api|access|private|secret)[-_]?key(?:[-_]?id)?|signature|sig|credentials?|jwt|session[-_]?id|sid|authorization|auth|cookie|otp|cvv|cvc)$/;
/** Where a list goes on, which is no secret. */
const PAGE_TOKEN = /(?:^|[-_.])(?:next|page|continuation|cursor)[-_]token$/;

/** Whether a header, parameter or field with this name holds a secret. */
export const isSecretName = (name: string) => {
  const words = name.replace(/([a-z\d])([A-Z])/g, "$1_$2").toLowerCase();
  return SECRET_NAME.test(words) && !PAGE_TOKEN.test(words);
};

/** Credentials that can be told by their shape, wherever they are. */
const hideTokens = (text: string) =>
  text
    .replace(/\b(?:gh[pousr]_|github_pat_)\w{10,}/g, HIDDEN)
    .replace(/\bsk[-_][\w-]{16,}/g, HIDDEN)
    .replace(/\beyJ[\w-]{8,}\.[\w-]{8,}(?:\.[\w-]*)?/g, HIDDEN)
    .replace(/\b(Bearer|Basic)\s+[\w.~+/=-]{8,}/gi, `$1 ${HIDDEN}`);

export const hideInHeader = ([name, value]: [string, string]): [
  string,
  string,
] => {
  if (!isSecretName(name)) return [name, hideTokens(value)];
  // "Bearer" says how it signs in, and nothing about who.
  const scheme = /^(?:Bearer|Basic|Digest|Token)(?=\s)/i.exec(value)?.[0];
  return [name, scheme ? `${scheme} ${HIDDEN}` : HIDDEN];
};

/** Hides values in "a=1&token=x", also of a query in an address. */
const hideInQuery = (text: string, isUrl: boolean) =>
  text.replace(
    /(^|[?&#])([^=&?#\s]+)=([^&#\s]+)/g,
    (pair, before: string, name: string) => {
      let plain = name;
      try {
        plain = decodeURIComponent(name);
      } catch {
        // Taken as it is.
      }
      // Google's APIs take theirs as "key".
      return isSecretName(plain) || (isUrl && plain === "key")
        ? `${before}${name}=${HIDDEN}`
        : pair;
    },
  );

export const hideInUrl = (url: string) =>
  hideTokens(hideInQuery(url.replace(/\/\/[^/@?#]*@/, `//${HIDDEN}@`), true));

/** Hides secret fields of JSON (also when it is cut) and of a sent form. */
export const hideInBody = (text: string) => {
  const isForm = /^[^=&\s{}[\]"<>]+=[^\s{}"<>]*$/.test(text);
  return hideTokens(
    isForm
      ? hideInQuery(text, false)
      : text.replace(
          /"([^"\\]{1,100})"(\s*:\s*)(?:"(?:[^"\\]|\\.)*(?:"|\\?$)|-?\d[\d.eE+-]*)/g,
          (field, name: string, colon: string) =>
            isSecretName(name) ? `"${name}"${colon}"${HIDDEN}"` : field,
        ),
  );
};
