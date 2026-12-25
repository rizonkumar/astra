"use client";

import { MinusIcon, PlusIcon } from "lucide-react";
import { useShallow } from "zustand/react/shallow";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { MINIMAP_CHOICES } from "@/features/editor/lib/minimap-options";
import {
  AUTOCOMPLETE_DELAY_RANGE,
  FONT_SIZE_RANGE,
  TAB_SIZES,
  setAiFeatures,
  useAiFeatures,
  useEditorPreferences,
} from "@/features/editor/store/use-editor-preferences";
import { IconButton } from "@/features/projects/components/workspace/icon-button";

import { SettingsGroup, SettingsRow } from "./settings-row";

type Toggle =
  | "wordWrap"
  | "lineNumbers"
  | "stickyScroll"
  | "blame"
  | "coverage"
  | "codeIntelligence"
  | "formatOnSave"
  | "trimTrailingWhitespace"
  | "insertFinalNewline"
  | "emmet"
  | "vimMode";

interface ToggleRow {
  key: Toggle;
  label: string;
  description: string;
  keywords?: string;
}

const DISPLAY: ToggleRow[] = [
  {
    key: "wordWrap",
    label: "Word wrap",
    description: "Wrap long lines at the editor's edge (⌥Z).",
  },
  {
    key: "lineNumbers",
    label: "Line numbers",
    description: "Show numbers in the gutter.",
  },
  {
    key: "stickyScroll",
    label: "Sticky scroll",
    description:
      "Keep the lines that open the function or class you are in at the top while you scroll. Hidden in narrow editors.",
    keywords: "scope context function class header top",
  },
  {
    key: "blame",
    label: "Who changed each line",
    description: "Show who last changed a line, and when, beside it.",
    keywords: "blame annotate author git history",
  },
  {
    key: "coverage",
    label: "Test coverage",
    description:
      "After a run with coverage, show which lines the tests ran beside them.",
    keywords: "tests covered uncovered lines gutter",
  },
];

const CODING: ToggleRow[] = [
  {
    key: "codeIntelligence",
    label: "Code intelligence",
    description:
      "Errors, completions and types for TypeScript and JavaScript, your project's ESLint, and CSS colours and Tailwind classes.",
    keywords: "css tailwind colour color swatch class suggestions",
  },
  {
    key: "formatOnSave",
    label: "Format on save",
    description:
      "⌘S formats the open file with Prettier and your project's config. Autosave doesn't.",
    keywords: "prettier format document indent",
  },
  {
    key: "trimTrailingWhitespace",
    label: "Trim trailing whitespace on save",
    description:
      "Remove spaces at the ends of lines. Autosave leaves the line you are on alone, and Markdown keeps the two spaces that break a line.",
    keywords: "spaces strip editorconfig",
  },
  {
    key: "insertFinalNewline",
    label: "End files with a new line",
    description:
      "Add a line break at the end when saving. An .editorconfig in the project comes first for this and for trimming.",
    keywords: "final newline eof line break editorconfig",
  },
  {
    key: "emmet",
    label: "Emmet abbreviations",
    description:
      "Tab turns ul>li*3 or m10 into the HTML, JSX or CSS it is short for.",
    keywords: "expand tab snippet html css",
  },
  {
    key: "vimMode",
    label: "Vim mode",
    description: "Vim keys in the editor. :w saves, like ⌘S.",
    keywords: "vi vim keybindings modal normal insert",
  },
];

