"use client";

import { lazyDialog } from "@/components/lazy-dialog";
import { useDatabaseDialog } from "@/features/database/store/use-database-dialog";
import { useDeployDialog } from "@/features/deploy/store/use-deploy-dialog";
import { useEnvDialog } from "@/features/env/store/use-env-dialog";
import { usePackagesDialog } from "@/features/packages/store/use-packages-dialog";
import { useSchedulesDialog } from "@/features/schedules/store/use-schedules-dialog";

const DeployDialog = lazyDialog(
  () =>
    import("@/features/deploy/components/deploy-dialog").then(
      (module) => module.DeployDialog,
    ),
  // Closed, it still watches the fix the agent is making.
  () => useDeployDialog(({ projectId, fix }) => (projectId ?? fix) !== null),
);

const EnvDialog = lazyDialog(
  () =>
    import("@/features/env/components/env-dialog").then(
      (module) => module.EnvDialog,
    ),
  () => useEnvDialog(({ projectId }) => projectId !== null),
);

const DatabaseDialog = lazyDialog(
  () =>
    import("@/features/database/components/database-dialog").then(
      (module) => module.DatabaseDialog,
    ),
  () => useDatabaseDialog(({ projectId }) => projectId !== null),
);

const PackagesDialog = lazyDialog(
  () =>
    import("@/features/packages/components/packages-dialog").then(
      (module) => module.PackagesDialog,
    ),
  () => usePackagesDialog(({ projectId }) => projectId !== null),
);

const SchedulesDialog = lazyDialog(
  () =>
    import("@/features/schedules/components/schedules-dialog").then(
      (module) => module.SchedulesDialog,
    ),
  () => useSchedulesDialog(({ projectId }) => projectId !== null),
);

/** The dialogs a project's menus open, in both layouts. */
export const ProjectDialogs = () => (
  <>
    <DeployDialog />
    <EnvDialog />
    <DatabaseDialog />
    <PackagesDialog />
    <SchedulesDialog />
  </>
);
