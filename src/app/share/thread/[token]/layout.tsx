import type { Metadata } from "next";
import type { ReactNode } from "react";

/** Like shared projects: for people with the link, not for search engines. */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

const SharedThreadLayout = ({ children }: { children: ReactNode }) => children;

export default SharedThreadLayout;
