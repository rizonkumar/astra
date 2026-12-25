import { z } from "zod";

import { cutText } from "../../../../convex/lib/text";
import { STYLE_PROPERTIES } from "./types";

/**
 * The selected element, as the page describes it. The page is untrusted: this
 * only helps to find the element in the project's own files, where its place,
 * tag, classes and text are checked again before anything is written.
 */
const clipped = (max: number) =>
  z.string().transform((text) => cutText(text, 0, max));

const property = z.enum(STYLE_PROPERTIES);
const tagName = z.string().regex(/^[a-z][\w:.-]{0,39}$/i);
const position = z.number().int().positive().max(10_000_000);

const source = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("module"),
    file: z.string().min(1).max(1_000),
    line: position,
    column: position.nullable(),
    /** Of the text the running code was made from. */
    hash: z
      .string()
      .regex(/^[\da-f]{1,8}$/)
      .nullable(),
    /** Of the module's text as it is now; an element can be from an older one. */
    now: z
      .string()
      .regex(/^[\da-f]{1,8}$/)
      .nullish(),
  }),
  z.object({
    kind: z.literal("html"),
    trail: z
      .array(
        z.object({ tag: tagName, nth: z.number().int().min(0).max(100_000) }),
      )
      .min(1)
      .max(200),
  }),
  z.object({ kind: z.literal("library") }),
  z.object({ kind: z.literal("unknown") }),
]);

const rule = z.object({
  /** The whole selector, and the parts of its list that match the element. */
  selector: z.string().max(1_000),
  matched: z.array(z.string().max(1_000)).max(20),
  sets: z.array(property).max(STYLE_PROPERTIES.length),
  important: z.array(property).max(STYLE_PROPERTIES.length),
  /** Inside `@media` and the like. */
  conditional: z.boolean(),
  layered: z.boolean(),
  /** Elements on this page it styles. */
  count: z.number().int().nonnegative(),
});
export type PageRule = z.infer<typeof rule>;

export const pageElement = z.object({
  tag: tagName,
  text: z.string().max(5_000),
  /** It has elements inside. */
  hasElements: z.boolean(),
  selector: clipped(400),
  html: clipped(2_100),
  path: clipped(300),
  components: z.array(clipped(80)).max(5),
  classes: z.array(z.string().max(400)).max(200),
  id: z.string().max(400).nullable(),
  source,
  /** Elements on this page made by the same place in the code. */
  count: z.number().int().positive().max(1_000_000),
  styles: z.partialRecord(property, z.string().max(200)),
  hasBorder: z.boolean(),
  /** In the order the page applies them. */
  rules: z.array(rule).max(80),
  rootPx: z.number().positive().max(200).catch(16),
  hasParent: z.boolean(),
});
export type PageElement = z.infer<typeof pageElement>;
