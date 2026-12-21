import { AlertCircleIcon, FolderCodeIcon, Loader2Icon } from "lucide-react";
import type { ReactElement } from "react";
import { FaGithub } from "react-icons/fa";
import { describe, expect, it } from "vitest";

import { StackMark } from "@/features/templates/components/stack-mark";
import { getProjectIcon } from "@/features/projects/utils/get-project-icon";

type Props = { className?: string; template?: string };
const icon = (
  project: Parameters<typeof getProjectIcon>[0],
  className?: string,
) => getProjectIcon(project, className) as ReactElement<Props>;

describe("getProjectIcon", () => {
  it("spins while importing, even with a template", () => {
    const element = icon({ importStatus: "importing", template: "nextjs" });
    expect(element.type).toBe(Loader2Icon);
    expect(element.props.className).toContain("animate-spin");
  });

  it("warns when the import failed", () => {
    const element = icon({ importStatus: "failed" });
    expect(element.type).toBe(AlertCircleIcon);
    expect(element.props.className).toContain("text-destructive");
  });

  it("shows the stack mark for a template", () => {
    const element = icon({ template: "vite-react", importStatus: "completed" });
    expect(element.type).toBe(StackMark);
    expect(element.props.template).toBe("vite-react");
  });

  it("shows GitHub for linked or imported projects without a template", () => {
    expect(icon({ git: { owner: "o", repo: "r", branch: "main" } }).type).toBe(
      FaGithub,
    );
    expect(icon({ importStatus: "completed" }).type).toBe(FaGithub);
  });

  it("falls back to a folder and merges the class name", () => {
    const element = icon({}, "size-6");
    expect(element.type).toBe(FolderCodeIcon);
    expect(element.props.className).toContain("size-6");
    expect(element.props.className).not.toContain("size-4");
  });
});
