/** Whether every word typed is somewhere in one of the texts. */
export const matchesQuery = (query: string, ...texts: string[]) => {
  const haystack = texts.join(" ").toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
};

/** Whether `name` begins with what was typed. */
export const startsWithQuery = (query: string, name: string) =>
  query !== "" && name.toLowerCase().startsWith(query.toLowerCase());
