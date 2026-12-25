"use client";

import { FileIcon, FolderIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useShallow } from "zustand/react/shallow";

import { FileTypeIcon, FolderTypeIcon } from "@/components/file-type-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  CODE_FONTS,
  CONTRASTS,
  ICON_THEMES,
  LINE_HEIGHT_RANGE,
  UI_FONTS,
  UI_SIZES,
  type AppearancePreferences,
  type ContrastId,
  type IconThemeId,
  type UiSizeId,
} from "@/lib/appearance/options";
import { themesOfKind, type ThemeKind } from "@/lib/themes";
import { cn } from "@/lib/utils";

import { useFontAvailable } from "../hooks/use-font-available";
import { useAppearance } from "../store/use-appearance";
import { SettingsGroup, SettingsRow } from "./settings-row";
import { ThemeGallery } from "./theme-gallery";

const subscribeMotion = (listener: () => void) => {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
};

const TRIGGER = "h-8 w-full text-[13px] @md:w-56 pointer-coarse:h-10";

type ThemeKey = "preferredDarkTheme" | "preferredLightTheme";

/** Sync with OS: which theme to use for each OS appearance. */
const PreferredThemeRow = ({
  kind,
  settingKey,
  value,
}: {
  kind: ThemeKind;
  settingKey: ThemeKey;
  value: string;
}) => {
  const setPreference = useAppearance((state) => state.setPreference);
  const label = kind === "dark" ? "Dark theme" : "Light theme";
  return (
    <SettingsRow
      wide
      label={label}
      description={`Used while your system is in ${kind} mode.`}
    >
      <Select
        value={value}
        onValueChange={(next) => setPreference(settingKey, next)}
      >
        <SelectTrigger aria-label={label} className={TRIGGER}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {themesOfKind(kind).map((theme) => (
            <SelectItem key={theme.id} value={theme.id}>
              {theme.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </SettingsRow>
  );
};

/** A few icons from the set, drawn in the given icon theme. */
const IconSample = ({ theme }: { theme: IconThemeId }) => {
  if (theme === "minimal") {
    return (
      <span
        aria-hidden
        className="text-muted-foreground flex gap-1 max-sm:hidden"
      >
        <FolderIcon className="size-3.5 stroke-[1.5]" />
        <FileIcon className="size-3.5 stroke-[1.5]" />
        <FileIcon className="size-3.5 stroke-[1.5]" />
      </span>
    );
  }
  return (
    <span aria-hidden className="flex gap-1 max-sm:hidden">
      <FolderTypeIcon folderName="src" iconTheme={theme} className="size-3.5" />
      <FileTypeIcon
        fileName="index.tsx"
        iconTheme={theme}
        className="size-3.5"
      />
      <FileTypeIcon
        fileName="styles.css"
        iconTheme={theme}
        className="size-3.5"
      />
    </span>
  );
};

/** A font picker with a "Custom…" option that takes any installed family. */
const FontRows = ({
  label,
  description,
  options,
  fontKey,
  customKey,
  font,
  custom,
}: {
  label: string;
  description: string;
  options: readonly { id: string; label: string; css: string }[];
  fontKey: "uiFont" | "codeFont";
  customKey: "uiFontCustom" | "codeFontCustom";
  font: string;
  custom: string;
}) => {
  const setPreference = useAppearance((state) => state.setPreference);
  const available = useFontAvailable(font === "custom" ? custom : "");
  const id = `settings-${customKey}`;
  return (
    <>
      <SettingsRow label={label} description={description}>
        <Select
          value={font}
          onValueChange={(next) =>
            setPreference(
              fontKey,
              next as AppearancePreferences[typeof fontKey],
            )
          }
        >
          <SelectTrigger aria-label={label} className={TRIGGER}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem
                key={option.id}
                value={option.id}
                style={option.css ? { fontFamily: option.css } : undefined}
              >
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingsRow>
      {font === "custom" && (
        <SettingsRow
          wide
          label="Font family"
          htmlFor={id}
          description={
            <span
              aria-live="polite"
              className={cn(available === false && "text-warning")}
            >
              {available === null
                ? "Any font installed on this device, by its family name."
                : available
                  ? "Installed."
                  : "Not installed, using fallback."}
            </span>
          }
        >
          <Input
            id={id}
            value={custom}
            onChange={(event) => setPreference(customKey, event.target.value)}
            placeholder={
              fontKey === "codeFont" ? "e.g. Berkeley Mono" : "e.g. Söhne"
            }
            spellCheck={false}
            autoComplete="off"
            className="h-8 w-full text-[13px] @md:w-56 pointer-coarse:h-10"
          />
        </SettingsRow>
      )}
    </>
  );
};

/** Colour theme, file icons, fonts and sizes; saved in this browser and applied live. */
export const AppearanceSection = () => {
  const prefs = useAppearance(
    useShallow((state) => ({
      syncWithOs: state.syncWithOs,
      preferredDarkTheme: state.preferredDarkTheme,
      preferredLightTheme: state.preferredLightTheme,
      contrast: state.contrast,
      iconTheme: state.iconTheme,
      uiFont: state.uiFont,
      uiFontCustom: state.uiFontCustom,
      codeFont: state.codeFont,
      codeFontCustom: state.codeFontCustom,
      ligatures: state.ligatures,
      editorLineHeight: state.editorLineHeight,
      uiSize: state.uiSize,
    })),
  );
  const { setPreference, reset } = useAppearance.getState();
  const reducedMotion = useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );

  return (
    <div className="flex flex-col gap-6">
      <SettingsGroup
        title="Colour theme"
        description={
          <>
            Flint Dark and Flint Light are the monochrome defaults.
            <span className="pointer-coarse:hidden">
              {" "}
              Hover or arrow over a theme to preview it; Esc reverts.
            </span>
          </>
        }
      >
        <ThemeGallery />
        <SettingsRow
          label="Sync with OS"
          description="Switch between a light and a dark theme with your system."
          htmlFor="settings-appearance-sync"
          inline
        >
          <Switch
            id="settings-appearance-sync"
            checked={prefs.syncWithOs}
            onCheckedChange={(checked) => setPreference("syncWithOs", checked)}
          />
        </SettingsRow>
        {prefs.syncWithOs && (
          <>
            <PreferredThemeRow
              kind="dark"
              settingKey="preferredDarkTheme"
              value={prefs.preferredDarkTheme}
            />
            <PreferredThemeRow
              kind="light"
              settingKey="preferredLightTheme"
              value={prefs.preferredLightTheme}
            />
          </>
        )}
        <SettingsRow
          label="Contrast"
          description={
            CONTRASTS.find((option) => option.id === prefs.contrast)
              ?.description
          }
        >
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            aria-label="Contrast"
            className="w-full sm:w-auto"
            value={prefs.contrast}
            onValueChange={(value) =>
              value && setPreference("contrast", value as ContrastId)
            }
          >
            {CONTRASTS.map((option) => (
              <ToggleGroupItem
                key={option.id}
                value={option.id}
                className="px-2.5 text-[13px] font-normal max-sm:flex-1 pointer-coarse:h-10"
              >
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="File icons">
        <SettingsRow
          label="Icon theme"
          description={
            ICON_THEMES.find((theme) => theme.id === prefs.iconTheme)
              ?.description
          }
        >
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            aria-label="Icon theme"
            className="w-full sm:w-auto"
            value={prefs.iconTheme}
            onValueChange={(value) =>
              value && setPreference("iconTheme", value as IconThemeId)
            }
          >
            {ICON_THEMES.map((theme) => (
              <ToggleGroupItem
                key={theme.id}
                value={theme.id}
                className="gap-1.5 px-2.5 text-[13px] font-normal max-sm:flex-1 pointer-coarse:h-10"
              >
                <IconSample theme={theme.id} />
                {theme.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Fonts">
        <FontRows
          label="Interface font"
          description="Menus, panels and the agent thread."
          options={UI_FONTS}
          fontKey="uiFont"
          customKey="uiFontCustom"
          font={prefs.uiFont}
          custom={prefs.uiFontCustom}
        />
        <FontRows
          label="Editor and terminal font"
          description="Code, diffs and the terminal."
          options={CODE_FONTS}
          fontKey="codeFont"
          customKey="codeFontCustom"
          font={prefs.codeFont}
          custom={prefs.codeFontCustom}
        />
        <SettingsRow
          label="Font ligatures"
          description="Join character pairs such as => and != where the font supports it."
          htmlFor="settings-appearance-ligatures"
          inline
        >
          <Switch
            id="settings-appearance-ligatures"
            checked={prefs.ligatures}
            onCheckedChange={(checked) => setPreference("ligatures", checked)}
          />
        </SettingsRow>
        <SettingsRow
          wide
          label="Editor line height"
          description="Space between code lines."
        >
          <div className="flex w-full items-center gap-3 @md:w-56">
            <Slider
              aria-label="Editor line height"
              min={LINE_HEIGHT_RANGE.min}
              max={LINE_HEIGHT_RANGE.max}
              step={LINE_HEIGHT_RANGE.step}
              value={[prefs.editorLineHeight]}
              onValueChange={([value]) =>
                setPreference("editorLineHeight", Math.round(value * 10) / 10)
              }
              className="flex-1 pointer-coarse:py-3"
            />
            <span className="text-muted-foreground w-8 text-right font-mono text-xs tabular-nums">
              {prefs.editorLineHeight.toFixed(1)}
            </span>
          </div>
        </SettingsRow>
        <SettingsRow
          label="Interface size"
          description="Scales text and spacing across the app."
        >
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            aria-label="Interface size"
            value={prefs.uiSize}
            onValueChange={(value) =>
              value && setPreference("uiSize", value as UiSizeId)
            }
          >
            {UI_SIZES.map((size) => (
              <ToggleGroupItem
                key={size.id}
                value={size.id}
                className="px-2.5 text-[13px] font-normal pointer-coarse:h-10"
              >
                {size.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Motion">
        <SettingsRow
          label="Reduce motion"
          description="Follows your system setting: shimmer and scale animations turn off."
          inline
        >
          <span className="text-muted-foreground font-mono text-xs">
            {reducedMotion ? "On (system)" : "Off (system)"}
          </span>
        </SettingsRow>
      </SettingsGroup>

      <div className="flex justify-end">
        <Button variant="ghost" size="sm" onClick={reset}>
          Reset appearance
        </Button>
      </div>
    </div>
  );
};
