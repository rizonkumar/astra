/** Escapes a value placed inside a double-quoted attribute of a prompt tag. */
export const escapeXmlAttribute = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * Keeps text from closing the prompt tag it sits in: a `</tag` inside the
 * text gets its slash escaped, so a file or rule can't end its block early
 * and pass the rest off as instructions.
 */
export const escapeXmlText = (text: string, tag: string) =>
  text.replace(new RegExp(`</(?=${tag}\\b)`, "gi"), "<\\/");
