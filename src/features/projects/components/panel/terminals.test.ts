import { describe, expect, it } from "vitest";

import { closeTerminal } from "./terminals";

const sessions = [1, 2, 3].map((id) => ({ id, exited: false }));

describe("closeTerminal", () => {
  it("activates the last remaining terminal when the active one closes", () => {
    const next = closeTerminal({ sessions, activeSession: 3 }, 3);
    expect(next.sessions.map((s) => s.id)).toEqual([1, 2]);
    expect(next.activeSession).toBe(2);
  });

  it("keeps the active terminal when another one closes", () => {
    expect(closeTerminal({ sessions, activeSession: 3 }, 1).activeSession).toBe(
      3,
    );
  });

  it("has no active terminal once the last one closes", () => {
    const next = closeTerminal(
      { sessions: [sessions[0]], activeSession: 1 },
      1,
    );
    expect(next).toEqual({ sessions: [], activeSession: null });
  });
});
