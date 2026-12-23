import { describe, expect, it } from "vitest";

import type { Message } from "../types";
import { withLiveText } from "./live-reply";

const message = (fields: Partial<Message>) =>
  ({ content: "saved", status: "processing", ...fields }) as Message;

describe("withLiveText", () => {
  it("shows what has streamed over the message's own text", () => {
    const shown = withLiveText(message({}), {
      content: "live",
      reasoning: "why",
    });
    expect(shown).toMatchObject({ content: "live", reasoning: "why" });
  });

  it("keeps the message's text until something streams", () => {
    const own = message({});
    expect(withLiveText(own, undefined)).toBe(own);
    expect(withLiveText(own, null)).toBe(own);
    // Only a heartbeat, e.g. right after a switch to the backup model.
    expect(withLiveText(own, {}).content).toBe("saved");
  });

  it("ignores live text once the reply settled", () => {
    const settled = message({ status: "cancelled" });
    expect(withLiveText(settled, { content: "old" })).toBe(settled);
  });
});
