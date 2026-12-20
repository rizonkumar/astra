import type { Metadata } from "next";
import type { ReactNode } from "react";

/** Shared projects are public but private-ish: keep them out of search engines. */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

const ShareLayout = ({ children }: { children: ReactNode }) => children;

export default ShareLayout;
