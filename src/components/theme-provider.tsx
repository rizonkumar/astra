"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";

export const ThemeProvider = ({
  children,
  ...props
}: React.ComponentProps<typeof NextThemesProvider>) => (
  <NextThemesProvider
    attribute="class"
    defaultTheme="dark"
    enableSystem
    disableTransitionOnChange
    // The theme script only needs to run from the server HTML. When React
    // renders it on the client (e.g. a not-found boundary), a data-block
    // type keeps React 19 from warning about a script it won't execute.
    scriptProps={
      typeof window === "undefined" ? undefined : { type: "application/json" }
    }
    {...props}
  >
    {children}
  </NextThemesProvider>
);
