"use client";

import { MinusIcon, PlusIcon } from "lucide-react";
import { useId, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  AUTOCOMPLETE_DELAY_RANGE,
  FONT_SIZE_RANGE,
  TAB_SIZES,
  useEditorPreferences,
} from "@/features/editor/store/use-editor-preferences";

import { WorkbenchDialog } from "./workbench-dialog";

const Row = ({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) => (
  <div className="flex min-h-7 items-center justify-between gap-4 pointer-coarse:min-h-10">
    <Label htmlFor={htmlFor} className="text-[13px] font-normal">
      {label}
    </Label>
    {children}
  </div>
);

const SwitchRow = ({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
}) => {
  const id = useId();
  return (
    <Row label={label} htmlFor={id}>
      <Switch id={id} checked={checked} onCheckedChange={onToggle} />
    </Row>
  );
};

/** Font, indentation, display toggles and AI autocomplete delay; changes apply live. */
export const EditorPreferencesForm = () => {
  const prefs = useEditorPreferences(
    useShallow(
      ({
        fontSize,
        tabSize,
        wordWrap,
        minimap,
        lineNumbers,
        stickyScroll,
        blame,
        coverage,
        codeIntelligence,
        autocompleteDelay,
      }) => ({
        fontSize,
        tabSize,
        wordWrap,
        minimap,
        lineNumbers,
        stickyScroll,
        blame,
        coverage,
        codeIntelligence,
        autocompleteDelay,
      }),
    ),
  );
  const { setPreference, togglePreference, stepFontSize, reset } =
    useEditorPreferences.getState();
  const delayId = useId();

  return (
    <div className="flex flex-col gap-2">
      <Row label="Font size">
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Decrease font size"
            disabled={prefs.fontSize <= FONT_SIZE_RANGE.min}
            onClick={() => stepFontSize(-1)}
          >
            <MinusIcon />
          </Button>
          <output
            aria-live="polite"
            className="w-10 text-center font-mono text-xs tabular-nums"
          >
            {prefs.fontSize}px
          </output>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Increase font size"
            disabled={prefs.fontSize >= FONT_SIZE_RANGE.max}
            onClick={() => stepFontSize(1)}
          >
            <PlusIcon />
          </Button>
        </div>
      </Row>
      <Row label="Tab size">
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
              className="font-mono text-xs tabular-nums pointer-coarse:h-10"
            >
              {size}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Row>
      <SwitchRow
        label="Word wrap"
        checked={prefs.wordWrap}
        onToggle={() => togglePreference("wordWrap")}
      />
      <SwitchRow
        label="Minimap"
        checked={prefs.minimap}
        onToggle={() => togglePreference("minimap")}
      />
      <SwitchRow
        label="Line numbers"
        checked={prefs.lineNumbers}
        onToggle={() => togglePreference("lineNumbers")}
      />
      <SwitchRow
        label="Sticky scroll"
        checked={prefs.stickyScroll}
        onToggle={() => togglePreference("stickyScroll")}
      />
      <SwitchRow
        label="Who changed each line"
        checked={prefs.blame}
        onToggle={() => togglePreference("blame")}
      />
      <SwitchRow
        label="Test coverage"
        checked={prefs.coverage}
        onToggle={() => togglePreference("coverage")}
      />
      <SwitchRow
        label="Code intelligence"
        checked={prefs.codeIntelligence}
        onToggle={() => togglePreference("codeIntelligence")}
      />
      <div className="flex flex-col gap-2 pt-1">
        <div className="flex items-center justify-between">
          <Label id={delayId} className="text-[13px] font-normal">
            Autocomplete delay
          </Label>
          <span className="text-muted-foreground font-mono text-xs tabular-nums">
            {prefs.autocompleteDelay} ms
          </span>
        </div>
        <Slider
          aria-labelledby={delayId}
          min={AUTOCOMPLETE_DELAY_RANGE.min}
          max={AUTOCOMPLETE_DELAY_RANGE.max}
          step={AUTOCOMPLETE_DELAY_RANGE.step}
          value={[prefs.autocompleteDelay]}
          onValueChange={([value]) => setPreference("autocompleteDelay", value)}
          className="pointer-coarse:py-3"
        />
      </div>
      <div className="flex justify-end border-t pt-2">
        <Button variant="ghost" size="sm" onClick={reset}>
          Reset to defaults
        </Button>
      </div>
    </div>
  );
};

/** The preferences as a dialog, for the command palette and touch devices. */
export const EditorPreferencesDialog = () => (
  <WorkbenchDialog
    overlay="editorPreferences"
    variant="dialog"
    title="Editor"
    description="Saved in this browser and applied as you change them."
    className="sm:max-w-sm"
  >
    <EditorPreferencesForm />
  </WorkbenchDialog>
);
