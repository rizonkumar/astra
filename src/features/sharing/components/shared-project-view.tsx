"use client";

import { useQuery } from "convex/react";
import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { LogoMark, Wordmark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import { api } from "../../../../convex/_generated/api";
import {
  entryPath,
  groupByParent,
  pickInitialFile,
  type SharedEntryId,
} from "../lib/file-tree";
import { CloneButton } from "./clone-button";
import { SharedFileTree } from "./shared-file-tree";
import { SharedFileView } from "./shared-file-view";

const InactiveLink = () => (
  <main className="bg-background flex min-h-dvh items-center px-6 py-16">
    <div className="mx-auto w-full max-w-md">
      <Link href="/" aria-label="Flint home" className="inline-flex rounded-sm">
        <Wordmark className="text-2xl" />
      </Link>
      <p className="label-micro mt-10">Shared project</p>
      <h1 className="font-display mt-3 text-3xl font-semibold tracking-[-0.02em]">
        This link is no longer active
      </h1>
      <p className="text-muted-foreground mt-3 text-[15px] leading-relaxed">
        The owner turned off sharing for this project. Ask them for a new link.
      </p>
      <Button size="lg" className="mt-8" asChild>
        <Link href="/">Open Flint</Link>
      </Button>
    </div>
  </main>
);

const TreeSkeleton = () => (
  <div className="flex flex-col gap-2.5 p-3" aria-hidden>
    {[60, 45, 70, 50, 40].map((width) => (
      <Skeleton key={width} className="h-3" style={{ width: `${width}%` }} />
    ))}
  </div>
);

/** Public read-only view of a shared project: file tree and code. */
export const SharedProjectView = ({
  token,
  initialName,
}: {
  token: string;
  initialName: string;
}) => {
  const shared = useQuery(api.sharing.getShared, { token });
  const [selectedId, setSelectedId] = useState<SharedEntryId>();
  const [expanded, setExpanded] = useState<ReadonlySet<SharedEntryId>>(
    () => new Set(),
  );
  const [mobilePane, setMobilePane] = useState<"files" | "code">("code");

  const tree = useMemo(() => {
    if (!shared) return null;
    const childrenOf = groupByParent(shared.entries);
    const byId = new Map(shared.entries.map((entry) => [entry._id, entry]));
    return { childrenOf, byId, initialId: pickInitialFile(childrenOf) };
  }, [shared]);

  if (shared === null) return <InactiveLink />;

  const activeId =
    selectedId && tree?.byId.has(selectedId) ? selectedId : tree?.initialId;
  const activeEntry = activeId ? tree?.byId.get(activeId) : undefined;
  const activePath =
    activeEntry && tree ? entryPath(activeEntry, tree.byId) : "";
  const showCode = mobilePane === "code" && activeEntry !== undefined;

  const toggleFolder = (id: SharedEntryId) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const selectFile = (id: SharedEntryId) => {
    setSelectedId(id);
    setMobilePane("code");
  };

  return (
    <div className="bg-background flex h-dvh flex-col">
      <header className="bg-sidebar flex h-12 shrink-0 items-center gap-2 border-b px-2 sm:h-10">
        <Link
          href="/"
          aria-label="Open Flint"
          className="hover:bg-muted flex size-7 shrink-0 items-center justify-center rounded-sm transition-colors duration-(--duration-fast)"
        >
          <LogoMark className="size-4.5" />
        </Link>
        <span aria-hidden className="text-muted-foreground/60 select-none">
          /
        </span>
        <h1 className="min-w-0 truncate text-[13px] font-medium">
          {shared?.name ?? initialName}
        </h1>
        <span className="label-micro shrink-0 rounded-sm border px-1.5 py-1">
          Read-only
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            asChild
            className="hidden sm:inline-flex"
          >
            <Link href="/">Open Flint</Link>
          </Button>
          <CloneButton token={token} />
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="Files"
          className={cn(
            "bg-sidebar min-h-0 w-full shrink-0 overflow-y-auto border-r py-1 md:block md:w-64",
            showCode && "hidden",
          )}
        >
          {tree ? (
            <SharedFileTree
              childrenOf={tree.childrenOf}
              expanded={expanded}
              selectedId={activeId}
              onToggleFolder={toggleFolder}
              onSelectFile={selectFile}
            />
          ) : (
            <TreeSkeleton />
          )}
          {shared?.truncated ? (
            <p className="text-muted-foreground px-3 py-2 text-xs">
              Large project: only the first files are listed.
            </p>
          ) : null}
        </nav>

        <main
          className={cn(
            "min-w-0 flex-1 flex-col",
            showCode ? "flex" : "hidden md:flex",
          )}
        >
          {activeEntry && tree && activeId ? (
            <>
              <div className="flex h-9 shrink-0 items-center gap-1 border-b px-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="md:hidden"
                  onClick={() => setMobilePane("files")}
                >
                  <ArrowLeftIcon />
                  Files
                </Button>
                <span
                  className="text-muted-foreground min-w-0 truncate px-1 font-mono text-xs"
                  title={activePath}
                >
                  {activePath}
                </span>
              </div>
              <div className="min-h-0 flex-1 overflow-hidden">
                <SharedFileView
                  key={activeId}
                  token={token}
                  fileId={activeId}
                />
              </div>
            </>
          ) : (
            <p className="text-muted-foreground m-auto px-6 text-center text-[13px]">
              {tree ? "Pick a file to read it." : ""}
            </p>
          )}
        </main>
      </div>
    </div>
  );
};
