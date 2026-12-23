import type { Doc } from "../../../../convex/_generated/dataModel";
import { parsePreviewMessage } from "./preview-messages";
import { FLINT_SOURCE } from "./preview-script";

type View = NonNullable<Doc<"commands">["view"]>;

/** What came of one step in the app. */
export interface StepResult {
  ok: boolean;
  text: string;
}

export interface CapturedPage {
  /** A JPEG data URL, or null when the page couldn't be drawn. */
  image: string | null;
  /** An error page, or a framework's error on top of the app. */
  broken: boolean;
  title: string;
  text: string;
  /** What it printed with console.error, uncaught errors and failed requests. */
  errors: string[];
  /** Buttons, links and fields on the page, by name. */
  controls: string[];
  /** The steps that ran; the last one failed when it stopped early. */
  steps: StepResult[];
}

const TIMEOUT_MS = 30_000;
/** What a step adds: each waits for the page to settle first. */
const STEP_TIMEOUT_MS = 9_000;
const MAX_ERRORS = 20;

/**
 * Opens a page of the running app in a frame of its own, so nothing the user
 * has open moves, has the script in it do the steps one by one and then take a
 * screenshot. A step that fails ends them. Null when the page never answered,
 * or once `signal` is aborted.
 */
export const capturePage = (
  url: string,
  {
    width,
    height,
    steps = [],
    signal,
  }: Pick<View, "width" | "height" | "steps"> & { signal?: AbortSignal },
  timeoutMs = TIMEOUT_MS + steps.length * STEP_TIMEOUT_MS,
) =>
  new Promise<CapturedPage | null>((resolve) => {
    if (signal?.aborted) return resolve(null);
    const { origin } = new URL(url);
    const errors = new Set<string>();
    const done: StepResult[] = [];
    let failed = false;
    const frame = document.createElement("iframe");
    frame.title = "Agent's view of the preview";
    frame.tabIndex = -1;
    frame.setAttribute("aria-hidden", "true");
    frame.inert = true;
    frame.allow = "cross-origin-isolated";
    frame.setAttribute(
      "sandbox",
      "allow-scripts allow-same-origin allow-forms",
    );
    // In the viewport and not hidden: browsers don't lay out or run
    // animations for a frame nobody could see.
    frame.style.cssText = `position:fixed;inset:0 auto auto 0;width:${width}px;height:${height}px;border:0;opacity:0.001;pointer-events:none;z-index:-1;color-scheme:light;`;

    const finish = (page: CapturedPage | null) => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      signal?.removeEventListener("abort", onAbort);
      frame.remove();
      resolve(page);
    };
    const onAbort = () => finish(null);
    /** Asks for the next step, or for the picture after the last one. */
    const goOn = () => {
      const index = done.length;
      const message =
        failed || index >= steps.length
          ? { type: "capture" }
          : { type: "act", index, step: steps[index] };
      frame.contentWindow?.postMessage(
        { source: FLINT_SOURCE, ...message },
        origin,
      );
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.origin !== origin) {
        return;
      }
      const message = parsePreviewMessage(event.data);
      if (message?.type === "location" && message.kind === "load") {
        // Also when the page reloads itself, e.g. once a dev server has
        // bundled its packages: only the last load counts, and what the old
        // page was asked for is asked again. Errors from steps are kept.
        if (done.length === 0) errors.clear();
        goOn();
      } else if (message?.type === "acted") {
        // Late, from before a reload.
        if (failed || message.index !== done.length) return;
        done.push({ ok: message.ok, text: message.text });
        failed = !message.ok;
        goOn();
      } else if (message?.type === "console") {
        for (const { level, text } of message.entries) {
          if (level === "error" && errors.size < MAX_ERRORS) errors.add(text);
        }
      } else if (message?.type === "captured") {
        const { image, broken, title, text, controls } = message;
        finish({
          image,
          broken,
          title,
          text,
          controls,
          errors: [...errors],
          steps: done,
        });
      }
    };
    const timer = setTimeout(() => {
      if (done.length === 0) return finish(null);
      const reason = "the page stopped answering; it may have left the app";
      finish({
        image: null,
        broken: false,
        title: "",
        text: "",
        controls: [],
        errors: [...errors],
        steps: [...done, { ok: false, text: reason }],
      });
    }, timeoutMs);
    window.addEventListener("message", onMessage);
    signal?.addEventListener("abort", onAbort);
    frame.src = url;
    document.body.append(frame);
  });
