import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useMemo } from "react";

import { useFileSaver } from "@/features/editor/hooks/use-file-saver";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { ActionContext } from "../actions";

export const useActionContext = (
  projectId: Id<"projects">,
  isDesktop: boolean,
) => {
  const router = useRouter();
  const { setTheme } = useTheme();
  const { flushAll } = useFileSaver();

  return useMemo<ActionContext>(
    () => ({
      projectId,
      isDesktop,
      navigate: router.push,
      saveAll: flushAll,
      setTheme,
    }),
    [projectId, isDesktop, router, flushAll, setTheme],
  );
};
