/** What the connection banner says, or null when there is nothing to say. */
export type ConnectionNotice = "offline" | "reconnecting" | "unreachable";

/** A dropped socket that comes back within this long is not worth a banner. */
export const RECONNECT_GRACE_MS = 3_000;
/** How long the first connection may take before we say it's slow. */
export const FIRST_CONNECT_GRACE_MS = 10_000;

export interface ConnectionSnapshot {
  /** `navigator.onLine`. */
  online: boolean;
  /** Whether the Convex WebSocket is open right now. */
  connected: boolean;
  /** Whether it was ever open in this tab. */
  hasEverConnected: boolean;
  /** How long it has been closed (or, before the first connect, how long we've waited). */
  downForMs: number;
}

export const connectionNotice = ({
  online,
  connected,
  hasEverConnected,
  downForMs,
}: ConnectionSnapshot): ConnectionNotice | null => {
  if (!online) return "offline";
  if (connected) return null;
  if (hasEverConnected) {
    return downForMs >= RECONNECT_GRACE_MS ? "reconnecting" : null;
  }
  return downForMs >= FIRST_CONNECT_GRACE_MS ? "unreachable" : null;
};

const changes = (count: number) =>
  count === 1 ? "1 change" : `${count} changes`;

/** The banner's one line. Pending changes are queued by the client and sent on reconnect. */
export const connectionMessage = (
  notice: ConnectionNotice,
  pendingChanges: number,
): string => {
  const waiting =
    pendingChanges > 0
      ? ` ${changes(pendingChanges)} will save when you reconnect.`
      : "";
  switch (notice) {
    case "offline":
      return `You're offline.${waiting || " Edits save when you reconnect."}`;
    case "reconnecting":
      return `Reconnecting to Flint…${waiting}`;
    case "unreachable":
      return "Can't reach Flint's server. Still trying.";
  }
};
