"use client";

import { CheckIcon, EyeIcon, PlusIcon, StarIcon } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useShortcuts } from "@/features/keybindings/use-shortcuts";
import { useShortcutText } from "@/features/workbench/components/keybinding-kbd";
import {
  PROVIDER_CATALOG,
  PROVIDER_IDS,
  REASONING_EFFORT_LABEL,
  REASONING_EFFORTS,
  getModelLabel,
  parseModelRef,
  supportsReasoning,
  type AvailableModel,
  type ModelPurpose,
  type ProviderId,
  type ReasoningEffort,
} from "@/lib/ai/model-ref";
import { handleRadiogroupKeyDown } from "@/lib/tablist";
import { cn } from "@/lib/utils";

import { useAvailableModels } from "../../hooks/use-available-models";
import { formatContextTokens } from "../../lib/format-context";
import {
  MAX_FAVORITES,
  rehydrateModelPreferences,
  useModelPreferences,
} from "../../store/use-model-preferences";
import { ProviderMark } from "../provider-mark";

const FAVORITE_COMMANDS = Array.from(
  { length: MAX_FAVORITES },
  (_, i) => `modelPicker.favorite${i + 1}`,
);

/** The key that picks the favourite at `index` (⌘1 by default). */
const FavoriteKbd = ({ index }: { index: number }) => {
  const text = useShortcutText(FAVORITE_COMMANDS[index]);
  return text ? <Kbd className="hidden sm:inline-flex">{text}</Kbd> : null;
};

/** A row's height, for the list and the stars beside it. */
const ROW = "h-8 shrink-0 pointer-coarse:h-11";

/** The row for no model; cmdk needs a value of its own for it. */
const NONE = "none";

type RailId = "favorites" | ProviderId;

/** Fast models first for autocomplete, smart models first for chat. */
const sortForPurpose = (models: AvailableModel[], purpose: ModelPurpose) => {
  const preferred = purpose === "completion" ? "fast" : "smart";
  return [...models].sort(
    (a, b) => Number(b.tier === preferred) - Number(a.tier === preferred),
  );
};

