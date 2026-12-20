"use client";

import { BotIcon, CodeXmlIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { SegmentedControl } from "@/features/conversations/components/segmented-control";
import { useShortcuts } from "@/features/keybindings/use-shortcuts";
import { useShortcutText } from "@/features/workbench/components/keybinding-kbd";

import type { Id } from "../../../../convex/_generated/dataModel";
import { usePreferredLayout } from "../hooks/use-preferred-layout";
import { agentHref, editorHref, type WorkspaceLayout } from "../lib/routes";

/**
 * Editor | Agent layout switch, shown in both layouts' headers. Switching
 * also saves the choice as the layout projects open in. ⌘⇧E (customisable)
 * switches from the Agent layout; in the Editor layout that key belongs to
 * the explorer.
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

  const target: WorkspaceLayout = current === "agent" ? "editor" : "agent";
  const href =
    target === "agent"
      ? agentHref(projectId, { thread: thread ?? undefined })
      : editorHref(projectId, { thread: thread ?? undefined });
  useEffect(() => {
    router.prefetch(href);
  }, [href, router]);

  useShortcuts(
    [
      {
        id: "agentLayout.switchLayout",
        run: () => {
          void setPreferredLayout(target);
          router.push(href);
        },
      },
    ],
    { enabled: current === "agent" },
  );
  const shortcut = useShortcutText("agentLayout.switchLayout");
  const options = [
    {
      value: "editor" as const,
      label: "Editor",
      icon: <CodeXmlIcon aria-hidden />,
      hint: `IDE with a side agent panel${current === "agent" && shortcut ? ` (${shortcut})` : ""}`,
    },
    {
      value: "agent" as const,
      label: "Agent",
      icon: <BotIcon aria-hidden />,
      hint: "Threads, plans and review",
    },
  ];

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
      options={options}
      onChange={select}
    />
  );
};
