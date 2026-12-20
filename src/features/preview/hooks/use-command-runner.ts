import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useMutation, useQuery } from "convex/react";
import ky from "ky";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { RUNNER_HEARTBEAT_MS } from "../../../../convex/lib/commands";
import type { CommandResult, PreviewRuntime } from "../lib/preview-runtime";

/** Live output reaches the work log at most this often. */
const OUTPUT_REPORT_MS = 1_500;
/**
 * A tab whose container is not up yet waits this long before claiming, so a
 * tab that already booted one (e.g. with the Preview open) runs the command.
 */
const COLD_CLAIM_DELAY_MS = 1_500;

const completeCommand = (commandId: Id<"commands">, result: CommandResult) =>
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

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const subscribeNoop = () => () => {};

/** `window.crossOriginIsolated`; false during SSR so nothing registers early. */
const useIsolatedClient = () =>
  useSyncExternalStore(
    subscribeNoop,
    () => window.crossOriginIsolated,
    () => false,
  );

/**
 * Makes this tab a command runner for the project whenever it is open in a
 * cross-origin isolated page: heart-beats so the agent knows commands can
 * run, and on the first queued command lazily loads the WebContainer runtime
 * (shared with the Preview pane), boots it in the background, claims each
 * command, runs it (output streams to the terminal and the work log) and
 * reports the result back to the waiting agent.
 *
 * Returns the runtime once it was loaded, for a terminal view; null before.
 */
export const useCommandRunner = (projectId: Id<"projects">) => {
  const isolated = useIsolatedClient();
  const heartbeat = useMutation(api.commands.heartbeat);
  const claim = useMutation(api.commands.claim);
  const reportOutput = useMutation(api.commands.reportOutput);
  const queued = useQuery(
    api.commands.listQueued,
    isolated ? { projectId } : "skip",
  );

  // The runtime is only loaded once the agent actually queues a command.
  const [wanted, setWanted] = useState(false);
  if (!wanted && queued && queued.length > 0) setWanted(true);

  const [runtime, setRuntime] = useState<PreviewRuntime | null>(null);
  const project = useQuery(
    api.projects.getById,
    wanted ? { id: projectId } : "skip",
  );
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

  const installCommand = project?.settings?.installCommand;
  const devCommand = project?.settings?.devCommand;
  const settingsLoaded = project !== undefined;

  useEffect(() => {
    if (!runtime || !settingsLoaded) return;
    runtime.configure({ installCommand, devCommand });
  }, [runtime, settingsLoaded, installCommand, devCommand]);

  // Boots in the background (no dev server) and keeps files in sync.
  useEffect(() => {
    if (runtime && files && settingsLoaded) runtime.prepare(files);
  }, [runtime, files, settingsLoaded]);

  useEffect(() => {
    if (!runtime || !queued) return;
    for (const { _id: commandId, command } of queued) {
      if (seen.current.has(commandId)) continue;
      seen.current.add(commandId);

      void (async () => {
        try {
          if (!runtime.getSnapshot().canRunCommands) {
            await sleep(COLD_CLAIM_DELAY_MS);
          }
          if (!(await claim({ commandId }))) return;
          await runtime.whenRunnable();
          const reporter = createThrottledReporter((output) => {
            reportOutput({ commandId, output }).catch(() => undefined);
          });
          const result = await runtime.runCommand(command, reporter.push);
          reporter.stop();
          await completeCommand(commandId, result);
        } catch (error) {
          console.error("[command-runner] command failed to report", error);
        }
      })();
    }
  }, [runtime, queued, claim, reportOutput]);

  return runtime;
};
