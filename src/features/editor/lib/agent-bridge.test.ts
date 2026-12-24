import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  askAgent,
  askAgentAbout,
  onAskAgent,
  takePendingAgentRequest,
  type AskAgentDetail,
} from "./agent-bridge";

const snippet = (fileName: string): AskAgentDetail => ({
  fileName,
  code: "",
  fromLine: 1,
  toLine: 1,
});

describe("askAgentAbout", () => {
  const taken: (string | undefined)[] = [];
  /** What the composer does on mount and on each event. */
  const consume = () => {
    const request = takePendingAgentRequest();
    if (request) taken.push(request.snippet?.fileName);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", new EventTarget());
    taken.length = 0;
  });
  afterEach(() => {
    vi.runAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("hands every snippet to a composer on screen, in order, once", () => {
    const stop = onAskAgent(consume);
    askAgentAbout(["a", "b", "c"].map(snippet));
    vi.runAllTimers();
    expect(taken).toEqual(["a", "b", "c"]);
    askAgent(snippet("d"));
    vi.runAllTimers();
    expect(taken).toEqual(["a", "b", "c", "d"]);
    stop();
  });

  it("keeps them for a composer that mounts later", () => {
    askAgentAbout(["a", "b"].map(snippet));
    vi.runAllTimers();
    expect(taken).toEqual([]);
    consume();
    const stop = onAskAgent(consume);
    vi.runAllTimers();
    expect(taken).toEqual(["a", "b"]);
    stop();
  });
});
