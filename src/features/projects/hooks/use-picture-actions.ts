import { useMutation } from "convex/react";
import { toast } from "sonner";

import { getMutationErrorMessage } from "@/features/projects/components/file-explorer/errors";

import { api } from "../../../../convex/_generated/api";
import type { ProjectView } from "../../../../convex/projects";

/** Removing a project's picture, and turning its pictures off and on. */
export const usePictureActions = ({ _id: projectId, role }: ProjectView) => {
  const removePicture = useMutation(api.projectPictures.remove);
  const switchOff = useMutation(api.projectPictures.setOff);

  const setOff = (off: boolean) => {
    switchOff({ projectId, off })
      .then(() =>
        toast.success(off ? "Pictures are off" : "Pictures are on", {
          description: off
            ? "This project's picture is gone, and no new one is taken."
            : "The next preview of the main files takes one.",
        }),
      )
      .catch((error: unknown) =>
        toast.error(
          getMutationErrorMessage(
            error,
            "Couldn't change the pictures. Try again.",
          ),
        ),
      );
  };

  const remove = () => {
    removePicture({ projectId })
      .then(() =>
        toast.success("Picture removed", {
          description: "A preview takes a new one once the page has changed.",
          ...(role === "owner" && {
            action: { label: "Turn off", onClick: () => setOff(true) },
          }),
        }),
      )
      .catch((error: unknown) =>
        toast.error(
          getMutationErrorMessage(
            error,
            "Couldn't remove the picture. Try again.",
          ),
        ),
      );
  };

  return { remove, setOff };
};
