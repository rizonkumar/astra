import { useEffect, useRef, useState } from "react";
import {
  useConvex,
  useMutation,
  useQuery,
  type ConvexReactClient,
} from "convex/react";
import type { FunctionReturnType } from "convex/server";
import ky from "ky";

import { useRuntimeConfig } from "@/features/env/hooks/use-runtime-config";
import { useProjectAccess } from "@/features/members/hooks/use-project-access";

import { api } from "../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../convex/_generated/dataModel";
import { RUNNER_HEARTBEAT_MS } from "../../../../convex/lib/commands";
import type { BranchLayerRow } from "../lib/branch-workspace";
import type { ViewResult } from "../lib/agent-view";
import type { CommandResult, PreviewRuntime } from "../lib/preview-runtime";
import { useCrossOriginIsolated } from "./use-cross-origin-isolated";

/** Live output reaches the work log at most this often. */
const OUTPUT_REPORT_MS = 1_500;
/**
 * A tab whose container is not up yet waits this long before claiming, so a
 * tab that already booted one (e.g. with the Preview open) runs the command.
 */
const COLD_CLAIM_DELAY_MS = 1_500;

const completeCommand = (commandId: Id<"commands">, result: ViewResult) =>
  ky.post("/api/commands/complete", {
    json: { commandId, ...result },
    retry: { limit: 2, methods: ["post"] },
  });

/** Sends the latest value at most once per `OUTPUT_REPORT_MS`. */
const createThrottledReporter = (send: (output: string) => void) => {
  let latest = "";
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    push: (output: string) => {
      latest = output;
      timer ??= setTimeout(() => {
        timer = null;
        send(latest);
      }, OUTPUT_REPORT_MS);
    },
    stop: () => {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
};

const LAYER_PAGE = 100;

/** A branch as it is right now: its name and every changed path. */
const loadBranch = async (
  convex: ConvexReactClient,
  branchId: Id<"branches">,
) => {
  const branch = await convex.query(api.branches.get, { branchId });
  const layer: BranchLayerRow[] = [];
  let cursor: string | null = null;
  for (;;) {
    const result: FunctionReturnType<typeof api.branches.layer> =
      await convex.query(api.branches.layer, {
        branchId,
        paginationOpts: { numItems: LAYER_PAGE, cursor },
      });
    layer.push(...result.page);
    if (result.isDone) break;
    cursor = result.continueCursor;
  }
  return { ref: { id: branchId, name: branch?.name ?? "branch" }, layer };
};

/** Kinds of commands this version runs besides shell commands. */
const KINDS = ["check", "view", "steps"];

/**
 * A type check reads files and needs no container, only its packages when it
 * is there, so one never boots it.
 */
const runCheck = async (
  convex: ConvexReactClient,
  command: Doc<"commands">,
): Promise<CommandResult> => {
  const { checkAgentChanges } = await import("../lib/agent-check");
  return checkAgentChanges(
    convex,
    command,
    async () => (await loadBranch(convex, command.branchId!)).layer,
  );
};

/** Takes a look at the running app, starting it when the command may. */
const runView = async (
  convex: ConvexReactClient,
  runtime: PreviewRuntime,
  command: Doc<"commands">,
) => {
  const { viewForAgent } = await import("../lib/agent-view");
  return viewForAgent(convex, runtime, command, () =>
    loadBranch(convex, command.branchId!),
  );
};

/** Whether a command is worth booting the container for. */
const needsContainer = ({ kind, view }: Doc<"commands">) =>
  !kind || (kind === "view" && view?.start === true);

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Makes this tab a command runner for the project whenever it is open in a
 * cross-origin isolated page: heart-beats so the agent knows commands can
 * run, and on the first queued command lazily loads the WebContainer runtime
 * (shared with the Preview pane), boots it in the background, claims each
 * command, runs it against main or its thread's branch (output streams to
 * the terminal and the work log) and reports the result back to the waiting
 * agent. The agent's type checks and looks at the preview run here too.
 *
 * Returns the runtime once it was loaded, for a terminal view (null before),
 * and `load` to have it without a command, e.g. to start a preview.
 */
