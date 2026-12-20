"use client";

import { useQuery } from "convex/react";
import { FolderIcon, PlusIcon } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { api } from "../../../../convex/_generated/api";
import { useNow } from "../hooks/use-now";
import { shortRelativeTime } from "../lib/relative-time";
import { agentHref } from "../lib/routes";
import { AgentHeader } from "./agent-header";

/** `/agent` with no project picked: choose a project to start a thread in. */
export const AgentHome = () => {
  const projects = useQuery(api.projects.get);
  const now = useNow();

  return (
    <>
      <AgentHeader project={null} />
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-12 sm:px-6">
          <div className="flex flex-col gap-2">
            <h1 className="font-display text-[27px] font-semibold tracking-[-0.02em]">
              Pick a project
            </h1>
            <p className="text-muted-foreground text-[15px]">
              Threads run against one project. Choose where the agent should
              work, or open a thread from the sidebar.
            </p>
          </div>

          {projects === undefined ? (
            <div className="flex flex-col gap-2" aria-hidden>
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : projects.length === 0 ? (
            <Button asChild className="self-start">
              <Link href="/">
                <PlusIcon />
                Create a project
              </Link>
            </Button>
          ) : (
            <ul className="border-border divide-border flex flex-col divide-y rounded-lg border">
              {projects.map((project) => (
                <li key={project._id}>
                  <Link
                    href={agentHref(project._id)}
                    className="hover:bg-muted focus-visible:outline-ring flex min-h-10 items-center gap-2.5 px-3 py-2 text-[13px] transition-colors duration-(--duration-fast) focus-visible:outline-2 focus-visible:-outline-offset-2"
                  >
                    <FolderIcon
                      aria-hidden
                      className="text-muted-foreground size-4"
                    />
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {project.name}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      New thread
                    </span>
                    <span className="text-muted-foreground w-12 text-right font-mono text-[11px] tabular-nums">
                      {shortRelativeTime(project.updatedAt, now)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
    </>
  );
};
