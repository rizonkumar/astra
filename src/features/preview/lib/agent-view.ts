import type { ConvexReactClient } from "convex/react";

import { uploadBlob } from "@/features/conversations/lib/attachments";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { cutText } from "../../../../convex/lib/text";
import type { BranchRef } from "./branch-runner";
import type { BranchLayerRow } from "./branch-workspace";
import { capturePage, type CapturedPage } from "./capture-page";
import { resolveAddress } from "./preview-history";
import type { CommandResult, PreviewRuntime } from "./preview-runtime";
import { toPlainText } from "./terminal-text";

export type ViewResult = CommandResult & { imageId?: Id<"_storage"> };

/** A first start installs every package. */
const START_TIMEOUT_MS = 3 * 60_000;
/** Dev servers need a moment to notice files that just changed. */
const REBUILD_MS = 400;
const MAX_OUTPUT_CHARS = 3_000;
const MAX_TEXT_CHARS = 2_000;

const unavailable = (output: string): ViewResult => ({ exitCode: -1, output });

/** What the agent reads about a page, beside its screenshot. */
export const describePage = (
  { title, text, errors, controls, steps }: CapturedPage,
  redact: (text: string) => string,
) =>
  redact(
    [
      steps.length > 0 &&
        `Steps:\n${steps
          .map((step, index) =>
            step.ok
              ? `${index + 1}. ${step.text}`
              : `${index + 1}. Failed: ${step.text}. The steps after it were not done.`,
          )
          .join("\n")}\nWhat follows is the page after them.`,
      title && `Title: ${title}`,
      errors.length > 0
        ? `Errors in the console:\n${errors.map((error) => `- ${error}`).join("\n")}`
        : "No errors in the console.",
      text
        ? `Visible text:\n${cutText(text, 0, MAX_TEXT_CHARS)}`
        : "The page shows no text.",
      controls.length > 0 && `Controls on it: ${controls.join(", ")}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
  );

/** The address of main's or the branch's app, once it runs; else why not. */
const waitForApp = (runtime: PreviewRuntime, branchId?: string) => {
  const read = () => {
    const state = runtime.getSnapshot();
    const branch = branchId ? state.branchServers[branchId] : undefined;
    // Until the branch has a server, main's boot decides.
    const { status, previewUrl, error, issue } = branch ?? state;
    if (previewUrl && (branch || !branchId)) return { url: previewUrl };
    if (status !== "error") return null;
    // Installing failed on main, but the branch's own install comes next.
    if (branchId && !branch && state.canRunCommands) return null;
    return {
      problem: [error, cutText(issue?.output ?? "", -MAX_OUTPUT_CHARS)]
        .filter(Boolean)
        .join("\n"),
    };
  };
  return new Promise<{ url: string } | { problem: string }>((resolve) => {
    const settle = (result: { url: string } | { problem: string }) => {
      clearTimeout(timer);
      unsubscribe();
      resolve(result);
    };
    const check = () => {
      const result = read();
      if (result) settle(result);
    };
    const timer = setTimeout(
      () =>
        settle({
          problem: `The app didn't start in time.\n${cutText(toPlainText(runtime.output.text), -MAX_OUTPUT_CHARS)}`,
        }),
      START_TIMEOUT_MS,
    );
    const unsubscribe = runtime.subscribe(check);
    check();
  });
};

const uploadImage = async (
  convex: ConvexReactClient,
  projectId: Id<"projects">,
  image: string,
) => {
  const blob = await (await fetch(image)).blob();
  const uploadUrl = await convex.mutation(
    api.conversations.generateAttachmentUploadUrl,
    { projectId },
  );
  const storageId = await uploadBlob(
    uploadUrl,
    blob,
    "image/jpeg",
    () => undefined,
  );
  await convex.mutation(api.conversations.registerAttachment, {
    projectId,
    storageId,
  });
  return storageId;
};

/**
 * Opens a page of the app for the agent: starts the dev server when it may
 * and must, takes a screenshot and collects errors and text. The "exit code"
 * is the number of errors, or -1 when there was no page to look at.
 */
export const viewForAgent = async (
  convex: ConvexReactClient,
  runtime: PreviewRuntime,
  { projectId, branchId, view }: Doc<"commands">,
  loadBranch: () => Promise<{ ref: BranchRef; layer: BranchLayerRow[] }>,
): Promise<ViewResult> => {
  if (!view) return unavailable("There is no page to look at.");
  const running = () => {
    const state = runtime.getSnapshot();
    return branchId ? state.branchServers[branchId] : state.previewUrl;
  };
  if (!view.start && !running()) {
    return unavailable(
      "The preview isn't running, and the user approves commands themselves. Ask them to open the Preview, then look again.",
    );
  }

  const files = await convex.query(api.files.getFiles, { projectId });
  let release: (() => void) | undefined;
  try {
    if (branchId) {
      runtime.prepare(files);
      release = runtime.retainBranch(branchId);
      const { ref, layer } = await loadBranch();
      await runtime.serveBranch(ref, layer);
    } else {
      runtime.start(files);
    }
    const app = await waitForApp(runtime, branchId);
    if ("problem" in app) {
      return unavailable(
        runtime.redact(`The app isn't running.\n${app.problem}`),
      );
    }
    await runtime.whenSynced();
    await new Promise((resolve) => setTimeout(resolve, REBUILD_MS));

    const url = resolveAddress(view.path, app.url);
    if (!url) return unavailable("That isn't a page of this app.");
    const page = await capturePage(url, view);
    if (!page) {
      return unavailable("The page didn't load in time.");
    }
    const imageId = page.image
      ? await uploadImage(convex, projectId, page.image).catch((error) => {
          console.warn("[agent-view] couldn't save the screenshot", error);
          return undefined;
        })
      : undefined;
    return {
      exitCode:
        page.errors.length + page.steps.filter((step) => !step.ok).length,
      output: describePage(page, runtime.redact),
      imageId,
    };
  } finally {
    release?.();
  }
};
