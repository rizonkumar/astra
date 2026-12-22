import { describe, expect, it } from "vitest";

import { OutputLog } from "./output-log";

const sink = () => {
  let text = "";
  return {
    read: () => text,
    write: (data: string) => {
      text += data;
    },
    clear: () => {
      text = "";
    },
  };
};

describe("OutputLog", () => {
  it("replays what was printed, then streams, until detached", () => {
    const log = new OutputLog();
    log.write("before ");
    const terminal = sink();
    const detach = log.attachTerminal(terminal);
    log.write("live ");
    detach();
    log.write("after");
    expect(terminal.read()).toBe("before live ");
    expect(log.text).toBe("before live after");
  });

  it("clears its own terminals only", () => {
    const [main, branch] = [new OutputLog(), new OutputLog()];
    const [mainSink, branchSink] = [sink(), sink()];
    main.attachTerminal(mainSink);
    branch.attachTerminal(branchSink);
    main.write("main");
    branch.write("branch");
    branch.clearOutput();
    expect(branchSink.read()).toBe("");
    expect(mainSink.read()).toBe("main");
  });

  it("keeps the newest output when it grows too long", () => {
    const log = new OutputLog();
    log.write("a".repeat(200_000));
    log.write("end");
    expect(log.text).toHaveLength(200_000);
    expect(log.text.endsWith("end")).toBe(true);
  });
});
