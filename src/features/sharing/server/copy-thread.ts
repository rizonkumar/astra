import "server-only";

import type { FunctionReturnType } from "convex/server";

import { savedReplyText } from "@/features/conversations/lib/reply-text";
import { convex, getInternalKey } from "@/lib/convex-server";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { createRedactor, type KnownSecrets, type Redact } from "../lib/redact";
import type { CopiedThread, CopiedTurn } from "../lib/thread-markdown";
import { outcomeOf, type SourceMessage } from "../lib/thread-snapshot";
import {
  loadPersonSecrets,
  loadThreadSecrets,
  type SourceArgs,
} from "./publish-thread";

const readMessages = async (args: SourceArgs) => {
  const messages: SourceMessage[] = [];
  let after: number | null = 0;
  while (after !== null) {
    const page: FunctionReturnType<typeof api.threadSharing.readableMessages> =
      await convex.query(api.threadSharing.readableMessages, {
        ...args,
        after,
      });
    messages.push(...page.messages);
    after = page.next;
  }
  return messages;
};

/** A proposed plan is what a reply in Plan mode says. */
const planText = ({
  title,
  summary,
  steps,
}: NonNullable<SourceMessage["proposal"]>) =>
  [
    `**${title}**`,
    summary,
    steps
      .map(
        (step, index) =>
          `${index + 1}. ${step.title}${step.detail ? `: ${step.detail}` : ""}`,
      )
      .join("\n"),
  ]
    .filter(Boolean)
    .join("\n\n");

const textOf = (message: SourceMessage) => {
  if (message.role === "user") return message.content;
  return [
    savedReplyText(message),
    message.proposal && planText(message.proposal),
  ]
    .filter(Boolean)
    .join("\n\n");
};

/** Put together field by field: no tool, its input or output gets in. */
const toTurn = (
  message: SourceMessage,
  author: string | null,
  redact: Redact,
): CopiedTurn | null => {
  const isPrompt = message.role === "user";
  const outcome = isPrompt
    ? "completed"
    : message.status === "processing"
      ? "running"
      : outcomeOf(message);
  const turn: CopiedTurn = {
    role: message.role,
    at: message.at,
    author,
    text: redact(textOf(message)),
    attachments: isPrompt ? message.attachments : 0,
    outcome,
    ...(outcome === "failed" &&
      message.error && { error: redact(message.error) }),
  };
  const isEmpty =
    !turn.text.trim() && turn.attachments === 0 && outcome === "completed";
  return isEmpty ? null : turn;
};

/**
 * The whole thread as text, for anyone who may open it. The project's own
 * secrets are looked up, and taken out, for its owner only: if others could
 * see which text is one of them, they could guess them bit by bit. For them
 * their own keys and everything that looks like a credential is taken out.
 */
export const copyThread = async (
  userId: string,
  conversationId: Id<"conversations">,
): Promise<CopiedThread> => {
  const args = { internalKey: getInternalKey(), userId, conversationId };
  const { title, ownerId, people } = await convex.query(
    api.threadSharing.readable,
    args,
  );
  const messages = await readMessages(args);
  const authors = messages.flatMap((message) => message.userId ?? []);
  const secrets: KnownSecrets =
    userId === ownerId
      ? // Names stay: they are over the messages too.
        { ...(await loadThreadSecrets(args, authors)), names: [] }
      : { variables: [], values: await loadPersonSecrets(userId) };
  const redact = createRedactor(secrets);

  const names = new Map(people.map((person) => [person.userId, person.name]));
  const authorOf = (message: SourceMessage) => {
    if (message.role !== "user") return null;
    // Messages from before projects had members are the owner's.
    const author = message.userId ?? ownerId;
    if (author === userId) return null;
    if (names.has(author)) return names.get(author) ?? "The owner";
    return "Someone who left";
  };
  return {
    title: redact(title),
    turns: messages.flatMap(
      (message) => toTurn(message, authorOf(message), redact) ?? [],
    ),
  };
};
