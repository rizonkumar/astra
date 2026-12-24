/**
 * Opens the open thread's own tools from its menu, which sits in a header
 * outside the timeline. Only the timeline on screen listens.
 */
export type ThreadTool = "find" | "prompts";

const THREAD_TOOL_EVENT = "flint:thread-tool";

/** Marks the timeline with its composer: where the thread's keys work. */
export const THREAD_SCOPE = "data-thread-scope";

/** Marks the button of the thread's menu, which gets focus back. */
export const THREAD_MENU = "data-thread-menu";

/** Marks the composer's input and finds it: where focus goes after an answer. */
export const COMPOSER_INPUT = "[data-composer-input]";

export const requestThreadTool = (tool: ThreadTool) =>
  window.dispatchEvent(
    new CustomEvent<ThreadTool>(THREAD_TOOL_EVENT, { detail: tool }),
  );

export const onThreadTool = (listener: (tool: ThreadTool) => void) => {
  const handler = (event: Event) =>
    listener((event as CustomEvent<ThreadTool>).detail);
  window.addEventListener(THREAD_TOOL_EVENT, handler);
  return () => window.removeEventListener(THREAD_TOOL_EVENT, handler);
};

/** Whether a key press was made in the thread or its composer. */
export const inThread = (target: EventTarget | null) =>
  target instanceof Element && target.closest(`[${THREAD_SCOPE}]`) !== null;
