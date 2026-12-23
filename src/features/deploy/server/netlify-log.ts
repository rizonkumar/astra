/**
 * Netlify has no REST endpoint for build logs. It replays them over a
 * WebSocket, as its guide and CLI use it: connect, send the site, the deploy
 * and the token, then read one JSON message per line.
 * https://developers.netlify.com/guides/deploy-zip-file-to-production-website/
 */

import "server-only";

export const NETLIFY_LOG_URL =
  "wss://socketeer.services.netlify.com/build/logs";

/** Lines kept while reading; the error is near the end. */
const MAX_LINES = 5_000;
const MAX_CHARS = 2_000_000;

export type OpenSocket = (url: string) => WebSocket;

interface LogMessage {
  message?: unknown;
  log?: unknown;
  type?: unknown;
  section?: unknown;
}

const parse = (data: unknown): LogMessage | null => {
  if (typeof data !== "string") return null;
  try {
    const value: unknown = JSON.parse(data);
    return typeof value === "object" && value !== null ? value : null;
  } catch {
    return null;
  }
};

/** Built into Node 22 and later. */
const openSocket: OpenSocket = (url) => {
  if (typeof WebSocket === "undefined") {
    throw new Error("Reading Netlify logs needs Node 22 or later");
  }
  return new WebSocket(url);
};

/**
 * The log of a finished deploy. Ends at the build's report, when the server
 * closes, or once no more lines come; throws when it can't be read at all.
 */
export const getNetlifyLog = (
  {
    token,
    siteId,
    deployId,
  }: { token: string; siteId: string; deployId: string },
  {
    open = openSocket,
    timeoutMs = 12_000,
    idleMs = 2_500,
    lastMs = 500,
  }: {
    open?: OpenSocket;
    timeoutMs?: number;
    idleMs?: number;
    /** How long lines may still follow the build's report. */
    lastMs?: number;
  } = {},
) =>
  new Promise<string>((resolve, reject) => {
    const socket = open(NETLIFY_LOG_URL);
    const lines: string[] = [];
    let chars = 0;
    let opened = false;
    let reported = false;
    let idle: ReturnType<typeof setTimeout> | undefined;

    const finish = (error?: Error) => {
      clearTimeout(timer);
      clearTimeout(idle);
      socket.close();
      // Later calls do nothing: a promise settles once.
      if (error && lines.length === 0) reject(error);
      else resolve(lines.join("\n"));
    };
    const timer = setTimeout(
      () =>
        finish(opened ? undefined : new Error("Netlify's log didn't answer")),
      timeoutMs,
    );

    socket.addEventListener("open", () => {
      opened = true;
      socket.send(
        JSON.stringify({
          deploy_id: deployId,
          site_id: siteId,
          access_token: token,
        }),
      );
    });
    socket.addEventListener("message", (event) => {
      const message = parse(event.data);
      if (!message) return;
      const text = message.message ?? message.log;
      if (typeof text === "string" && text) {
        lines.push(text);
        chars += text.length;
        while (
          lines.length > 1 &&
          (lines.length > MAX_LINES || chars > MAX_CHARS)
        ) {
          chars -= lines.shift()!.length;
        }
      }
      reported ||= message.type === "report" && message.section === "building";
      clearTimeout(idle);
      idle = setTimeout(() => finish(), reported ? lastMs : idleMs);
    });
    socket.addEventListener("close", () =>
      finish(opened ? undefined : new Error("Netlify's log closed")),
    );
    socket.addEventListener("error", () =>
      finish(new Error("Couldn't reach Netlify's log")),
    );
  });
