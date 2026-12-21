import ky, { isHTTPError } from "ky";

/** A failed `/api/git` call: the route's message and optional `code`. */
export class GitRequestError extends Error {
  constructor(
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "GitRequestError";
  }
}

const toRequestError = (error: unknown) => {
  if (isHTTPError(error)) {
    const data = error.data;
    if (typeof data === "object" && data !== null && "error" in data) {
      const code =
        "code" in data && typeof data.code === "string" ? data.code : undefined;
      if (typeof data.error === "string") {
        return new GitRequestError(data.error, code);
      }
    }
  }
  return new GitRequestError("Something went wrong. Please try again.");
};

/** Whether an error asks the user to connect their GitHub account. */
export const needsGithubAccount = (error: unknown) => {
  const message = error instanceof Error ? error.message : error;
  return (
    typeof message === "string" &&
    /connect (your )?github/i.test(message) &&
    !/repository first/i.test(message)
  );
};

export const getGit = async <T>(
  path: string,
  searchParams: Record<string, string>,
  signal?: AbortSignal,
) => {
  try {
    return await ky
      .get(`/api/git/${path}`, { searchParams, signal, timeout: 30_000 })
      .json<T>();
  } catch (error) {
    throw toRequestError(error);
  }
};

export const postGit = async <T = { ok: true }>(
  path: string,
  json: Record<string, unknown>,
) => {
  try {
    return await ky
      .post(`/api/git/${path}`, { json, timeout: 60_000 })
      .json<T>();
  } catch (error) {
    throw toRequestError(error);
  }
};

export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";
