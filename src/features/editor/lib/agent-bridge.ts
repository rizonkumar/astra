/**
 * Editor → agent panel hand-off. The editor calls `askAgent` on a selection
 * and the IDE layout reveals the agent panel. Because the composer may only
 * mount after that reveal, requests are also queued here and consumed by the
 * composer on mount (`takePendingAgentRequest`).
 */
export const ASK_AGENT_EVENT = "flint:ask-agent";

export interface AskAgentDetail {
  fileName: string;
  code: string;
  fromLine: number;
  toLine: number;
}

type PendingRequest = {
  focus: true;
  snippet?: AskAgentDetail;
  /** Snippets after that one; the composer takes them one at a time. */
  more?: AskAgentDetail[];
  /** Text to put in an empty composer, e.g. "Fix this error". */
  prefill?: string;
};

let pending: PendingRequest | null = null;

/** Asks the composer to take focus (and optionally prefill a snippet). */
export const requestAgentFocus = (snippet?: AskAgentDetail) => {
  pending = {
    focus: true,
    snippet: snippet ?? pending?.snippet,
    more: pending?.more,
    prefill: pending?.prefill,
  };
};

/**
 * Focuses the composer: one that mounts later takes the queued request, one
 * already on screen hears the event (once the panel has been revealed).
 */
export const focusAgent = () => {
  requestAgentFocus();
  requestAnimationFrame(() =>
    window.dispatchEvent(new CustomEvent(ASK_AGENT_EVENT, { detail: null })),
  );
};

export const takePendingAgentRequest = () => {
  const request = pending;
  const [next, ...more] = request?.more ?? [];
  pending = next ? { focus: true, snippet: next, more } : null;
  // The composer listens by then, also when this was its mount.
  if (next) {
    setTimeout(() =>
      window.dispatchEvent(new CustomEvent(ASK_AGENT_EVENT, { detail: null })),
    );
  }
  return request;
};

/** Attaches a snippet, with what to ask about it when `prefill` is given. */
export const askAgent = (detail: AskAgentDetail, prefill?: string) => {
  requestAgentFocus(detail);
  if (pending && prefill) pending.prefill = prefill;
  window.dispatchEvent(
    new CustomEvent<AskAgentDetail>(ASK_AGENT_EVENT, { detail }),
  );
};

/** Attaches several snippets at once, e.g. the files picked in the explorer. */
export const askAgentAbout = (details: AskAgentDetail[]) => {
  const [first, ...more] = details;
  if (!first) return;
  requestAgentFocus(first);
  if (pending) pending.more = more;
  window.dispatchEvent(
    new CustomEvent<AskAgentDetail>(ASK_AGENT_EVENT, { detail: first }),
  );
};

/**
 * Puts `text` in the composer if it is empty and focuses it (e.g. the Agent
 * layout's "Plan new idea" chip). A composer mounted later picks it up too.
 */
export const prefillAgent = (text: string) => {
  pending = { focus: true, prefill: text };
  window.dispatchEvent(new CustomEvent(ASK_AGENT_EVENT, { detail: null }));
};

/** Lines of failure output sent along; the end usually holds the error. */
export const MAX_FIX_LINES = 120;

/** The end of a failure's output as a snippet labelled with `title`. */
export const failureSnippet = (
  title: string,
  output: string,
): AskAgentDetail => {
  const lines = output.trimEnd().split("\n").slice(-MAX_FIX_LINES);
  return {
    fileName: title,
    code: lines.join("\n"),
    // Not lines of a file.
    fromLine: 0,
    toLine: 0,
  };
};

/**
 * "Fix with agent": opens the agent with the failure attached as a snippet
 * (labelled with `title`, e.g. "$ npm run build") and a prefilled request.
 */
export const askAgentToFix = ({
  title,
  output,
  request = `Fix this error (${title}). Find the cause, change the code, then run the failing command again to check it passes.`,
}: {
  title: string;
  output: string;
  /** What to ask, when it isn't a command that failed. */
  request?: string;
}) => {
  askAgent(failureSnippet(title, output), request);
};

export const onAskAgent = (listener: (detail: AskAgentDetail) => void) => {
  const handler = (event: Event) =>
    listener((event as CustomEvent<AskAgentDetail>).detail);
  window.addEventListener(ASK_AGENT_EVENT, handler);
  return () => window.removeEventListener(ASK_AGENT_EVENT, handler);
};

/** Formats a selection as a fenced snippet the agent can reference. */
export const formatSnippet = ({
  fileName,
  code,
  fromLine,
  toLine,
}: AskAgentDetail) => {
  const range = fromLine === toLine ? `L${fromLine}` : `L${fromLine}-${toLine}`;
  return `${fileName} (${range}):\n\`\`\`\n${code}\n\`\`\`\n\n`;
};

const STOP_RUN_EVENT = "flint:stop-run";

/** "Stop run" picked in the command palette; the composer on screen stops. */
export const requestStopRun = () =>
  window.dispatchEvent(new Event(STOP_RUN_EVENT));

export const onStopRun = (listener: () => void) => {
  window.addEventListener(STOP_RUN_EVENT, listener);
  return () => window.removeEventListener(STOP_RUN_EVENT, listener);
};
