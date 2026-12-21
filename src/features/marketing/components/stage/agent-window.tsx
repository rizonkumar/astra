import { GitCompareIcon } from "lucide-react";

import { Changes } from "./agent-changes";
import {
  finishedScene,
  emptyScene,
  type AgentScene,
  type AgentScript,
} from "./agent-scene";
import { Sidebar } from "./agent-sidebar";
import { Thread } from "./agent-thread";
import { AppWindow } from "./chrome";

export { emptyScene, finishedScene };
export type {
  AgentScene,
  AgentScript,
  DiffLine,
  StepState,
} from "./agent-scene";

/** Flint's Agent layout: threads, the run with its plan and work log, and the Changes review. */
export const AgentWindow = ({
  script,
  scene,
  className,
}: {
  script: AgentScript;
  scene: AgentScene;
  className?: string;
}) => (
  <AppWindow
    label={script.label}
    layout="agent"
    className={className}
    meta={
      <span className="text-muted-foreground hidden items-center gap-1.5 rounded-sm border px-2 py-1 text-[11px] font-medium md:flex">
        <GitCompareIcon className="size-3.5 stroke-[1.5]" />
        Changes
        <span className="text-foreground tabular-nums">
          {scene.diff > 0 ? 1 : 0}
        </span>
      </span>
    }
  >
    <Sidebar script={script} scene={scene} />
    <Thread script={script} scene={scene} />
    <Changes script={script} scene={scene} />
  </AppWindow>
);
