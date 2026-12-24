import { beforeEach, describe, expect, it } from "vitest";

import { useWorkspaceStore } from "./use-workspace-store";

const project = "p" as never;
const pane = () => useWorkspaceStore.getState().mobilePane;

describe("the pane a phone shows", () => {
  const { setMobilePane, showActiveFile } = useWorkspaceStore.getState();
  beforeEach(() => setMobilePane("code"));

  it("is the open file's when a project opens", () => {
    setMobilePane("files");
    showActiveFile(project, true);
    expect(pane()).toBe("code");
  });

  it("stays the one chosen before the project opened, until a file is", () => {
    setMobilePane("files", project);
    showActiveFile(project, true);
    expect(pane()).toBe("files");
    showActiveFile(project, true);
    expect(pane()).toBe("code");
  });

  it("follows the first file opened in a project without one", () => {
    setMobilePane("files", project);
    showActiveFile(project, false);
    expect(pane()).toBe("files");
    showActiveFile(project, true);
    expect(pane()).toBe("code");
  });

  it("isn't kept for another project, or once a pane was tapped", () => {
    setMobilePane("files", project);
    showActiveFile("other" as never, true);
    expect(pane()).toBe("code");
    setMobilePane("files", project);
    setMobilePane("agent");
    showActiveFile(project, true);
    expect(pane()).toBe("code");
  });
});
