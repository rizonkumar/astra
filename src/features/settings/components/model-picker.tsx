"use client";

import { ChevronDownIcon, ChevronsUpDownIcon } from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  REASONING_EFFORT_LABEL,
  getModelLabel,
  parseModelRef,
  supportsReasoning,
  type ModelPurpose,
  type ReasoningEffort,
} from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";

import { useAiSettings } from "../hooks/use-ai-settings";
import { useSettingsDialog } from "../store/use-settings-dialog";
import { ModelPickerPanel } from "./model-picker/panel";
import { ProviderMark } from "./provider-mark";

interface ModelPickerProps {
  purpose: ModelPurpose;
  value: string;
  onChange: (modelRef: string) => void;
  /** Slim trigger for toolbars and the status bar. */
  compact?: boolean;
  /** The model name as quiet text with a chevron, e.g. in the composer. */
  plain?: boolean;
  disabled?: boolean;
  className?: string;
  /** Controls the panel from outside, e.g. to open it from an error card. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /**
   * Which trigger edge the panel lines up with. "end" for triggers on the
   * right of a row, so the panel opens inward instead of past the container.
   */
  align?: "start" | "end";
  /** Names the picker when it isn't for the purpose's own model. */
  name?: string;
  /** Lets the user pick no model, under this name; `value` is then "". */
  noneLabel?: string;
}

/**
 * A short model name for tight toolbars: "llama3.2:latest" → "llama3.2",
 * "meta-llama/llama-4" → "llama-4", "Gemini 3.1 Pro (preview)" → "Gemini 3.1 Pro".
 */
const shortModelLabel = (label: string) =>
  label
    .replace(/:latest$/, "")
    .replace(/^[\w.-]+\//, "")
    .replace(/\s*\(preview\)$/i, "");

const PURPOSE_LABEL: Record<ModelPurpose, string> = {
  chat: "Agent model",
  completion: "Autocomplete model",
};

/**
 * The model picker: a trigger showing the provider mark, model and (for chat
 * reasoning models) its effort, opening the rail · list · reasoning panel.
 */
export const ModelPicker = ({
  purpose,
  value,
  onChange,
  compact = false,
  plain = false,
  disabled,
  className,
  open: openProp,
  onOpenChange,
  align = "start",
  name = PURPOSE_LABEL[purpose],
  noneLabel,
}: ModelPickerProps) => {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = useCallback(
    (next: boolean) => {
      setOpenState(next);
      onOpenChange?.(next);
    },
    [onOpenChange],
  );
  const isMobile = useIsMobile();
  const openSettings = useSettingsDialog((state) => state.open);
  const { getReasoningEffort, setReasoningEffort } = useAiSettings();

  const provider = parseModelRef(value)?.provider;
  // Ollama's ":latest" tag says nothing; every trigger drops it.
  const label = value
    ? getModelLabel(value).replace(/:latest$/, "")
    : (noneLabel ?? "");
  const effort =
    purpose === "chat" && supportsReasoning(value)
      ? REASONING_EFFORT_LABEL[getReasoningEffort(value)]
      : null;

  const select = useCallback(
    (ref: string) => {
      if (ref !== value) onChange(ref);
      setOpen(false);
    },
    [onChange, setOpen, value],
  );

  const changeEffort = useCallback(
    (ref: string, next: ReasoningEffort) =>
      void setReasoningEffort(ref, next).catch(() =>
        toast.error("Couldn't save the reasoning effort. Try again."),
      ),
    [setReasoningEffort],
  );

  const trigger = (
    <Button
      type="button"
      variant={compact || plain ? "ghost" : "outline"}
      size={compact || plain ? "sm" : "default"}
      role="combobox"
      aria-expanded={open}
      aria-label={`${name}: ${label}${effort ? `, ${effort} reasoning` : ""}`}
      disabled={disabled}
      className={cn(
        "justify-between gap-2 font-normal",
        plain
          ? "text-muted-foreground hover:text-foreground h-7 max-w-full min-w-0 gap-1.5 rounded-full px-2 text-[12.5px] pointer-coarse:h-10"
          : compact
            ? "text-ai hover:text-ai h-6 max-w-full min-w-0 gap-1 px-1 font-mono text-[11px] pointer-coarse:h-10"
            : "h-9 w-full px-3 text-[13px]",
        className,
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        {!compact && provider && (
          <ProviderMark
            provider={provider}
            className={cn(
              "text-muted-foreground",
              plain ? "size-3.5" : "size-4",
            )}
          />
        )}
        <span
          className={cn(
            "truncate",
            // A narrow composer (the editor's panel, a phone with its
            // larger touch targets) shows the provider mark alone rather
            // than a name cut to a few letters.
            plain && "@max-[22rem]:hidden pointer-coarse:@max-[24rem]:hidden",
          )}
          title={plain ? label : undefined}
        >
          {plain ? shortModelLabel(label) : label}
        </span>
        {effort && !compact && (
          <span
            className={cn(
              "text-faint-foreground shrink-0",
              // On a phone the name needs the room; without it this says little.
              plain && "max-sm:hidden @max-[22rem]:hidden",
            )}
          >
            · {effort}
          </span>
        )}
      </span>
      {plain ? (
        <ChevronDownIcon className="size-3.5 shrink-0 stroke-[1.5] opacity-70 pointer-coarse:@max-[24rem]:hidden" />
      ) : (
        <ChevronsUpDownIcon
          className={cn(
            "shrink-0 stroke-[1.5] opacity-60",
            compact ? "size-3" : "size-3.5",
          )}
        />
      )}
    </Button>
  );

  const panel = (
    <ModelPickerPanel
      purpose={purpose}
      value={value}
      noneLabel={noneLabel}
      onSelect={select}
      getEffort={getReasoningEffort}
      onEffort={changeEffort}
      onManageProviders={() => {
        setOpen(false);
        openSettings("providers");
      }}
    />
  );

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerTrigger asChild>{trigger}</DrawerTrigger>
        <DrawerContent className="bg-popover">
          <DrawerTitle className="sr-only">{name}</DrawerTitle>
          <DrawerDescription className="sr-only">
            Pick a model. Star one to keep it in favourites.
          </DrawerDescription>
          <div className="mt-2 min-h-0 border-t">{panel}</div>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        aria-label="Models"
        align={align}
        collisionPadding={8}
        // Focus the search, not the first rail button (and its tooltip).
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement)
            .querySelector<HTMLInputElement>("[cmdk-input]")
            ?.focus();
        }}
        className="w-auto max-w-[calc(100vw-1rem)] overflow-hidden p-0"
      >
        {panel}
      </PopoverContent>
    </Popover>
  );
};
