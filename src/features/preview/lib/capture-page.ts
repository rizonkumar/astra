import { parsePreviewMessage } from "./preview-messages";
import { FLINT_SOURCE } from "./preview-script";

export interface CapturedPage {
  /** A JPEG data URL, or null when the page couldn't be drawn. */
  image: string | null;
  title: string;
  text: string;
  /** What it printed with console.error, uncaught errors and failed requests. */
  errors: string[];
}

const TIMEOUT_MS = 30_000;
const MAX_ERRORS = 20;

/**
 * Opens a page of the running app in a frame of its own, so nothing the user
 * has open moves, and has the script in it take a screenshot. Null when the
 * page never answered.
 */
export const capturePage = (
  url: string,
  { width, height }: { width: number; height: number },
  timeoutMs = TIMEOUT_MS,
) =>
  new Promise<CapturedPage | null>((resolve) => {
    const { origin } = new URL(url);
    const errors = new Set<string>();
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
      frame.remove();
      resolve(page);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow || event.origin !== origin) {
        return;
      }
      const message = parsePreviewMessage(event.data);
      if (message?.type === "location" && message.kind === "load") {
        // Also when the page reloads itself, e.g. once a dev server has
        // bundled its packages: only the last load counts.
        errors.clear();
        frame.contentWindow?.postMessage(
          { source: FLINT_SOURCE, type: "capture" },
          origin,
        );
      } else if (message?.type === "console") {
        for (const { level, text } of message.entries) {
          if (level === "error" && errors.size < MAX_ERRORS) errors.add(text);
        }
      } else if (message?.type === "captured") {
        const { image, title, text } = message;
        finish({ image, title, text, errors: [...errors] });
      }
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    window.addEventListener("message", onMessage);
    frame.src = url;
    document.body.append(frame);
  });
