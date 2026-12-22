/** Limits of the comments the agent drafts on a pull request. */
export const MAX_PULL_COMMENT_CHARS = 4000;
/** Drafts and posted comments one thread can hold. */
export const MAX_PULL_COMMENTS = 200;
/** A post that takes longer than this died; its comments can be sent again. */
export const POSTING_TTL_MS = 2 * 60_000;