/** Editor preferences, saved in this browser and applied live. */
export const EditorSection = () => {
  const prefs = useEditorPreferences(
    useShallow(
      ({
        fontSize,
        tabSize,
        wordWrap,
        minimap,
        minimapSlider,
        minimapRender,
        minimapSize,
        lineNumbers,
        stickyScroll,
        blame,
        coverage,
        codeIntelligence,
        formatOnSave,
        trimTrailingWhitespace,
        insertFinalNewline,
        emmet,
        vimMode,
        autocompleteDelay,
      }) => ({
        fontSize,
        tabSize,
        wordWrap,
        minimap,
        minimapSlider,
        minimapRender,
        minimapSize,
        lineNumbers,
        stickyScroll,
        blame,
        coverage,
        codeIntelligence,
        formatOnSave,
        trimTrailingWhitespace,
        insertFinalNewline,
        emmet,
        vimMode,
        autocompleteDelay,
      }),
    ),
  );
  const { setPreference, togglePreference, stepFontSize, reset } =
    useEditorPreferences.getState();
  const aiFeatures = useAiFeatures();

  return (
    <div className="flex flex-col gap-6">
      <SettingsGroup title="AI">
        <SettingsRow
          label="AI features"
          description="Autocomplete, quick edit and the agent. Turn off for a plain editor."
          htmlFor="settings-editor-ai-features"
          keywords="ai off disable copilot agent autocomplete quick edit chat"
          inline
        >
          <Switch
            id="settings-editor-ai-features"
            checked={aiFeatures}
            onCheckedChange={setAiFeatures}
          />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Text">
        <SettingsRow
          label="Font size"
          description="⌘= and ⌘− also change it."
          inline
        >
          <IconButton
            label="Decrease font size"
            disabled={prefs.fontSize <= FONT_SIZE_RANGE.min}
            onClick={() => stepFontSize(-1)}
          >
            <MinusIcon className="size-4 stroke-[1.5]" />
          </IconButton>
          <output
            aria-live="polite"
            className="w-11 text-center font-mono text-xs tabular-nums"
          >
            {prefs.fontSize}px
          </output>
          <IconButton
            label="Increase font size"
            disabled={prefs.fontSize >= FONT_SIZE_RANGE.max}
            onClick={() => stepFontSize(1)}
          >
            <PlusIcon className="size-4 stroke-[1.5]" />
          </IconButton>
        </SettingsRow>
        <SettingsRow
          label="Tab size"
          description="Spaces per indentation level."
          inline
        >
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            aria-label="Tab size"
            value={String(prefs.tabSize)}
            onValueChange={(value) =>
              value && setPreference("tabSize", Number(value))
            }
          >
            {TAB_SIZES.map((size) => (
              <ToggleGroupItem
                key={size}
                value={String(size)}
                aria-label={`${size} spaces`}
                className="w-9 font-mono text-xs tabular-nums pointer-coarse:h-10"
              >
                {size}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Display">
        {DISPLAY.map(({ key, label, description, keywords }) => (
          <SettingsRow
            key={key}
            label={label}
            description={description}
            keywords={keywords}
            htmlFor={`settings-editor-${key}`}
            inline
          >
            <Switch
              id={`settings-editor-${key}`}
              checked={prefs[key]}
              onCheckedChange={() => togglePreference(key)}
            />
          </SettingsRow>
        ))}
      </SettingsGroup>

      <SettingsGroup title="Coding">
        {CODING.map(({ key, label, description, keywords }) => (
          <SettingsRow
            key={key}
            label={label}
            description={description}
            keywords={keywords}
            htmlFor={`settings-editor-${key}`}
            inline
          >
            <Switch
              id={`settings-editor-${key}`}
              checked={prefs[key]}
              onCheckedChange={() => togglePreference(key)}
            />
          </SettingsRow>
        ))}
      </SettingsGroup>

      <SettingsGroup title="Minimap">
        <SettingsRow
          label="Show minimap"
          description="A zoomed-out sketch of the file on the editor's right edge. Hidden on narrow screens."
          htmlFor="settings-editor-minimap"
          keywords="minimap overview scrollbar"
          inline
        >
          <Switch
            id="settings-editor-minimap"
            checked={prefs.minimap}
            onCheckedChange={() => togglePreference("minimap")}
          />
        </SettingsRow>
        {MINIMAP_CHOICES.map(({ key, label, description, options }) => (
          <SettingsRow
            key={key}
            label={label}
            description={description}
            keywords="minimap"
            inline
          >
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              aria-label={`Minimap: ${label}`}
              disabled={!prefs.minimap}
              value={prefs[key]}
              onValueChange={(value) =>
                value && setPreference(key, value as never)
              }
            >
              {options.map((option) => (
                <ToggleGroupItem
                  key={option.value}
                  value={option.value}
                  className="px-2.5 text-xs pointer-coarse:h-10"
                >
                  {option.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </SettingsRow>
        ))}
      </SettingsGroup>

      <SettingsGroup title="Autocomplete">
        <SettingsRow
          wide
          label="Delay"
          description="How long to wait after typing before suggesting."
        >
          <div className="flex w-full items-center gap-3 @md:w-56">
            <Slider
              aria-label="Autocomplete delay"
              min={AUTOCOMPLETE_DELAY_RANGE.min}
              max={AUTOCOMPLETE_DELAY_RANGE.max}
              step={AUTOCOMPLETE_DELAY_RANGE.step}
              value={[prefs.autocompleteDelay]}
              onValueChange={([value]) =>
                setPreference("autocompleteDelay", value)
              }
              className="flex-1 pointer-coarse:py-3"
            />
            <span className="text-muted-foreground w-14 text-right font-mono text-xs tabular-nums">
              {prefs.autocompleteDelay} ms
            </span>
          </div>
        </SettingsRow>
      </SettingsGroup>

      <div className="flex justify-end">
        <Button variant="ghost" size="sm" onClick={reset}>
          Reset editor defaults
        </Button>
      </div>
    </div>
  );
};
