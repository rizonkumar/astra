export interface HeaderEntry {
  name: string;
  value: string;
}

/** The headers a server's form sends: the token's, then the ones added by hand. */
export const collectHeaders = (
  token: string,
  headers: readonly HeaderEntry[],
): HeaderEntry[] => {
  const list = headers
    .map(({ name, value }) => ({ name: name.trim(), value: value.trim() }))
    .filter(({ name, value }) => name || value);
  if (token.trim()) {
    list.unshift({ name: "Authorization", value: `Bearer ${token.trim()}` });
  }
  return list;
};

/**
 * What saving does to a server's headers: a list replaces them, null removes
 * them and undefined keeps them. Fields opened to replace them and left
 * empty keep them too; removing has a button of its own.
 */
export const headersToSend = (form: {
  clear: boolean;
  replace: boolean;
  headers: HeaderEntry[];
}): HeaderEntry[] | null | undefined => {
  if (form.clear) return null;
  return form.replace && form.headers.length > 0 ? form.headers : undefined;
};
