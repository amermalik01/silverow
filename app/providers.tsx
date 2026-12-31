// app/providers.tsx
"use client";

import { SessionProvider } from "next-auth/react";
import { LoaderProvider } from "./context/LoaderContext";
import GlobalLoader from "@/components/ui/GlobalLoader";
import { ConfirmProvider } from "@/components/ui/confirm-dialog";
import NotificationsProvider from "./components/notifications/NotificationsProvider";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <LoaderProvider>
        <ConfirmProvider>
          <GlobalLoader />
          <NotificationsProvider />
          {children}
        </ConfirmProvider>
      </LoaderProvider>
    </SessionProvider>
  );
}
