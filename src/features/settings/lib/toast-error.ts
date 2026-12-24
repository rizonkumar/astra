import { toast } from "sonner";

import { openSettings } from "../store/use-settings-dialog";
import { settingsPlace } from "./settings-place";

/** A button for an error toast to the settings its message names, if any. */
export const settingsAction = (message: string) => {
  const place = settingsPlace(message);
  return (
    place && {
      label: place.label,
      onClick: () => openSettings(place.section, place.page),
    }
  );
};

/** An error toast, with a button to the settings its message names. */
export const toastError = (message: string) =>
  toast.error(message, { action: settingsAction(message) });
