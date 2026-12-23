import type { Doc, Id } from "../../../convex/_generated/dataModel";

export type Message = Doc<"messages">;

/** "ask" answers with read-only tools; "plan" proposes a plan to build; "agent" may change files. */
export type AgentMode = NonNullable<Message["mode"]>;

export type PlanStep = NonNullable<Message["plan"]>[number];

export type ToolActivityItem = NonNullable<Message["toolActivity"]>[number];

/** Files and editor selections attached to a message in the composer. */
export type MessageContext = NonNullable<Message["context"]>;

export type ContextSnippet = MessageContext["snippets"][number];

/** An image pasted, dropped or picked in the composer. */
export type MessageAttachment = NonNullable<Message["attachments"]>[number];

/** What the composer hands to `onSubmit` for one message. */
export interface ComposerSubmission {
  text: string;
  mode: AgentMode;
  context?: MessageContext;
  attachments?: MessageAttachment[];
}

export const AGENT_MODES: { value: AgentMode; label: string; hint: string }[] =
  [
    { value: "agent", label: "Agent", hint: "Plans and edits files" },
    { value: "ask", label: "Ask", hint: "Answers only, no edits" },
    { value: "plan", label: "Plan", hint: "Reads the code, proposes a plan" },
  ];

/** A row in a thread list (see `conversations.listByProject`). */
export interface ThreadSummary {
  _id: Id<"conversations">;
  projectId: Id<"projects">;
  title: string;
  createdAt: number;
  updatedAt: number;
  /** The start of it, to tell threads with the same title apart. */
  latestPrompt: string | null;
  status: Message["status"] | null;
  pinnedAt: number | null;
  archivedAt: number | null;
}
