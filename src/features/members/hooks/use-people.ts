import { useQuery } from "convex/react";
import { useMemo } from "react";

import { useConversation } from "@/features/conversations/hooks/use-conversations";
import type { Message } from "@/features/conversations/types";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";

/** Everyone in a project, by the user ids its messages and threads carry. */
export const usePeople = (projectId: Id<"projects"> | null) => {
  const people = useQuery(api.members.list, projectId ? { projectId } : "skip");

  return useMemo(() => {
    const names = new Map(
      people?.members.map(({ userId, name }) => [userId, name]),
    );
    if (people) {
      names.set(people.owner.userId, people.owner.name ?? "The owner");
    }
    /** Who wrote a message or started its run; null when it was the reader. */
    const authorOf = (message: Pick<Message, "userId">) => {
      if (!people) return null;
      // Messages from before projects had members are the owner's.
      const author = message.userId ?? people.owner.userId;
      if (author === people.userId) return null;
      return names.get(author) ?? "Someone who left";
    };
    /** "You", their name, or null for a change with no one on record. */
    const nameOf = (userId: string | null) => {
      if (!people) return null;
      // From before names were kept: in a project of one it was them.
      const known =
        userId ?? (people.members.length === 0 ? people.owner.userId : null);
      if (known === null) return null;
      if (known === people.userId) return "You";
      return names.get(known) ?? "Someone who left";
    };
    return { people, authorOf, nameOf, userId: people?.userId ?? null };
  }, [people]);
};

/** Whether the reader may rename, pin, archive or delete a thread. */
export const useCanManageThread = (
  projectId: Id<"projects">,
  threadId: Id<"conversations"> | null,
) => {
  const { people, userId } = usePeople(projectId);
  const thread = useConversation(threadId);
  if (!people || !thread) return false;
  if (people.role === "owner") return true;
  return people.role === "editor" && thread.ownerId === userId;
};
