"use client";

import { FileTextIcon } from "lucide-react";
import { useQuery } from "convex/react";
import { useParams } from "next/navigation";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ChatWebhooksGroup } from "@/features/notifications/components/chat-webhooks-group";
import { NotificationsField } from "@/features/notifications/components/notifications-field";
import {
  useCreateRulesFile,
  useOpenProjectFile,
  useProjectRules,
} from "@/features/conversations/hooks/use-project-rules";
import { useComposerStore } from "@/features/conversations/store/use-composer-store";
import { AGENT_MODES, type AgentMode } from "@/features/conversations/types";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { FLINT_RULES_PATH } from "../../../../convex/lib/rules";
import { useSettingsDialog } from "../store/use-settings-dialog";
import { AiOffNotice } from "./ai-off-notice";
import { CommandApprovalField } from "./command-approval-field";
import { MyRulesField } from "./my-rules-field";
import { SkillsField } from "./skills-field";
import { SettingsGroup, SettingsRow } from "./settings-row";

/** Matches the agent loop's cap in the run; shown so the limit isn't a surprise. */
const MAX_AGENT_STEPS = 40;

const RulesButton = ({ projectId }: { projectId: Id<"projects"> }) => {
  const createRulesFile = useCreateRulesFile(projectId);
  const openFile = useOpenProjectFile(projectId);
  const { canEdit } = useProjectAccess(projectId);
  const rules = useProjectRules(projectId);
  const close = useSettingsDialog((state) => state.setOpen);
  // A viewer can read the rules but not start a file for them.
  const existing = canEdit ? undefined : rules?.at(-1)?.fileId;
  if (!canEdit && !existing) {
    return (
      <span className="text-faint-foreground text-xs">
        {rules ? "No rules yet" : "Loading…"}
      </span>
    );
  }
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        close(false);
        void (existing ? openFile(existing) : createRulesFile());
      }}
    >
      <FileTextIcon className="size-4 stroke-[1.5]" />
      Open rules file
    </Button>
  );
};

export const AgentSection = () => {
  const mode = useComposerStore((state) => state.mode);
  const setMode = useComposerStore((state) => state.setMode);
  const params = useParams<{ projectId?: string }>();
  const projects = useQuery(api.projects.get);
  // Not for the page of a deleted project, which has no rules to read.
  const projectId = projects?.find(({ _id }) => _id === params?.projectId)?._id;

  useEffect(() => {
    void useComposerStore.persist.rehydrate();
  }, []);

  return (
    <div className="flex flex-col gap-6">
      <AiOffNotice />
      <SettingsGroup title="Behaviour">
        <SettingsRow
          label="Default mode"
          description={
            AGENT_MODES.find((entry) => entry.value === mode)?.hint ??
            "New messages start in this mode."
          }
        >
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            aria-label="Default agent mode"
            value={mode}
            onValueChange={(value) => value && setMode(value as AgentMode)}
          >
            {AGENT_MODES.map(({ value, label }) => (
              <ToggleGroupItem
                key={value}
                value={value}
                className="px-3 text-[13px] font-normal pointer-coarse:h-10"
              >
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </SettingsRow>
        <CommandApprovalField />
        <NotificationsField />
        <SettingsRow
          label="Max steps per reply"
          description="The agent pauses after this many tool steps; reply “continue” to resume."
          inline
        >
          <span className="text-muted-foreground font-mono text-xs tabular-nums">
            {MAX_AGENT_STEPS}
          </span>
        </SettingsRow>
      </SettingsGroup>

      <ChatWebhooksGroup />

      <SettingsGroup title="Rules">
        <MyRulesField />
        <SettingsRow
          label="Project rules"
          description={
            <>
              The agent reads the project&apos;s root{" "}
              <code className="font-mono text-[11px]">AGENTS.md</code>, then{" "}
              <code className="font-mono text-[11px]">{FLINT_RULES_PATH}</code>.
              Say &ldquo;remember…&rdquo; in Agent mode to add to it.
            </>
          }
        >
          {projectId ? (
            <RulesButton projectId={projectId} />
          ) : (
            <span className="text-faint-foreground text-xs">
              Open a project first
            </span>
          )}
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup
        title="Skills"
        description="Your own slash commands: type / in the composer to run one."
      >
        <SkillsField />
      </SettingsGroup>
    </div>
  );
};
