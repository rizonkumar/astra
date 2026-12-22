"use client";

import {
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  useCloseOverlay,
  WorkbenchCommand,
  WorkbenchDialog,
} from "@/features/workbench/components/workbench-dialog";

import { applyFix } from "../lib/refactor";
import { useIntelStore, type QuickFix } from "../store/use-intel-store";

const WHOLE_FILE = "Whole file";

const Fixes = ({ items }: { items: QuickFix[] }) => {
  const close = useCloseOverlay();
  const groups = new Map<string, { fix: QuickFix; index: number }[]>();
  items.forEach((fix, index) => {
    const heading = fix.problem?.split("\n")[0] ?? WHOLE_FILE;
    groups.set(heading, [...(groups.get(heading) ?? []), { fix, index }]);
  });

  return (
    <WorkbenchCommand>
      <CommandInput
        autoFocus
        placeholder="Choose a fix"
        aria-label="Filter fixes"
      />
      <CommandList>
        <CommandEmpty>No fixes match.</CommandEmpty>
        {[...groups].map(([heading, fixes]) => (
          <CommandGroup
            key={heading}
            heading={
              <span className="block truncate tracking-normal normal-case">
                {heading}
              </span>
            }
          >
            {fixes.map(({ fix, index }) => (
              <CommandItem
                key={index}
                value={`${fix.title} ${index}`}
                onSelect={() =>
                  close(() => applyFix(fix), { movesFocus: true })
                }
              >
                <span className="truncate">{fix.title}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </WorkbenchCommand>
  );
};

/** ⌥⌘.: fixes for the problems on the cursor's line, and for the file's imports. */
export const QuickFixDialog = () => {
  const fixes = useIntelStore((store) => store.fixes);
  return (
    <WorkbenchDialog
      overlay="quickFix"
      title="Quick fix"
      description="Choose a fix to apply"
      className="sm:max-w-lg"
    >
      {fixes && <Fixes items={fixes.items} />}
    </WorkbenchDialog>
  );
};
