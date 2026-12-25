import { create } from "zustand";

import type { NetworkBody, NetworkUpdate } from "../lib/page-data";
import {
  hideInBody,
  hideInHeader,
  hideInUrl,
  isSecretName,
  HIDDEN,
} from "../lib/secret-values";

export interface NetworkRequest {
  /** The page's own number for it. */
  id: number;
  via: "fetch" | "xhr";
  method: string;
  url: string;
  /**
   * `open`: it was answered, but not all of the answer is there yet.
   * `aborted`: the app stopped it.
   */
  state: "pending" | "open" | "done" | "failed" | "aborted";
  /** Null until it is answered; 0 when the browser hides it. */
  status: number | null;
  statusText: string;
  requestHeaders: [string, string][];
  requestBody: NetworkBody;
  responseHeaders: [string, string][];
  responseBody: NetworkBody;
  redirectedTo: string | null;
  durationMs: number | null;
  /** Bytes, when known. */
  size: number | null;
  error: string | null;
}

/** Older requests are dropped, and their bodies before that. */
export const MAX_REQUESTS = 300;
export const MAX_KEPT_CHARS = 8_000_000;

const NONE: NetworkBody = { kind: "none" };

/** Secrets are taken out before anything is kept. */
const safeBody = (body: NetworkBody): NetworkBody => {
  if (body.kind === "text") return { ...body, text: hideInBody(body.text) };
  if (body.kind !== "form") return body;
  return {
    kind: "form",
    fields: body.fields.map((field) =>
      isSecretName(field.name) ? { ...field, value: HIDDEN } : field,
    ),
  };
};

const byteLength = (body: NetworkBody) =>
  body.kind === "text" && !body.truncated
    ? new TextEncoder().encode(body.text).length
    : null;

const updated = (
  request: NetworkRequest,
  update: Exclude<NetworkUpdate, { phase: "start" }>,
): NetworkRequest => {
  switch (update.phase) {
    case "sent":
      return { ...request, requestBody: safeBody(update.body) };
    case "response":
      return {
        ...request,
        state: "open",
        status: update.status,
        statusText: update.statusText,
        responseHeaders: update.headers.map(hideInHeader),
        responseBody: safeBody(update.body),
        redirectedTo: update.redirectedTo && hideInUrl(update.redirectedTo),
      };
    case "body":
      return {
        ...request,
        responseBody: safeBody(update.body),
        size: request.size ?? byteLength(update.body),
      };
    case "end":
      return {
        ...request,
        state: "done",
        durationMs: update.durationMs,
        size: update.size ?? request.size,
      };
    case "failed":
      return {
        ...request,
        state: update.aborted ? "aborted" : "failed",
        durationMs: update.durationMs,
        error: update.error || null,
      };
  }
};

const charsOf = (body: NetworkBody) =>
  body.kind === "text" ? body.text.length : 0;

/** Lets go of the oldest bodies once all of them together are too much. */
const withinBudget = (requests: NetworkRequest[]) => {
  let left = MAX_KEPT_CHARS;
  for (let index = requests.length - 1; index >= 0; index--) {
    const { requestBody, responseBody } = requests[index];
    left -= charsOf(requestBody) + charsOf(responseBody);
    if (left >= 0) continue;
    return requests.map((request, at) =>
      at > index
        ? request
        : {
            ...request,
            requestBody: dropped(request.requestBody),
            responseBody: dropped(request.responseBody),
          },
    );
  }
  return requests;
};
const dropped = (body: NetworkBody): NetworkBody =>
  body.kind === "text" ? { kind: "large" } : body;

export const applyUpdates = (
  requests: NetworkRequest[],
  updates: NetworkUpdate[],
) => {
  const next = new Map(requests.map((request) => [request.id, request]));
  for (const update of updates) {
    if (update.phase === "start") {
      next.set(update.id, {
        id: update.id,
        via: update.via,
        method: update.method,
        url: hideInUrl(update.url),
        state: "pending",
        status: null,
        statusText: "",
        requestHeaders: update.headers.map(hideInHeader),
        requestBody: safeBody(update.body),
        responseHeaders: [],
        responseBody: NONE,
        redirectedTo: null,
        durationMs: null,
        size: null,
        error: null,
      });
      continue;
    }
    // Cleared or dropped in the meantime.
    const request = next.get(update.id);
    if (request) next.set(update.id, updated(request, update));
  }
  return withinBudget([...next.values()].slice(-MAX_REQUESTS));
};

export const isFailedRequest = ({ state, status }: NetworkRequest) =>
  state === "failed" || (status !== null && status >= 400);

interface NetworkStore {
  requests: NetworkRequest[];
  /** Requests a very busy page made that aren't listed. */
  skipped: number;
  /** Where the app itself is served; its own requests show as a path. */
  appOrigin: string | null;
  /** The app opened a page, whose requests start a new list. */
  openPage: (appOrigin: string) => void;
  apply: (updates: NetworkUpdate[], skipped: number) => void;
  clear: () => void;
}

/** What the previewed page asked for. One preview runs per page, so one list. */
export const useNetworkStore = create<NetworkStore>((set) => ({
  requests: [],
  skipped: 0,
  appOrigin: null,
  openPage: (appOrigin) => set({ requests: [], skipped: 0, appOrigin }),
  apply: (updates, skipped) =>
    set((state) => ({
      requests: applyUpdates(state.requests, updates),
      skipped: state.skipped + skipped,
    })),
  clear: () => set({ requests: [], skipped: 0 }),
}));

/** Failed requests, for the tab's badge. */
export const useFailedRequestCount = () =>
  useNetworkStore((store) => store.requests.filter(isFailedRequest).length);
