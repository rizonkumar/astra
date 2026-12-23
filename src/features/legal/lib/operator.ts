import { REPO_URL } from "@/features/marketing/lib/content";

/**
 * Who runs this copy of Flint, for the legal pages. Set on the server:
 * anyone can host Flint, and each host answers for its own users.
 */
export const getOperator = () => {
  const read = (value: string | undefined) => value?.trim() || null;
  return {
    /** A company, or a person's name. */
    name: read(process.env.FLINT_LEGAL_NAME),
    email: read(process.env.FLINT_LEGAL_EMAIL),
    /** Whose law applies, e.g. "India" or "the State of Delaware, USA". */
    law: read(process.env.FLINT_LEGAL_LAW),
  };
};

export type Operator = ReturnType<typeof getOperator>;

export const ISSUES_URL = `${REPO_URL}/issues`;
