/** Limits of a feedback message, shared by the form and the backend. */
export const MAX_FEEDBACK_CHARS = 4_000;
export const FEEDBACK_KINDS = ["problem", "idea"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
