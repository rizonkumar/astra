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
  it("counts the changes waiting to save", () => {
    expect(connectionMessage("offline", 0)).toBe(
      "You're offline. Edits save when you reconnect.",
    );
    expect(connectionMessage("offline", 1)).toBe(
      "You're offline. 1 change will save when you reconnect.",
    );
    expect(connectionMessage("reconnecting", 3)).toBe(
      "Reconnecting to Flint… 3 changes will save when you reconnect.",
    );
    expect(connectionMessage("reconnecting", 0)).toBe("Reconnecting to Flint…");
  });

  it("never apologises or exclaims", () => {
    for (const notice of ["offline", "reconnecting", "unreachable"] as const) {
      expect(connectionMessage(notice, 2)).not.toMatch(/!|sorry/i);
    }
  });
});
