import { z } from "zod";

import { cutText } from "../../../../convex/lib/text";

/**
 * The requests and storage the previewed app reports, checked and clipped as
 * in preview-messages.ts: the app could forge any of it.
 */
const clipped = (max: number) =>
  z.string().transform((text) => cutText(text, 0, max));

/** What the page sends of a body at most (see network-script.ts), and a bit. */
const MAX_BODY_CHARS = 100_100;

const headers = z
  .array(z.tuple([clipped(200), clipped(4_000)]))
  .transform((list) => list.slice(0, 100));

const size = z.number().nonnegative().nullable().catch(null);

const networkBody = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({
    kind: z.literal("text"),
    text: clipped(MAX_BODY_CHARS),
    /** There was more than is kept. */
    truncated: z.boolean(),
  }),
  z.object({
    kind: z.literal("form"),
    fields: z
      .array(
        z.object({
          name: clipped(210),
          /** The file's name when it is a file. */
          value: clipped(2_100),
          file: z.boolean(),
        }),
      )
      .max(100),
  }),
  z.object({ kind: z.literal("binary"), size }),
  /** Read piece by piece, which copying would get in the way of. */
  z.object({ kind: z.literal("stream") }),
  /** The app hasn't read it as a whole. */
  z.object({ kind: z.literal("unread") }),
  /** The browser hides it from the page. */
  z.object({ kind: z.literal("opaque") }),
  z.object({ kind: z.literal("large") }),
]);
export type NetworkBody = z.infer<typeof networkBody>;

const id = z.number().int().positive();
const durationMs = z.number().nonnegative();

export const networkUpdate = z.discriminatedUnion("phase", [
  z.object({
    id,
    phase: z.literal("start"),
    via: z.enum(["fetch", "xhr"]),
    method: clipped(20),
    url: clipped(4_000).refine((url) => URL.canParse(url)),
    headers,
    body: networkBody,
  }),
  /** The body of a `Request`, which takes a moment to read. */
  z.object({ id, phase: z.literal("sent"), body: networkBody }),
  z.object({
    id,
    phase: z.literal("response"),
    status: z.number().int().min(0).max(999),
    statusText: clipped(200),
    headers,
    redirectedTo: clipped(4_000).nullable(),
    body: networkBody,
  }),
  z.object({ id, phase: z.literal("body"), body: networkBody }),
  z.object({ id, phase: z.literal("end"), durationMs, size }),
  z.object({
    id,
    phase: z.literal("failed"),
    durationMs,
    /** The app stopped it. */
    aborted: z.boolean(),
    error: clipped(500),
  }),
]);
export type NetworkUpdate = z.infer<typeof networkUpdate>;

const storageArea = z.enum(["local", "session", "cookie"]);
export type StorageArea = z.infer<typeof storageArea>;

const storedArea = z
  .object({
    total: z.number().int().nonnegative(),
    items: z
      .array(
        z.object({
          key: z.string().max(10_000),
          value: z.string().max(100_000),
          /** Characters it really has; `value` may be the start of it. */
          size: z.number().int().nonnegative(),
        }),
      )
      .max(500),
  })
  .nullable();
export type StoredArea = z.infer<typeof storedArea>;

/** Null where the browser blocks it. */
export const storedAreas = z.object({
  local: storedArea,
  session: storedArea,
  cookie: storedArea,
});
export type StoredAreas = z.infer<typeof storedAreas>;

/** A key's value, or null for no such key. */
export const storageChange = z.object({
  area: storageArea,
  key: z.string().max(10_000),
  value: z.string().max(11_000_000).nullable(),
  /** What a cookie was set with, to put it back as it was. */
  attributes: z.string().max(5_000).optional(),
});
export type StorageChange = z.infer<typeof storageChange>;