const RailButton = ({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        onClick={onClick}
        className={cn(
          "focus-visible:outline-ring flex size-8 shrink-0 items-center justify-center rounded-md transition-colors duration-(--duration-fast) focus-visible:outline-2 pointer-coarse:size-10",
          active
            ? "bg-muted text-foreground"
            : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
        )}
      >
        {children}
      </button>
    </TooltipTrigger>
    <TooltipContent side="right">{label}</TooltipContent>
  </Tooltip>
);

interface ModelPickerPanelProps {
  purpose: ModelPurpose;
  value: string;
  /** Adds a row that picks no model (""), e.g. "Off". */
  noneLabel?: string;
  onSelect: (ref: string) => void;
  /** Effort for a ref; only used for chat. */
  getEffort: (ref: string) => ReasoningEffort;
  onEffort: (ref: string, effort: ReasoningEffort) => void;
  onManageProviders: () => void;
}

/**
 * Provider rail · searchable model list · reasoning effort. Unavailable,
 * hidden and switched-off models never show; the + at the foot of the rail
 * opens Settings → Providers to connect more.
 */
export const ModelPickerPanel = ({
  purpose,
  value,
  noneLabel,
  onSelect,
  getEffort,
  onEffort,
  onManageProviders,
}: ModelPickerPanelProps) => {
  const { data, isLoading } = useAvailableModels();
  useEffect(rehydrateModelPreferences, []);
  const favorites = useModelPreferences((state) => state.favorites);
  const hiddenModels = useModelPreferences((state) => state.hiddenModels);
  const disabledProviders = useModelPreferences(
    (state) => state.disabledProviders,
  );
  const toggleFavorite = useModelPreferences((state) => state.toggleFavorite);

  const { byProvider, configured } = useMemo(() => {
    const usable = (data?.models ?? []).filter(
      (model) =>
        model.available &&
        !hiddenModels.includes(model.ref) &&
        !disabledProviders.includes(model.provider),
    );
    const grouped = new Map<ProviderId, AvailableModel[]>();
    for (const provider of PROVIDER_IDS) {
      const models = usable.filter((model) => model.provider === provider);
      if (models.length > 0) {
        grouped.set(provider, sortForPurpose(models, purpose));
      }
    }
    return {
      byProvider: grouped,
      configured: PROVIDER_IDS.filter((id) => grouped.has(id)),
    };
  }, [data, hiddenModels, disabledProviders, purpose]);

  const allModels = useMemo(
    () => configured.flatMap((id) => byProvider.get(id) ?? []),
    [configured, byProvider],
  );
  const favoriteModels = useMemo(
    () =>
      favorites
        .map((ref) => allModels.find((model) => model.ref === ref))
        .filter((model): model is AvailableModel => Boolean(model)),
    [favorites, allModels],
  );

  const currentProvider = parseModelRef(value)?.provider;
  const [pickedRail, setRail] = useState<RailId | null>(null);
  // Until a rail is picked, follow the current model's provider (models load async).
  let followedRail: RailId = configured[0] ?? "favorites";
  if (currentProvider && configured.includes(currentProvider)) {
    followedRail = currentProvider;
  } else if (favoriteModels.length > 0) {
    followedRail = "favorites";
  }
  const rail: RailId = pickedRail ?? followedRail;
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(value || NONE);

  const search = query.trim().toLowerCase();
  const railModels =
    rail === "favorites" ? favoriteModels : (byProvider.get(rail) ?? []);
  const listed = search
    ? allModels.filter((model) =>
        `${model.label} ${model.id} ${PROVIDER_CATALOG[model.provider].label}`
          .toLowerCase()
          .includes(search),
      )
    : railModels;
  const showNone =
    noneLabel !== undefined &&
    (search
      ? noneLabel.toLowerCase().includes(search)
      : Boolean(value) || listed.length > 0);
  const showMarks = Boolean(search) || rail === "favorites";
  // With one provider and no favourites the rail is just noise; the list
  // carries a "Connect a provider" row instead.
  const showRail = configured.length > 1 || favoriteModels.length > 0;

  // ⌘1–⌘9 (or the user's keys) pick a favourite while the picker is open.
  useShortcuts(
    FAVORITE_COMMANDS.map((id, index) => ({
      id,
      enabled: Boolean(favoriteModels[index]),
      run: () => {
        const model = favoriteModels[index];
        if (model) onSelect(model.ref);
      },
    })),
    { capture: true },
  );

  // The reasoning column follows the highlighted row, else the current model.
  const reasoningRef =
    purpose === "chat"
      ? ([highlighted, value].find(
          (ref) =>
            ref && listed.some((m) => m.ref === ref) && supportsReasoning(ref),
        ) ?? (supportsReasoning(value) ? value : null))
      : null;
  const reasoningEffort = reasoningRef ? getEffort(reasoningRef) : null;

  const pickEffort = (effort: ReasoningEffort) => {
    if (!reasoningRef) return;
    onEffort(reasoningRef, effort);
    onSelect(reasoningRef);
  };

  const loading = isLoading && !data;

  let emptyText: ReactNode = "No models from this provider.";
  if (allModels.length === 0) {
    emptyText = "No models yet. Connect a provider, or start Ollama.";
  } else if (search) emptyText = "No models match.";
  else if (rail === "favorites") {
    emptyText = (
      <>
        Star a model to keep it here.
        <span className="pointer-coarse:hidden"> ⌘1–⌘9 pick favourites.</span>
      </>
    );
  }

  return (
    <div className="flex max-h-[min(400px,70dvh)] min-h-0">
      {showRail && (
        <nav
          aria-label="Providers"
          className="bg-sidebar flex w-12 shrink-0 flex-col items-center border-r pointer-coarse:w-14"
        >
          <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto py-2 [scrollbar-width:none]">
            <RailButton
              label="Favourites"
              active={!search && rail === "favorites"}
              onClick={() => {
                setQuery("");
                setRail("favorites");
              }}
            >
              <StarIcon className="size-4 stroke-[1.5]" />
            </RailButton>
            <span aria-hidden className="bg-border my-1 h-px w-5 shrink-0" />
            {configured.map((id) => (
              <RailButton
                key={id}
                label={PROVIDER_CATALOG[id].label}
                active={!search && rail === id}
                onClick={() => {
                  setQuery("");
                  setRail(id);
                }}
              >
                <ProviderMark provider={id} />
              </RailButton>
            ))}
          </div>
          <div className="flex w-full shrink-0 flex-col items-center border-t pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            <RailButton label="Connect providers" onClick={onManageProviders}>
              <PlusIcon className="size-4 stroke-[1.5]" />
            </RailButton>
          </div>
        </nav>
      )}

      <div className="flex min-w-0 flex-1 flex-col sm:flex-row">
        <Command
          shouldFilter={false}
          loop
          value={highlighted}
          onValueChange={setHighlighted}
          className="min-h-0 w-full min-w-0 rounded-none bg-transparent sm:w-[21rem]"
        >
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder="Search models…"
            aria-label="Search models"
          />
          <div className="relative min-h-0 flex-1 scroll-py-1 overflow-y-auto">
            <CommandList className="max-h-none overflow-visible p-1">
              {loading ? (
                <div className="text-muted-foreground flex items-center justify-center gap-2 py-8 text-[13px]">
                  <Spinner className="size-3.5" />
                  Loading models
                </div>
              ) : (
                <CommandEmpty className="text-muted-foreground px-4 py-8 text-center text-[13px]">
                  {emptyText}
                </CommandEmpty>
              )}
              {showNone && (
                <CommandItem
                  value={NONE}
                  onSelect={() => onSelect("")}
                  className="h-8 gap-2 rounded-md px-2 text-[13px] pointer-coarse:h-11"
                >
                  {noneLabel}
                  {!value && (
                    <CheckIcon
                      aria-label="Current choice"
                      className="text-foreground size-3.5 shrink-0 stroke-[1.5]"
                    />
                  )}
                </CommandItem>
              )}
              {listed.map((model) => {
                const selected = model.ref === value;
                const favoriteIndex = favoriteModels.findIndex(
                  (favorite) => favorite.ref === model.ref,
                );
                const isFavorite = favoriteIndex >= 0;
                return (
                  <CommandItem
                    key={model.ref}
                    value={model.ref}
                    onSelect={() => onSelect(model.ref)}
                    className="h-8 gap-2 rounded-md pr-9 pl-2 text-[13px] pointer-coarse:h-11 pointer-coarse:pr-12"
                  >
                    {showMarks && (
                      <ProviderMark
                        provider={model.provider}
                        className="text-muted-foreground size-3.5"
                      />
                    )}
                    <span className="min-w-0 truncate">{model.label}</span>
                    {selected && (
                      <CheckIcon
                        aria-label="Current model"
                        className="text-foreground size-3.5 shrink-0 stroke-[1.5]"
                      />
                    )}
                    <span className="text-faint-foreground ml-auto flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] tabular-nums">
                      {model.vision && (
                        <EyeIcon
                          role="img"
                          aria-label="Sees images"
                          className="size-3 stroke-[1.5]"
                        />
                      )}
                      {/* Every local model is free; the label only tells cloud tiers apart. */}
                      {model.free && model.provider !== "ollama" && (
                        <span>free</span>
                      )}
                      {model.context && (
                        <span>{formatContextTokens(model.context)} ctx</span>
                      )}
                    </span>
                    {isFavorite && <FavoriteKbd index={favoriteIndex} />}
                  </CommandItem>
                );
              })}
            </CommandList>
            {/* Beside the list, row by row: an option can't hold a button. */}
            {listed.length > 0 && !loading && (
              <div
                role="group"
                aria-label="Favourites"
                className="pointer-events-none absolute top-1 right-2 flex flex-col"
              >
                {showNone && <span className={ROW} />}
                {listed.map((model) => {
                  const isFavorite = favoriteModels.includes(model);
                  return (
                    <span
                      key={model.ref}
                      className={cn(ROW, "flex items-center")}
                    >
                      <button
                        type="button"
                        aria-label={
                          isFavorite
                            ? `Remove ${model.label} from favourites`
                            : `Add ${model.label} to favourites`
                        }
                        aria-pressed={isFavorite}
                        onPointerMove={() => setHighlighted(model.ref)}
                        onFocus={() => setHighlighted(model.ref)}
                        onClick={() => {
                          if (
                            !isFavorite &&
                            favorites.length >= MAX_FAVORITES
                          ) {
                            toast(
                              `You can have ${MAX_FAVORITES} favourites. Remove one first.`,
                            );
                            return;
                          }
                          toggleFavorite(model.ref);
                        }}
                        className={cn(
                          "hover:bg-muted text-muted-foreground hover:text-foreground focus-visible:outline-ring pointer-events-auto flex size-6 items-center justify-center rounded-sm focus-visible:outline-2 pointer-coarse:size-9",
                          !isFavorite &&
                            highlighted !== model.ref &&
                            "opacity-0 focus-visible:opacity-100 pointer-coarse:opacity-100",
                        )}
                      >
                        <StarIcon
                          className={cn(
                            "size-3.5 stroke-[1.5]",
                            isFavorite && "fill-foreground text-foreground",
                          )}
                        />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
          </div>
          {!showRail && (
            <button
              type="button"
              onClick={onManageProviders}
              className="text-muted-foreground hover:bg-muted/60 hover:text-foreground focus-visible:outline-ring flex h-9 shrink-0 items-center gap-2 border-t px-3 text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-11"
            >
              <PlusIcon className="size-3.5 stroke-[1.5]" />
              Connect a provider
            </button>
          )}
        </Command>

        {reasoningRef && reasoningEffort && (
          <section
            aria-label="Reasoning effort"
            className="flex shrink-0 flex-col border-t sm:w-44 sm:border-t-0 sm:border-l"
          >
            <header className="flex h-9 shrink-0 items-center justify-between gap-2 px-3 sm:border-b">
              <span className="label-micro">Reasoning</span>
              <span className="text-faint-foreground truncate text-[11px]">
                {getModelLabel(reasoningRef)}
              </span>
            </header>
            <div
              role="radiogroup"
              aria-label="Reasoning effort"
              onKeyDown={handleRadiogroupKeyDown}
              className="flex gap-1 px-2 pb-2 sm:flex-col sm:p-1"
            >
              {REASONING_EFFORTS.map((effort) => {
                const checked = effort === reasoningEffort;
                return (
                  <button
                    key={effort}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    tabIndex={checked ? 0 : -1}
                    onClick={() => pickEffort(effort)}
                    className={cn(
                      "focus-visible:outline-ring flex h-8 flex-1 items-center justify-center gap-2 rounded-md px-2 text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 sm:flex-none sm:justify-between pointer-coarse:h-10",
                      checked
                        ? "bg-muted text-foreground"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                    )}
                  >
                    {REASONING_EFFORT_LABEL[effort]}
                    {checked && (
                      <CheckIcon className="hidden size-3.5 stroke-[1.5] sm:block" />
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
