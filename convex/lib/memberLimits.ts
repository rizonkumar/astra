/** Limits of shared projects. Shared by Convex and the app. */

/** People in a project besides its owner. */
export const MAX_MEMBERS = 25;
export const MAX_INVITES = 10;
/** Days an invite link works. */
export const INVITE_DAYS = 7;

/** How often an open tab says it is there, and when silence means it left. */
export const PRESENCE_EVERY_MS = 20_000;
export const PRESENCE_STALE_MS = 50_000;

/** At most this often a moving cursor is sent, and only to who can see it. */
export const CURSOR_EVERY_MS = 600;
