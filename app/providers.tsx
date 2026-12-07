// app/providers.tsx
"use client";

import { SessionProvider } from "next-auth/react";
import { LoaderProvider } from "./context/LoaderContext";
import GlobalLoader from "@/components/ui/GlobalLoader";
import { ConfirmProvider } from "@/components/ui/confirm-dialog";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <LoaderProvider>
        <ConfirmProvider>
          <GlobalLoader />
          {children}
        </ConfirmProvider>
      </LoaderProvider>
    </SessionProvider>
  );
}
