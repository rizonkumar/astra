import { describe, expect, it } from "vitest";

import {
  FIRST_CONNECT_GRACE_MS,
  RECONNECT_GRACE_MS,
  connectionMessage,
  connectionNotice,
} from "./connection-status";

const base = {
  online: true,
  connected: true,
  hasEverConnected: true,
  downForMs: 0,
};

describe("connectionNotice", () => {
  it("says nothing while connected", () => {
    expect(connectionNotice(base)).toBeNull();
  });

  it("says offline as soon as the browser is offline, socket or not", () => {
    expect(connectionNotice({ ...base, online: false })).toBe("offline");
    expect(connectionNotice({ ...base, online: false, connected: false })).toBe(
      "offline",
    );
  });

  it("waits out a short drop before saying it is reconnecting", () => {
    const dropped = { ...base, connected: false };
    expect(
      connectionNotice({ ...dropped, downForMs: RECONNECT_GRACE_MS - 1 }),
    ).toBeNull();
    expect(
      connectionNotice({ ...dropped, downForMs: RECONNECT_GRACE_MS }),
    ).toBe("reconnecting");
  });

  it("gives the first connection longer before calling the server unreachable", () => {
    const first = { ...base, connected: false, hasEverConnected: false };
    expect(
      connectionNotice({ ...first, downForMs: RECONNECT_GRACE_MS }),
    ).toBeNull();
    expect(
      connectionNotice({ ...first, downForMs: FIRST_CONNECT_GRACE_MS }),
    ).toBe("unreachable");
  });
});

describe("connectionMessage", () => {
  it("says what happened and that edits are kept", () => {
    expect(connectionMessage("offline")).toBe(
      "You're offline. Edits save when you reconnect.",
    );
    expect(connectionMessage("reconnecting")).toMatch(/^Reconnecting/);
    expect(connectionMessage("unreachable")).toMatch(/Still trying/);
  });

  it("never apologises or exclaims", () => {
    for (const notice of ["offline", "reconnecting", "unreachable"] as const) {
      expect(connectionMessage(notice)).not.toMatch(/!|sorry/i);
    }
  });
});
