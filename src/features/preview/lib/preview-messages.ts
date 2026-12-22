import { z } from "zod";

import { PREVIEW_SOURCE } from "./preview-script";

/**
 * What the script in the previewed app may send. The app is untrusted code and
 * could forge any of it, so everything is checked and clipped here.
 */
const clipped = (max: number) =>
  z.string().transform((text) => text.slice(0, max));

/** About 4 MB of image. */
const MAX_CAPTURE_CHARS = 5_500_000;

const consoleLevel = z.enum(["log", "info", "warn", "error", "debug"]);
export type ConsoleLevel = z.infer<typeof consoleLevel>;

const pickedElement = z.object({
  tag: clipped(40),
  text: clipped(300),
  selector: clipped(400),
  html: clipped(2_100),
  path: clipped(300),
  file: clipped(400).nullable(),
  line: z.number().int().positive().nullable().catch(null),
  components: z
    .array(clipped(80))
    .transform((names) => names.slice(0, 5))
    .catch([]),
});
export type PickedElement = z.infer<typeof pickedElement>;

const message = z.discriminatedUnion("type", [
  z.object({
    source: z.literal(PREVIEW_SOURCE),
    type: z.literal("location"),
    kind: z.enum(["load", "push", "replace", "pop"]),
    href: z.url().max(4_000),
  }),
  z.object({
    source: z.literal(PREVIEW_SOURCE),
    type: z.literal("console"),
    entries: z
      .array(z.object({ level: consoleLevel, text: clipped(4_100) }))
      .max(250),
  }),
  z.object({
    source: z.literal(PREVIEW_SOURCE),
    type: z.literal("picked"),
    element: pickedElement,
  }),
  z.object({
    source: z.literal(PREVIEW_SOURCE),
    type: z.literal("pick-cancelled"),
  }),
  z.object({
    source: z.literal(PREVIEW_SOURCE),
    type: z.literal("captured"),
    /** The page as a JPEG, or null when it couldn't be drawn. */
    image: z
      .string()
      .max(MAX_CAPTURE_CHARS)
      .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/)
      .nullable()
      .catch(null),
    title: clipped(200),
    text: clipped(4_000),
    /** Buttons, links and fields on the page, by name. */
    controls: z
      .array(clipped(100))
      .transform((names) => names.slice(0, 40))
      .catch([]),
  }),
  z.object({
    source: z.literal(PREVIEW_SOURCE),
    type: z.literal("acted"),
    index: z.number().int().nonnegative(),
    ok: z.boolean(),
    /** What was done, or why it couldn't be. */
    text: clipped(400),
  }),
]);
export type PreviewMessage = z.infer<typeof message>;

export const parsePreviewMessage = (data: unknown): PreviewMessage | null => {
  const parsed = message.safeParse(data);
  return parsed.success ? parsed.data : null;
};

/** A project path from whatever the framework reports, or null if it isn't one. */
export const projectFile = (file: string | null) => {
  if (!file) return null;
  const path = file
    .replace(/^(?:https?|file):\/\/[^/]*/, "")
    .replace(/[?#].*$/, "")
    .replace(/^\/home\/(?:project|[^/]+\/project)\//, "")
    .replace(/^\.?\//, "");
  const usable =
    /^[\w@.\-/()[\] ]+\.\w+$/.test(path) &&
    !path.includes("node_modules") &&
    !path.split("/").includes("..");
  return usable ? path : null;
};

/** The picked element as the snippet the agent gets. */
export const describePicked = (element: PickedElement) => {
  const file = projectFile(element.file);
  const lines = [
    `Element picked in the preview: <${element.tag}> on ${element.path}`,
    file && `Source file: ${file}${element.line ? `:${element.line}` : ""}`,
    element.components.length > 0 &&
      `Components, inner to outer: ${element.components.join(" < ")}`,
    `Selector: ${element.selector}`,
    element.text && `Text: ${element.text.replace(/\s+/g, " ")}`,
    "HTML:",
    element.html,
  ];
  return {
    fileName: `<${element.tag}>`,
    code: lines.filter(Boolean).join("\n"),
    fromLine: 1,
    toLine: 1,
  };
};
