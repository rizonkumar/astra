"use client";

import { BookmarksDialog } from "@/features/bookmarks/components/bookmarks-dialog";
import { CompareClipboardDialog } from "@/features/editor/components/compare-clipboard-dialog";
import { GoToSymbol } from "@/features/intellisense/components/go-to-symbol";
import { QuickFixDialog } from "@/features/intellisense/components/quick-fix-dialog";
import { ReferencesDialog } from "@/features/intellisense/components/references-dialog";
import { RenameDialog } from "@/features/intellisense/components/rename-dialog";

import type { ActionContext } from "../actions";
import { CommandPalette } from "./command-palette";
import { EditorPreferencesDialog } from "./editor-preferences";
import { GoToLine } from "./go-to-line";
import { QuickOpen } from "./quick-open";
import { ShortcutsSheet } from "./shortcuts-sheet";

/** Every workbench overlay; loaded on demand so none of it is in the initial IDE bundle. */
export const WorkbenchOverlays = ({ context }: { context: ActionContext }) => (
  <>
    <CommandPalette context={context} />
    <QuickOpen projectId={context.projectId} isDesktop={context.isDesktop} />
    <GoToLine projectId={context.projectId} />
    <GoToSymbol projectId={context.projectId} />
    <ReferencesDialog />
    <BookmarksDialog
      projectId={context.projectId}
      isDesktop={context.isDesktop}
    />
    <CompareClipboardDialog />
    <RenameDialog />
    <QuickFixDialog />
    <ShortcutsSheet context={context} />
    <EditorPreferencesDialog />
  </>
);
