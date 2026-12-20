import {
  FilePlus2Icon,
  FolderIcon,
  SearchIcon,
  SparklesIcon,
} from "lucide-react";
import { FaGithub } from "react-icons/fa";

import { SHORTCUT_GROUPS } from "@/features/marketing/lib/content";
import { cn } from "@/lib/utils";

import { Section, SPLIT, SPLIT_PICTURE, SPLIT_TEXT } from "./section";

const Keycap = ({ children }: { children: React.ReactNode }) => (
  <kbd className="bg-card inline-flex h-7 min-w-7 items-center justify-center rounded-sm border border-b-2 px-1.5 font-mono text-[12px] font-medium">
    {children}
  </kbd>
);

const PALETTE_PROJECTS = [
  { name: "brave-teal-otter", updated: "2 min ago" },
  { name: "landing-page", updated: "yesterday" },
  { name: "habit-tracker", updated: "4 days ago" },
];

/** The palette's own actions and their dashboard shortcuts (README). */
const PALETTE_ACTIONS = [
  { label: "New blank project", icon: FilePlus2Icon, keys: "⌘ J" },
  { label: "Generate from prompt", icon: SparklesIcon, keys: "⌘ ⇧ J" },
  { label: "Import from GitHub", icon: FaGithub, keys: "⌘ I" },
];

const PaletteRow = ({
  active,
  children,
}: {
  active?: boolean;
  children: React.ReactNode;
}) => (
  <div
    className={cn(
      "flex h-9 items-center gap-2.5 rounded-sm px-2.5",
      active && "bg-muted text-foreground keel-left",
    )}
  >
    {children}
  </div>
);

/** The dashboard's ⌘K command palette, as a still. */
const PaletteShot = () => (
  <div
    role="img"
    aria-label="The command palette: search, three projects and the New, Generate and Import actions with their shortcuts"
    className="bg-popover flex flex-col overflow-hidden rounded-lg border text-[13px] select-none"
  >
    <div className="flex h-11 items-center gap-2.5 border-b px-3.5">
      <SearchIcon className="text-muted-foreground size-4 stroke-[1.5]" />
      <span className="text-muted-foreground">
        Search projects and actions…
      </span>
      <span className="text-muted-foreground ml-auto font-mono text-[11px]">
        ⌘ K
      </span>
    </div>
    <div className="flex flex-col gap-0.5 p-1.5">
      <p className="label-micro px-2.5 pt-2 pb-1.5">Projects</p>
      {PALETTE_PROJECTS.map(({ name, updated }, index) => (
        <PaletteRow key={name} active={index === 0}>
          <FolderIcon className="text-muted-foreground size-4 stroke-[1.5]" />
          <span className="truncate">{name}</span>
          <span className="text-muted-foreground ml-auto font-mono text-[11px] tabular-nums">
            {updated}
          </span>
        </PaletteRow>
      ))}
    </div>
    <div className="flex flex-col gap-0.5 border-t p-1.5">
      <p className="label-micro px-2.5 pt-2 pb-1.5">Actions</p>
      {PALETTE_ACTIONS.map(({ label, icon: Icon, keys }) => (
        <PaletteRow key={label}>
          <Icon className="text-muted-foreground size-4" />
          <span>{label}</span>
          <span className="text-muted-foreground ml-auto font-mono text-[11px]">
            {keys}
          </span>
        </PaletteRow>
      ))}
    </div>
  </div>
);

export const KeyboardSection = () => (
  <Section
    id="keyboard"
    index="06"
    name="Keyboard"
    readout="⌘ is Ctrl on Windows and Linux"
    title="Keyboard shortcuts for every main action"
  >
    <div className={SPLIT}>
      <div className={cn(SPLIT_TEXT, "gap-7")}>
        <p className="text-foreground/80 text-base leading-relaxed text-pretty">
          On the dashboard, ⌘K opens the command palette: jump to a project, or
          start one blank, from a prompt or from GitHub.
        </p>
        {SHORTCUT_GROUPS.map(({ where, shortcuts }) => (
          <div key={where}>
            <h3 className="text-[15px] font-semibold">{where}</h3>
            <ul className="mt-2 border-t">
              {shortcuts.map(({ keys, action }) => (
                <li
                  key={action}
                  className="flex min-h-11 items-center justify-between gap-6 border-b py-1.5"
                >
                  <span className="text-foreground/80 text-sm">{action}</span>
                  <span className="flex shrink-0 gap-1">
                    {keys.map((key) => (
                      <Keycap key={key}>{key}</Keycap>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className={SPLIT_PICTURE}>
        <PaletteShot />
      </div>
    </div>
  </Section>
);
