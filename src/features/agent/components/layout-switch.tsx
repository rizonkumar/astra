"use client";

import { BotIcon, CodeXmlIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { SegmentedControl } from "@/features/conversations/components/segmented-control";

import type { Id } from "../../../../convex/_generated/dataModel";
import { usePreferredLayout } from "../hooks/use-preferred-layout";
import { agentHref, editorHref, type WorkspaceLayout } from "../lib/routes";

const OPTIONS = [
  {
    value: "editor" as const,
    label: "Editor",
    icon: <CodeXmlIcon aria-hidden />,
    hint: "IDE with a side agent panel (⌘⇧E)",
  },
  {
    value: "agent" as const,
    label: "Agent",
    icon: <BotIcon aria-hidden />,
    hint: "Threads, plans and review (⌘⇧E)",
  },
];

/**
 * Editor | Agent layout switch, shown in both layouts' headers. Switching
 * also saves the choice as the layout projects open in. ⌘⇧E toggles.
 */
export const LayoutSwitch = ({
  projectId,
  current,
  thread,
}: {
  projectId: Id<"projects">;
  current: WorkspaceLayout;
  thread?: Id<"conversations"> | null;
}) => {
  const router = useRouter();
  const { setPreferredLayout } = usePreferredLayout();

  useEffect(() => {
    const target: WorkspaceLayout = current === "agent" ? "editor" : "agent";
    const href =
      target === "agent"
        ? agentHref(projectId, { thread: thread ?? undefined })
        : editorHref(projectId, { thread: thread ?? undefined });
    router.prefetch(href);

    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.shiftKey &&
        !event.altKey &&
        event.code === "KeyE"
      ) {
        event.preventDefault();
        void setPreferredLayout(target);
        router.push(href);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [current, projectId, router, setPreferredLayout, thread]);

  const select = (layout: WorkspaceLayout) => {
    if (layout === current) return;
    void setPreferredLayout(layout);
    router.push(
      layout === "agent"
        ? agentHref(projectId, { thread: thread ?? undefined })
        : editorHref(projectId, { thread: thread ?? undefined }),
    );
  };

  return (
    <SegmentedControl
      label="Layout"
      className="max-sm:[&_[data-slot=segment-label]]:sr-only"
      value={current}
      options={OPTIONS}
      onChange={select}
    />
  );
};
