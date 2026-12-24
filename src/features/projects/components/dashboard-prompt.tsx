"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpIcon,
  BotIcon,
  CheckIcon,
  ChevronDownIcon,
  CodeXmlIcon,
  FolderOpenIcon,
  PlusIcon,
} from "lucide-react";
import { FaFigma, FaGithub } from "react-icons/fa";
import { toast } from "sonner";

import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { usePreferredLayout } from "@/features/agent/hooks/use-preferred-layout";
import {
  agentHref,
  editorHref,
  type WorkspaceLayout,
} from "@/features/agent/lib/routes";
import { findFigmaLinks } from "@/features/figma/lib/figma-url";
import { ModelPicker } from "@/features/settings/components/model-picker";
import { useAiSettings } from "@/features/settings/hooks/use-ai-settings";
import {
  TEMPLATE_CATALOG,
  type TemplateId,
} from "@/features/templates/catalog";
import { StackMark } from "@/features/templates/components/stack-mark";
import { SettingsLink } from "@/features/settings/components/settings-link";

import {
  createProjectFromPrompt,
  MAX_PROMPT_LENGTH,
  PROMPT_EXAMPLES,
} from "../lib/prompt-project";
import { getApiErrorMessage } from "../utils/api-error";

const LAYOUTS: {
  value: WorkspaceLayout;
  label: string;
  hint: string;
  icon: typeof BotIcon;
}[] = [
  {
    value: "agent",
    label: "Agent",
    hint: "Watch the run in the Agent view",
    icon: BotIcon,
  },
  {
    value: "editor",
    label: "Editor",
    hint: "Open the editor with the agent beside it",
    icon: CodeXmlIcon,
  },
];

interface DashboardPromptProps {
  /** Opens "Start from Figma", with a link from the prompt if it has one. */
  onFigma: (link?: string) => void;
  onOpenLocal: () => void;
  onImport: () => void;
  onStarter: (template: TemplateId) => void;
}

/**
 * The dashboard's hero: describe an app, and Flint creates the project and
 * opens it where the first agent run is already going.
 */