export const useCommandRunner = (projectId: Id<"projects">) => {
  // False during SSR so nothing registers early.
  const crossOriginIsolated = useCrossOriginIsolated(false);
  // Commands run for whoever started the agent, which viewers can't.
  const { role } = useProjectAccess(projectId);
  const isolated =
    crossOriginIsolated && (role === "owner" || role === "editor");
  const convex = useConvex();
  const heartbeat = useMutation(api.commands.heartbeat);
  const claim = useMutation(api.commands.claim);
  const reportOutput = useMutation(api.commands.reportOutput);
  const queued = useQuery(
    api.commands.listQueued,
    isolated ? { projectId } : "skip",
  );

  // The runtime is only loaded once the agent actually queues a command.
  const [wanted, setWanted] = useState(false);
  if (!wanted && queued?.some(needsContainer)) setWanted(true);

  const [runtime, setRuntime] = useState<PreviewRuntime | null>(null);
  const configured = useRuntimeConfig(runtime, projectId, wanted);
  const files = useQuery(api.files.getFiles, wanted ? { projectId } : "skip");
  const seen = useRef(new Set<Id<"commands">>());

  useEffect(() => {
    if (!isolated) return;
    const beat = () => {
      heartbeat({ projectId }).catch(() => undefined);
    };
    beat();
    const interval = setInterval(beat, RUNNER_HEARTBEAT_MS);
    return () => clearInterval(interval);
  }, [isolated, heartbeat, projectId]);

  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    let release: (() => void) | undefined;
    void import("../lib/shared-runtime").then(
      ({ getSharedRuntime, retainSharedRuntime }) => {
        if (cancelled) return;
        release = retainSharedRuntime(projectId);
        setRuntime(getSharedRuntime(projectId));
      },
    );
    return () => {
      cancelled = true;
      release?.();
      setRuntime(null);
    };
  }, [wanted, projectId]);

  // Boots in the background (no dev server) and keeps files in sync.
  useEffect(() => {
    if (runtime && files && configured) runtime.prepare(files);
  }, [runtime, files, configured]);

  useEffect(() => {
    for (const command of queued ?? []) {
      const { _id: commandId, kind } = command;
      if (needsContainer(command) || seen.current.has(commandId)) continue;
      seen.current.add(commandId);

      void (async () => {
        try {
          const { getSharedRuntime } = await import("../lib/shared-runtime");
          const shared = getSharedRuntime(projectId);
          if (!shared.installedFiles()) {
            await sleep(COLD_CLAIM_DELAY_MS);
          }
          if (!(await claim({ commandId, knowsBranches: true, kinds: KINDS })))
            return;
          const result = await (
            kind === "view"
              ? runView(convex, shared, command)
              : runCheck(convex, command)
          ).catch((error): ViewResult => {
            console.error(`[command-runner] ${kind} failed`, error);
            return { exitCode: -1, output: "" };
          });
          await completeCommand(commandId, result);
        } catch (error) {
          console.error(`[command-runner] ${kind} failed to report`, error);
        }
      })();
    }
  }, [queued, claim, convex, projectId]);

  useEffect(() => {
    if (!runtime || !queued) return;
    const runOnBranch = async (
      branchId: Id<"branches">,
      command: string,
      onOutput: (output: string) => void,
    ): Promise<CommandResult> => {
      try {
        const { ref, layer } = await loadBranch(convex, branchId);
        return await runtime.runBranchCommand(ref, layer, command, onOutput);
      } catch (error) {
        console.error("[command-runner] couldn't load the branch", error);
        return { exitCode: 1, output: "Couldn't load the branch's files." };
      }
    };
    for (const row of queued) {
      const { _id: commandId, command, branchId, kind } = row;
      if (!needsContainer(row) || seen.current.has(commandId)) continue;
      seen.current.add(commandId);

      void (async () => {
        try {
          if (!runtime.getSnapshot().canRunCommands) {
            await sleep(COLD_CLAIM_DELAY_MS);
          }
          if (!(await claim({ commandId, knowsBranches: true, kinds: KINDS })))
            return;
          if (kind === "view") {
            const result = await runView(convex, runtime, row).catch(
              (error): ViewResult => {
                console.error("[command-runner] view failed", error);
                return { exitCode: -1, output: "" };
              },
            );
            await completeCommand(commandId, result);
            return;
          }
          await runtime.whenRunnable();
          const reporter = createThrottledReporter((output) => {
            reportOutput({ commandId, output }).catch(() => undefined);
          });
          const result = branchId
            ? await runOnBranch(branchId, command, reporter.push)
            : await runtime.runCommand(command, reporter.push);
          reporter.stop();
          await completeCommand(commandId, result);
        } catch (error) {
          console.error("[command-runner] command failed to report", error);
        }
      })();
    }
  }, [runtime, queued, claim, reportOutput, convex]);

  return { runtime, load: () => setWanted(true) };
};
