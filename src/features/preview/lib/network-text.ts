import { cutText } from "../../../../convex/lib/text";
import type { NetworkRequest } from "../store/use-network-store";
import type { NetworkBody } from "./page-data";

/** Lines and characters of each body the agent gets. */
const MAX_AGENT_LINES = 40;
const MAX_AGENT_CHARS = 6_000;

export const headerOf = (headers: [string, string][], name: string) =>
  headers.find(([known]) => known.toLowerCase() === name)?.[1] ?? null;

const TYPES: [RegExp, string][] = [
  [/event-stream|ndjson|jsonl|json-seq/, "Stream"],
  [/json/, "JSON"],
  [/html/, "HTML"],
  [/css/, "CSS"],
  [/javascript|ecmascript/, "Script"],
  [/^image\//, "Image"],
  [/^font\/|font/, "Font"],
  [/^audio\//, "Audio"],
  [/^video\//, "Video"],
  [/xml/, "XML"],
  [/^text\//, "Text"],
  [/form/, "Form"],
];

/** "JSON", "Image": what came back, in a word; null when it isn't known. */
export const typeLabel = ({ responseHeaders, status }: NetworkRequest) => {
  if (status === null || status === 0) return null;
  const type = headerOf(responseHeaders, "content-type")?.toLowerCase();
  if (!type) return null;
  return TYPES.find(([pattern]) => pattern.test(type))?.[1] ?? "File";
};

/** "240 ms", "1.4 s", "2.1 min" */
export const formatDuration = (ms: number) => {
  if (ms < 1_000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1_000).toFixed(1)} s`;
  return `${(ms / 60_000).toFixed(1)} min`;
};

/** The address as the app would write it: a path for its own server. */
export const shortUrl = (url: string, appOrigin: string | null) => {
  const parsed = new URL(url);
  const path = `${parsed.pathname}${parsed.search}`;
  return parsed.origin === appOrigin ? path : `${parsed.host}${path}`;
};

export const statusLabel = ({ state, status, statusText }: NetworkRequest) => {
  if (state === "aborted") return "Stopped";
  if (state === "failed") return "Failed";
  if (status === null) return "Waiting";
  // The browser keeps what another site answers to itself.
  if (status === 0) return "Hidden";
  return statusText ? `${status} ${statusText}` : String(status);
};

export const filterRequests = (
  requests: NetworkRequest[],
  text: string,
  failedOnly: boolean,
  isFailed: (request: NetworkRequest) => boolean,
) => {
  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return requests.filter((request) => {
    if (failedOnly && !isFailed(request)) return false;
    const searched = [
      request.method,
      request.url,
      statusLabel(request),
      typeLabel(request),
    ]
      .join(" ")
      .toLowerCase();
    return words.every((word) => searched.includes(word));
  });
};

/** JSON set out over lines; any other text, also JSON that is cut, as it is. */
export const readableText = (text: string) => {
  if (!/^\s*[[{]/.test(text)) return { text, isJson: false };
  try {
    return { text: JSON.stringify(JSON.parse(text), null, 2), isJson: true };
  } catch {
    return { text, isJson: false };
  }
};

/** Why there is no text to show; null when there is. */
export const bodyNote = (body: NetworkBody, of: "request" | "response") => {
  switch (body.kind) {
    case "none":
      return of === "request" ? "No body was sent." : "The answer has no body.";
    case "binary":
      return "Not text, so it isn't shown.";
    case "stream":
      return of === "request"
        ? "Sent as a stream, which isn't copied."
        : "A stream. It goes straight to the app and isn't copied.";
    case "unread":
      return of === "request"
        ? "Not text, or still being read."
        : "The app hasn't read this body, so there is no copy of it.";
    case "opaque":
      return "The browser hides this answer from the page, as it was asked for with “no-cors”.";
    case "large":
      return "Too large to keep.";
    case "text":
      return body.text ? null : "Empty.";
    case "form":
      return body.fields.length > 0 ? null : "An empty form.";
  }
};

const quote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

/** Set by the browser or by curl itself. */
const OWN_HEADERS = /^(?:content-length|host|connection|accept-encoding)$/i;

/**
 * The request as a command. The app's own server is only known to this tab
 * by its long address, so it gets the one it has in the terminal. Hidden
 * values stay hidden.
 */
export const toCurl = (request: NetworkRequest, appOrigin: string | null) => {
  const { method, requestBody } = request;
  let { url } = request;
  if (appOrigin && new URL(url).origin === appOrigin) {
    const port = /--(\d+)--/.exec(new URL(appOrigin).host)?.[1];
    if (port) url = url.replace(appOrigin, `http://localhost:${port}`);
  }
  const hasBody = requestBody.kind === "text" || requestBody.kind === "form";
  const parts = [`curl ${quote(url)}`];
  if (method === "HEAD") parts.push("--head");
  else if (method !== (hasBody ? "POST" : "GET")) parts.push(`-X ${method}`);
  for (const [name, value] of request.requestHeaders) {
    // curl names the form's boundary itself.
    const isForm = requestBody.kind === "form" && /^content-type$/i.test(name);
    if (!OWN_HEADERS.test(name) && !isForm) {
      parts.push(`-H ${quote(`${name}: ${value}`)}`);
    }
  }
  if (requestBody.kind === "text") {
    parts.push(`--data-raw ${quote(requestBody.text)}`);
  } else if (requestBody.kind === "form") {
    for (const { name, value, file } of requestBody.fields) {
      parts.push(
        file
          ? `-F ${quote(`${name}=@${value}`)}`
          : `--form-string ${quote(`${name}=${value}`)}`,
      );
    }
  }
  return parts.join(" \\\n  ");
};

const agentBody = (
  label: string,
  body: NetworkBody,
  of: "request" | "response",
) => {
  if (body.kind === "none") return null;
  const note = bodyNote(body, of);
  if (note) return `${label}: ${note}`;
  let text = "";
  if (body.kind === "text") ({ text } = readableText(body.text));
  else if (body.kind === "form") {
    text = body.fields
      .map(({ name, value, file }) =>
        file ? `${name}: file "${value}"` : `${name}: ${value}`,
      )
      .join("\n");
  }
  const lines = cutText(text, 0, MAX_AGENT_CHARS)
    .split("\n")
    .slice(0, MAX_AGENT_LINES);
  const isCut = lines.join("\n").length < text.length;
  return `${label}:\n${lines.join("\n")}${isCut ? "\n…" : ""}`;
};

/** A failed request as text for the agent. */
export const describeRequest = (
  request: NetworkRequest,
  appOrigin: string | null,
) => {
  const { method, url, requestHeaders, responseHeaders, error } = request;
  const listed = (headers: [string, string][]) =>
    headers
      .slice(0, 12)
      .map(([name, value]) => `  ${name}: ${cutText(value, 0, 200)}`)
      .join("\n");
  return [
    `${method} ${shortUrl(url, appOrigin)} (${request.via === "xhr" ? "XMLHttpRequest" : "fetch"}, from the page in the preview)`,
    `Result: ${statusLabel(request)}${error ? `, ${error}` : ""}`,
    request.redirectedTo && `Redirected to: ${request.redirectedTo}`,
    requestHeaders.length > 0 && `Request headers:\n${listed(requestHeaders)}`,
    agentBody("Request body", request.requestBody, "request"),
    responseHeaders.length > 0 &&
      `Response headers:\n${listed(responseHeaders)}`,
    agentBody("Response body", request.responseBody, "response"),
  ]
    .filter(Boolean)
    .join("\n");
};
