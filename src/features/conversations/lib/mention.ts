/** "@que" right before the caret, if the user is typing a mention. */
const MENTION_PATTERN = /(^|\s)@([^\s@]*)$/;

export const findMention = (value: string, caret: number) => {
  const match = MENTION_PATTERN.exec(value.slice(0, caret));
  return match ? { start: caret - match[2].length - 1, query: match[2] } : null;
};
