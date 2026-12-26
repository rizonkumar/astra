import { z } from "zod";

import { pageElement } from "@/features/visual-edit/lib/page-element";
import { STYLE_PROPERTIES } from "@/features/visual-edit/lib/types";

import { cutText } from "../../../../convex/lib/text";
import { networkUpdate, storageChange, storedAreas } from "./page-data";
import { PREVIEW_SOURCE } from "./preview-script";

/**
 * What the script in the previewed app may send. The app is untrusted code and
 * could forge any of it, so everything is checked and clipped here.
 */
const clipped = (max: number) =>
  z.string().transform((text) => cutText(text, 0, max));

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

const pageIssue = z.object({
  kind: z.enum(["accessibility", "speed"]),
  rule: clipped(60),
  severity: z.enum(["error", "warning"]),
  title: clipped(200),
  detail: clipped(400),
  /** The rule's documentation. */
  url: z
    .string()
    .max(300)
    .regex(/^https:\/\/dequeuniversity\.com\//)
    .nullable()
    .catch(null),
  /** How many elements have it; `nodes` lists the first few. */
  count: z.number().int().positive(),
  nodes: z
    .array(
      z.object({
        selector: clipped(400),
        html: clipped(400),
        note: clipped(400),
        file: clipped(400).nullable().catch(null),
        line: z.number().int().positive().nullable().catch(null),
      }),
    )
    .max(20),
});
export type PageIssue = z.infer<typeof pageIssue>;

const pageMetrics = z.object({
  /** When the largest content showed, on the development server. */
  largestPaintMs: z.number().nonnegative().nullable().catch(null),
  layoutShift: z.number().nonnegative().nullable().catch(null),
  elements: z.number().int().nonnegative(),
});
export type PageMetrics = z.infer<typeof pageMetrics>;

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
    type: z.literal("network"),
    updates: z.array(networkUpdate).max(500),
    /** Requests of a busy page that were left out. */
    skipped: z.number().int().nonnegative(),
  }),
  z.object({
    source: z.literal(PREVIEW_SOURCE),
    type: z.literal("storage"),
    areas: storedAreas,
  }),
  z.object({
    source: z.literal(PREVIEW_SOURCE),
    type: z.literal("storage-changed"),
    id: z.number().int(),
    /** What was there before, to put it back. */
    before: z.array(storageChange).max(50_000),
    failed: clipped(400).nullable(),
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
    /** An error page, or a framework's error on top of the app. */
    broken: z.boolean().catch(false),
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
  z.object({
    source: z.literal(PREVIEW_SOURCE),
    type: z.literal("checked"),
    id: z.number().int(),
    path: clipped(300),
    issues: z.array(pageIssue).max(200),
    metrics: pageMetrics,
    /** Parts that couldn't run on this page. */
    failed: z.array(z.enum(["accessibility", "speed"])).max(2),
  }),
  z.object({
    source: z.literal(PREVIEW_SOURCE),
    type: z.literal("edit-selected"),
    /** `refresh`: the same element, looked up again. */
    why: z.enum(["click", "restore", "refresh"]),
    element: pageElement,
  }),
  /** Another element was clicked while this one has unsaved changes. */
  z.object({
    source: z.literal(PREVIEW_SOURCE),
    type: z.literal("edit-switch"),
  }),
  z.object({
    source: z.literal(PREVIEW_SOURCE),
    type: z.literal("edit-gone"),
  }),
  z.object({
    source: z.literal(PREVIEW_SOURCE),
    type: z.literal("edit-key"),
    action: z.enum(["leave", "undo", "redo", "save", "parent"]),
  }),
  z.object({
    source: z.literal(PREVIEW_SOURCE),
    type: z.literal("edit-settled"),
    /** Saved, but the page still doesn't look that way. */
    missing: z.array(z.enum(STYLE_PROPERTIES)).max(STYLE_PROPERTIES.length),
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

/** A problem from the page check as text for the agent. */
export const describeIssue = (issue: PageIssue, path: string) =>
  [
    `${issue.title} (${issue.kind} check "${issue.rule}" on ${path})`,
    issue.detail,
    issue.count > issue.nodes.length &&
      `${issue.count} elements have it; the first ${issue.nodes.length}:`,
    ...issue.nodes.map((node) => {
      const file = projectFile(node.file);
      return [
        `- ${node.selector}`,
        file && `  Source file: ${file}${node.line ? `:${node.line}` : ""}`,
        `  HTML: ${node.html}`,
        node.note && `  ${node.note}`,
      ]
        .filter(Boolean)
        .join("\n");
    }),
  ]
    .filter(Boolean)
    .join("\n");
