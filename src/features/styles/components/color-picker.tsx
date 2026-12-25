"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { HexInput } from "@/features/visual-edit/components/hex-input";
import { SwatchGrid } from "@/features/visual-edit/components/swatch-grid";
import { toHex } from "@/features/visual-edit/lib/color";
import {
  projectSwatches,
  type Swatch,
} from "@/features/visual-edit/lib/swatches";

import {
  endPicking,
  pickedRect,
  previewColor,
  spellColor,
} from "../extensions/colors";
import { parseColor, toHexText, type Rgba } from "../lib/color-text";
import { useColorPicker, type ColorPick } from "../store/use-color-picker";
import { requestStylesheets, useStylesStore } from "../store/use-styles-store";

const MAX_SWATCHES = 40;

/** The project's own colours, once its stylesheets are read. */
const useProjectColors = () => {
  const [swatches, setSwatches] = useState<Swatch[]>([]);
  const session = useStylesStore((store) => store.session);
  useEffect(requestStylesheets, []);
  useEffect(() => {
    if (!session) return;
    let current = true;
    const read = async () => {
      const theme = await session.call("themeValues").catch(() => null);
      if (!current) return;
      const { own } = projectSwatches(session.sheets(), theme?.colors ?? []);
      setSwatches(own.slice(0, MAX_SWATCHES));
    };
    void read();
    const stop = session.subscribe(() => void read());
    return () => {
      current = false;
      stop();
    };
  }, [session]);
  return swatches;
};

/** Points at the colour's place in the text, also while that scrolls. */
const anchorTo = ({ view }: ColorPick) => {
  let last = new DOMRect();
  return {
    contextElement: view.scrollDOM,
    getBoundingClientRect: () => (last = pickedRect(view) ?? last),
  };
};

const Picker = ({ pick }: { pick: ColorPick }) => {
  const [color, setColor] = useState<Rgba>(pick.color.rgba);
  const [anchor] = useState(() => ({ current: anchorTo(pick) }));
  const cancelled = useRef(false);
  const swatches = useProjectColors();

  const change = (next: Rgba) => {
    setColor(next);
    previewColor(next);
  };
  /** A hex code of six digits says nothing about the opacity. */
  const changeTo = (css: string) => {
    const next = parseColor(toHex(css) ?? css)?.rgba;
    if (!next) return;
    const { alpha } = /^#[\da-f]{6}$/i.test(css) ? color : next;
    change({ ...next, alpha });
  };
  const close = () => {
    if (endPicking(cancelled.current ? null : color)) return;
    toast.error("The code changed in the meantime. Try again.");
  };

  const hex = toHexText({ ...color, alpha: 1 });
  const text = spellColor(color);
  const selected = swatches.find(
    ({ value: { css } }) => toHex(css) === toHexText(color),
  );
  const percent = Math.round(color.alpha * 100);

  return (
    <Popover open onOpenChange={(open) => !open && close()}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        align="start"
        aria-label={`Change the colour ${pick.text}`}
        className="flex max-h-[min(24rem,var(--radix-popover-content-available-height))] w-60 flex-col gap-3 overflow-y-auto p-3 pointer-coarse:w-[min(20rem,calc(100vw-1.5rem))]"
        onEscapeKeyDown={() => {
          cancelled.current = true;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          pick.view.focus();
        }}
        onKeyDown={(event) => {
          if (
            event.key !== "Enter" ||
            !(event.target instanceof HTMLInputElement)
          )
            return;
          event.preventDefault();
          close();
        }}
      >
        <HexInput
          hex={hex}
          label="colour"
          onChange={({ css }) => changeTo(css)}
          onEnd={() => undefined}
        />
        <div className="flex h-7 items-center gap-3 pointer-coarse:h-10">
          <span className="text-muted-foreground text-xs">Opacity</span>
          <Slider
            aria-label="Opacity"
            value={[percent]}
            onValueChange={([value]) =>
              change({ ...color, alpha: value / 100 })
            }
          />
          <span className="w-9 shrink-0 text-right font-mono text-xs tabular-nums">
            {percent}%
          </span>
        </div>
        {swatches.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <p className="label-micro text-faint-foreground">Project</p>
            <SwatchGrid
              label="The project's colours"
              swatches={swatches}
              columns={8}
              selected={selected?.name ?? null}
              onSelect={({ value }) => changeTo(value.css)}
            />
          </div>
        )}
        <output
          aria-label="In the code"
          className="text-muted-foreground border-t pt-2 font-mono text-xs break-all"
        >
          {text}
        </output>
      </PopoverContent>
    </Popover>
  );
};

/** Changes the colour whose swatch was clicked in the editor. */
export const ColorPicker = () => {
  const pick = useColorPicker((store) => store.pick);
  const [seen, setSeen] = useState<{ pick: ColorPick | null; key: number }>({
    pick: null,
    key: 0,
  });
  if (pick !== seen.pick) setSeen({ pick, key: seen.key + 1 });
  return pick && <Picker key={seen.key} pick={pick} />;
};
