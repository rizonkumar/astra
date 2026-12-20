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

type PendingRequest = { focus: true; snippet?: AskAgentDetail };

let pending: PendingRequest | null = null;

/** Asks the composer to take focus (and optionally prefill a snippet). */
export const requestAgentFocus = (snippet?: AskAgentDetail) => {
  pending = { focus: true, snippet: snippet ?? pending?.snippet };
};

export const takePendingAgentRequest = () => {
  const request = pending;
  pending = null;
  return request;
};

export const askAgent = (detail: AskAgentDetail) => {
  requestAgentFocus(detail);
  window.dispatchEvent(
    new CustomEvent<AskAgentDetail>(ASK_AGENT_EVENT, { detail }),
  );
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
