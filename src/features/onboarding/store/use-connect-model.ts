import { create } from "zustand";

import {
  getAvailableModels,
  refreshAvailableModels,
} from "@/features/settings/hooks/use-available-models";
import {
  parseModelRef,
  type AvailableModelsResponse,
} from "@/lib/ai/model-ref";

interface ConnectModelState {
  isOpen: boolean;
  /** Told the connected model, or null when the dialog was closed. */
  onDone: ((modelRef: string | null) => void) | null;
}

export const useConnectModel = create<ConnectModelState>(() => ({
  isOpen: false,
  onDone: null,
}));

/** Asks for a key. Resolves with the model it connected, or null. */
export const connectModel = () =>
  new Promise<string | null>((resolve) => {
    useConnectModel.getState().onDone?.(null);
    useConnectModel.setState({ isOpen: true, onDone: resolve });
  });

export const finishConnecting = (modelRef: string | null) => {
  const { onDone } = useConnectModel.getState();
  useConnectModel.setState({ isOpen: false, onDone: null });
  onDone?.(modelRef);
};

/**
 * Whether a run on `modelRef` would fail for want of a key. Ollama models
 * are left to the server: it may have been started since the last check.
 */
export const lacksKey = (
  data: AvailableModelsResponse,
  modelRef: string | undefined,
) => {
  const provider = parseModelRef(modelRef ?? data.defaults.chat)?.provider;
  return (
    provider !== undefined &&
    provider !== "ollama" &&
    !data.providers.some((entry) => entry.id === provider && entry.available)
  );
};

/** The user closed the dialog; the message is for them. */
export class NoModelError extends Error {
  constructor() {
    super("Connect a model to start the agent.");
    this.name = "NoModelError";
  }
}

/**
 * Call before starting a run: with no key for the model it asks for one, and
 * the run goes on with the model that was connected. Throws when the user
 * closes the dialog, so what they typed stays where it is.
 */
export const ensureModel = async (modelRef: string | undefined) => {
  const known = getAvailableModels();
  if (known && !lacksKey(known, modelRef)) return modelRef;
  // A key may have been added in another tab. Offline: let the run say so.
  const data = await refreshAvailableModels();
  if (!data || !lacksKey(data, modelRef)) return modelRef;
  const connected = await connectModel();
  if (!connected) throw new NoModelError();
  return connected;
};
