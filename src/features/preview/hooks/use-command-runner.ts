import { useEffect, useRef } from "react";
import { useMutation, useQuery } from "convex/react";
import ky from "ky";

import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { RUNNER_HEARTBEAT_MS } from "../../../../convex/lib/commands";
import type { CommandResult, PreviewRuntime } from "../lib/preview-runtime";

/** Live output reaches the work log at most this often. */
const OUTPUT_REPORT_MS = 1_500;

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

interface UseCommandRunnerOptions {
  projectId: Id<"projects">;
  runtime: PreviewRuntime;
  /** The container is booted and installed; this tab can take commands. */
  enabled: boolean;
}

/**
 * Makes this tab the project's command runner while its container is ready:
 * heart-beats so the agent knows commands can run, claims queued agent
 * commands, runs them in the container (output streams to the terminal and
 * the work log) and reports each result back to the waiting agent.
 */
export const useCommandRunner = ({
  projectId,
  runtime,
  enabled,
}: UseCommandRunnerOptions) => {
  const heartbeat = useMutation(api.commands.heartbeat);
  const claim = useMutation(api.commands.claim);
  const reportOutput = useMutation(api.commands.reportOutput);
  const queued = useQuery(
    api.commands.listQueued,
    enabled ? { projectId } : "skip",
  );
  const seen = useRef(new Set<Id<"commands">>());

  useEffect(() => {
    if (!enabled) return;
    const beat = () => {
      heartbeat({ projectId }).catch(() => undefined);
    };
    beat();
    const interval = setInterval(beat, RUNNER_HEARTBEAT_MS);
    return () => clearInterval(interval);
  }, [enabled, heartbeat, projectId]);

  useEffect(() => {
    if (!enabled || !queued) return;
    for (const { _id: commandId, command } of queued) {
      if (seen.current.has(commandId)) continue;
      seen.current.add(commandId);

      void (async () => {
        try {
          if (!(await claim({ commandId }))) return;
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
  }, [enabled, queued, claim, reportOutput, runtime]);
};