export const DashboardPrompt = ({
  onFigma,
  onOpenLocal,
  onImport,
  onStarter,
}: DashboardPromptProps) => {
  const router = useRouter();
  const fieldId = useId();
  const { chatModel, setChatModel } = useAiSettings();
  const { preferredLayout } = usePreferredLayout();
  const [layout, setLayout] = useState<WorkspaceLayout | null>(null);
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const trimmed = prompt.trim();
  const figmaLink = findFigmaLinks(prompt)[0];
  const openIn = layout ?? preferredLayout;
  const current = LAYOUTS.find((option) => option.value === openIn)!;

  const submit = async () => {
    if (!trimmed || isSubmitting) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const { projectId, conversationId } = await createProjectFromPrompt(
        trimmed,
        chatModel,
      );
      toast.success("Project created. The agent is building it now.");
      router.push(
        openIn === "agent"
          ? agentHref(projectId, { thread: conversationId })
          : editorHref(projectId, { thread: conversationId }),
      );
    } catch (err) {
      setError(
        getApiErrorMessage(err, "Couldn't create the project. Try again."),
      );
      setIsSubmitting(false);
    }
  };

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="bg-card edge-paper has-[textarea:focus-visible]:outline-ring/50 flex flex-col rounded-lg outline-1 outline-transparent transition-[outline-color] duration-(--duration-fast)">
        <label htmlFor={fieldId} className="sr-only">
          Describe an app for the agent to build
        </label>
        <textarea
          id={fieldId}
          value={prompt}
          rows={3}
          maxLength={MAX_PROMPT_LENGTH}
          disabled={isSubmitting}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${fieldId}-error` : undefined}
          placeholder="Describe an app and the agent builds it…"
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={(event) => {
            if (isComposingKey(event.nativeEvent)) return;
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void submit();
            }
          }}
          className="placeholder:text-faint-foreground max-h-64 min-h-24 w-full resize-none bg-transparent px-4 pt-4 text-[15px] leading-relaxed outline-none disabled:opacity-60 sm:min-h-28"
        />
        <div className="flex items-center gap-1 px-2.5 pb-2.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Start from a folder, repository, design or starter"
                title="Start from a folder, repository, design or starter"
                className="text-muted-foreground hover:text-foreground rounded-full"
              >
                <PlusIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              <DropdownMenuItem onSelect={onOpenLocal}>
                <FolderOpenIcon />
                Open local folder
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onImport}>
                <FaGithub />
                Import from GitHub
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onFigma()}>
                <FaFigma />
                Start from Figma
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="label-micro py-1">
                Starters
              </DropdownMenuLabel>
              {TEMPLATE_CATALOG.map((template) => (
                <DropdownMenuItem
                  key={template.id}
                  onSelect={() => onStarter(template.id)}
                >
                  <StackMark template={template.id} />
                  {template.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Open in: ${current.label}`}
                className="bg-muted/70 hover:bg-muted text-foreground h-7 gap-1.5 rounded-full px-2.5 text-xs font-medium [&_svg]:size-3.5 [&_svg]:stroke-[1.5]"
              >
                <current.icon aria-hidden />
                {current.label}
                <ChevronDownIcon className="text-muted-foreground -mr-0.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              {LAYOUTS.map((option) => (
                <DropdownMenuItem
                  key={option.value}
                  onSelect={() => setLayout(option.value)}
                  className="items-start py-2"
                >
                  <option.icon className="mt-0.5" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span>{option.label}</span>
                    <span className="text-muted-foreground text-xs">
                      {option.hint}
                    </span>
                  </span>
                  {option.value === openIn && (
                    <CheckIcon className="mt-0.5" aria-label="Selected" />
                  )}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="min-w-0 flex-1">
            <ModelPicker
              purpose="chat"
              value={chatModel}
              onChange={(ref) => {
                setChatModel(ref).catch(() =>
                  toast.error("Couldn't save the model. Try again."),
                );
              }}
              plain
            />
          </div>

          <Tooltip>
            <TooltipTrigger asChild>
              {/* The span keeps the tooltip working while the button is disabled. */}
              <span
                tabIndex={!trimmed || isSubmitting ? 0 : undefined}
                className="shrink-0 rounded-full outline-none focus-visible:outline-2"
              >
                <Button
                  type="submit"
                  size="icon"
                  aria-label="Build it"
                  disabled={!trimmed || isSubmitting}
                  className="disabled:bg-muted disabled:text-faint-foreground size-8 rounded-full disabled:opacity-100 pointer-coarse:size-10"
                >
                  {isSubmitting ? <Spinner /> : <ArrowUpIcon />}
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent side="top" align="end">
              {trimmed ? "Build it" : "Describe an app first"}
              <KbdGroup>
                <Kbd>↵</Kbd>
              </KbdGroup>
              <span className="text-muted-foreground">new line</span>
              <KbdGroup>
                <Kbd>⇧</Kbd>
                <Kbd>↵</Kbd>
              </KbdGroup>
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
      {error ? (
        <p id={`${fieldId}-error`} className="text-destructive text-xs">
          {error}
        </p>
      ) : null}
      <SettingsLink message={error} />
      {figmaLink && !isSubmitting ? (
        <div
          role="status"
          className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]"
        >
          <FaFigma aria-hidden className="size-3.5 shrink-0" />
          <span>From here, the agent can&apos;t see this Figma frame.</span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => onFigma(figmaLink)}
            className="pointer-coarse:h-9"
          >
            Start from Figma
          </Button>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-[13px] max-sm:-mx-4 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[mask-image:linear-gradient(to_right,transparent,#000_1rem,#000_calc(100%-2.5rem),transparent)] max-sm:px-4 max-sm:pr-10 max-sm:[scrollbar-width:none]">
        <span className="text-faint-foreground mr-1 shrink-0">Try</span>
        {PROMPT_EXAMPLES.map((idea) => (
          <button
            key={idea}
            type="button"
            disabled={isSubmitting}
            onClick={() => setPrompt(idea)}
            className="text-muted-foreground hover:text-foreground hover:bg-muted/60 shrink-0 rounded-sm px-1.5 py-0.5 whitespace-nowrap transition-colors duration-(--duration-fast) disabled:opacity-50 pointer-coarse:min-h-10"
          >
            {idea}
          </button>
        ))}
      </div>
    </form>
  );
};
