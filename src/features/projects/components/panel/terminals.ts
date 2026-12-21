export interface Session {
  id: number;
  exited: boolean;
}

export interface Terminals {
  sessions: Session[];
  activeSession: number | null;
}

/** Removes a terminal; closing the active one activates the last remaining. */
export const closeTerminal = (
  { sessions, activeSession }: Terminals,
  id: number,
): Terminals => {
  const next = sessions.filter((session) => session.id !== id);
  return {
    sessions: next,
    activeSession:
      id === activeSession ? (next.at(-1)?.id ?? null) : activeSession,
  };
};
