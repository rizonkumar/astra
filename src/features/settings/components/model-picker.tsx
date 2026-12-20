"use client";

import {
  CheckIcon,
  ChevronDownIcon,
  ChevronsUpDownIcon,
  EyeIcon,
  KeyRoundIcon,
} from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import {
  PROVIDER_CATALOG,
  PROVIDER_IDS,
  getModelLabel,
  parseModelRef,
  type AvailableModel,
  type ModelPurpose,
} from "@/lib/ai/model-ref";
import { cn } from "@/lib/utils";

import { useAvailableModels } from "../hooks/use-available-models";
import { useSettingsDialog } from "../store/use-settings-dialog";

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
}

const PURPOSE_LABEL: Record<ModelPurpose, string> = {
  chat: "Chat model",
  completion: "Autocomplete model",
};

/** Fast models first for autocomplete, smart models first for chat. */
const sortForPurpose = (models: AvailableModel[], purpose: ModelPurpose) => {
  const preferred = purpose === "completion" ? "fast" : "smart";
  return [...models].sort(
    (a, b) =>
      Number(b.available) - Number(a.available) ||
      Number(b.tier === preferred) - Number(a.tier === preferred),
  );
};

export const ModelPicker = ({
  purpose,
  value,
  onChange,
  compact = false,
  plain = false,
  disabled,
  className,
}: ModelPickerProps) => {
  const [open, setOpen] = useState(false);
  const { data, isLoading } = useAvailableModels();
  const openSettings = useSettingsDialog((state) => state.open);

  const groups = useMemo(() => {
    const models = data?.models ?? [];
    return PROVIDER_IDS.map((provider) => ({
      provider,
      models: sortForPurpose(
        models.filter((model) => model.provider === provider),
        purpose,
      ),
    })).filter((group) => group.models.length > 0);
  }, [data, purpose]);

  const parsed = parseModelRef(value);
  const providerLabel = parsed ? PROVIDER_CATALOG[parsed.provider].label : null;
  const label = getModelLabel(value);
  const ollamaDown = data && data.ollama.status !== "running";

  const select = (ref: string) => {
    onChange(ref);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant={compact || plain ? "ghost" : "outline"}
          size={compact || plain ? "sm" : "default"}
          role="combobox"
          aria-expanded={open}
          aria-label={`${PURPOSE_LABEL[purpose]}: ${label}`}
          disabled={disabled}
          className={cn(
            "justify-between gap-2 font-normal",
            plain
              ? "text-muted-foreground hover:text-foreground h-7 max-w-full min-w-0 gap-1 rounded-full px-2 text-[12.5px] pointer-coarse:h-10"
              : compact
                ? "text-ai hover:text-ai h-6 max-w-full min-w-0 gap-1 px-1 font-mono text-[11px] pointer-coarse:h-10"
                : "h-9 w-full px-3 text-[13px]",
            className,
          )}
        >
          <span className="flex min-w-0 items-baseline gap-2">
            {!compact && !plain && providerLabel && (
              <span className="text-muted-foreground shrink-0">
                {providerLabel}
              </span>
            )}
            <span className="truncate">{label}</span>
          </span>
          {plain ? (
            <ChevronDownIcon className="size-3.5 shrink-0 stroke-[1.5] opacity-70" />
          ) : (
            <ChevronsUpDownIcon
              className={cn(
                "shrink-0 stroke-[1.5] opacity-60",
                compact ? "size-3" : "size-3.5",
              )}
            />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-[min(22rem,calc(100vw-2rem))] p-0"
      >
        <Command loop>
          <CommandInput
            placeholder="Search models…"
            aria-label="Search models"
          />
          <CommandList className="max-h-[min(340px,60dvh)]">
            {isLoading && !data ? (
              <div className="text-muted-foreground flex items-center justify-center gap-2 py-8 text-[13px]">
                <Spinner className="size-3.5" />
                Loading models
              </div>
            ) : (
              <CommandEmpty>No models match.</CommandEmpty>
            )}
            {groups.map(({ provider, models }) => (
              <CommandGroup
                key={provider}
                heading={PROVIDER_CATALOG[provider].label}
              >
                {models.map((model) => {
                  const selected = model.ref === value;
                  return (
                    <CommandItem
                      key={model.ref}
                      value={`${model.ref} ${model.label}${model.vision ? " vision" : ""}`}
                      disabled={!model.available}
                      onSelect={() => select(model.ref)}
                      className="pointer-coarse:min-h-10"
                    >
                      <CheckIcon
                        className={cn(
                          "text-primary size-3.5 stroke-[1.5]",
                          selected ? "opacity-100" : "opacity-0",
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {model.label}
                      </span>
                      {model.available ? (
                        <span className="text-muted-foreground flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] uppercase">
                          {model.vision && (
                            <EyeIcon
                              role="img"
                              aria-label="Sees images"
                              className="size-3 stroke-[1.5]"
                            />
                          )}
                          {model.free && <span>free</span>}
                          <span>{model.tier}</span>
                        </span>
                      ) : (
                        <span className="text-muted-foreground shrink-0 text-[11px]">
                          {model.reason}
                        </span>
                      )}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
            {ollamaDown && (
              <p className="text-muted-foreground px-3 py-2 text-[11px]">
                Local models appear here when Ollama is running.
              </p>
            )}
          </CommandList>
          <CommandSeparator />
          <CommandGroup>
            <CommandItem
              value="manage providers keys"
              forceMount
              onSelect={() => {
                setOpen(false);
                openSettings("providers");
              }}
            >
              <KeyRoundIcon className="size-3.5 stroke-[1.5]" />
              Manage providers & keys
            </CommandItem>
          </CommandGroup>
        </Command>
      </PopoverContent>
    </Popover>
  );
};
