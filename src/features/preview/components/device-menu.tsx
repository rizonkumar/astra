"use client";

import {
  MaximizeIcon,
  MonitorIcon,
  RotateCwSquareIcon,
  ScalingIcon,
  SmartphoneIcon,
  TabletIcon,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { isComposingKey } from "@/features/keybindings/use-shortcuts";
import { IconButton } from "@/features/projects/components/workspace/icon-button";
import { handleRadiogroupKeyDown } from "@/lib/tablist";
import { cn } from "@/lib/utils";

import {
  canRotate,
  DEVICE_SIZES,
  MAX_SIDE,
  MIN_SIDE,
  pageSize,
  type PreviewDevice,
} from "../lib/preview-devices";
import { usePreviewSize } from "../store/use-preview-size";

const DEVICES: { id: PreviewDevice; label: string; icon: LucideIcon }[] = [
  { id: "responsive", label: "Fill the pane", icon: MaximizeIcon },
  { id: "phone", label: DEVICE_SIZES.phone.label, icon: SmartphoneIcon },
  { id: "tablet", label: DEVICE_SIZES.tablet.label, icon: TabletIcon },
  { id: "desktop", label: DEVICE_SIZES.desktop.label, icon: MonitorIcon },
  { id: "custom", label: "Custom", icon: ScalingIcon },
];

const describeSize = (size: ReturnType<typeof pageSize>) => {
  if (!size) return null;
  return size.height === null
    ? `${size.width} wide`
    : `${size.width} × ${size.height}`;
};

/** A side of the page, taken on Enter or when leaving the field. */
const SideField = ({
  label,
  side,
  onChange,
}: {
  label: string;
  /** Null while the page fills the height there is. */
  side: number | null;
  onChange: (side: number) => void;
}) => {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    setDraft(null);
    const typed = Number(draft);
    if (draft?.trim() && Number.isFinite(typed) && typed !== side) {
      onChange(typed);
    }
  };
  return (
    <label className="text-muted-foreground flex min-w-0 flex-1 flex-col gap-1 text-xs">
      {label}
      <Input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="Fills"
        title={`${MIN_SIDE} to ${MAX_SIDE} pixels`}
        value={draft ?? side ?? ""}
        onChange={(event) =>
          setDraft(event.target.value.replace(/\D/g, "").slice(0, 5))
        }
        onFocus={(event) => event.currentTarget.select()}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || isComposingKey(event.nativeEvent))
            return;
          event.preventDefault();
          commit();
        }}
        className="h-7 px-2 font-mono tabular-nums"
      />
    </label>
  );
};

/** The size the app is shown at: a device's, either way up, or any other. */
export const DeviceMenu = ({
  className,
}: {
  /** For hiding it where there is no room; never while a size is set. */
  className?: string;
}) => {
  const size = usePreviewSize(
    useShallow(({ device, rotated, width, height }) => ({
      device,
      rotated,
      width,
      height,
    })),
  );
  const { setDevice, rotate, setCustom } = usePreviewSize.getState();
  const [open, setOpen] = useState(false);
  const { device } = size;
  const current = DEVICES.find(({ id }) => id === device) ?? DEVICES[0];
  const page = pageSize(size);
  const shown = page ?? size;
  const turns = canRotate(device);

  return (
    // Modal, so a click on the app's frame closes it too.
    <Popover modal open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Screen size: ${[current.label, describeSize(page)]
                .filter(Boolean)
                .join(", ")}`}
              className={cn(
                "text-muted-foreground hover:text-foreground size-7 rounded-sm",
                device === "responsive"
                  ? className
                  : "bg-muted text-foreground",
              )}
            >
              <current.icon strokeWidth={1.5} />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Screen size</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" aria-label="Screen size" className="w-60 p-1">
        <div
          role="radiogroup"
          aria-label="Screen size"
          onKeyDown={handleRadiogroupKeyDown}
        >
          {DEVICES.map(({ id, label, icon: Icon }) => {
            const isOn = id === device;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={isOn}
                tabIndex={isOn ? 0 : -1}
                onClick={() => {
                  setDevice(id);
                  // A custom size is still to be typed.
                  if (id !== "custom") setOpen(false);
                }}
                className={cn(
                  "focus-visible:outline-ring flex h-8 w-full items-center gap-2 rounded-sm px-2 text-left text-[13px] transition-colors duration-(--duration-fast) outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 pointer-coarse:h-10",
                  isOn ? "bg-muted text-foreground" : "hover:bg-muted/60",
                )}
              >
                <Icon
                  aria-hidden
                  className="text-muted-foreground size-4 shrink-0 stroke-[1.5]"
                />
                {label}
                <span className="text-muted-foreground ml-auto font-mono text-[11px] tabular-nums">
                  {describeSize(pageSize({ ...size, device: id }))}
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-1 flex items-end gap-1.5 border-t p-2">
          <SideField
            label="Width"
            side={shown.width}
            onChange={(width) =>
              setCustom({ width, height: shown.height ?? size.height })
            }
          />
          <SideField
            label="Height"
            side={shown.height}
            onChange={(height) => setCustom({ width: shown.width, height })}
          />
          <IconButton
            label="Rotate"
            onClick={rotate}
            disabled={!turns}
            disabledReason="for a phone, tablet or custom size"
          >
            <RotateCwSquareIcon strokeWidth={1.5} />
          </IconButton>
        </div>
      </PopoverContent>
    </Popover>
  );
};
