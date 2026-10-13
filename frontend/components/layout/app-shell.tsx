import type { ReactNode } from "react";

import RouteGuard from "@/components/auth/route-guard";
import { AppHeader } from "@/components/layout/app-header";
import type { UserRole } from "@/lib/auth-storage";

interface AppShellProps {
  children: ReactNode;
  allowedRoles: UserRole[];
}

export function AppShell({ children, allowedRoles }: AppShellProps) {
  return (
    <RouteGuard allowedRoles={allowedRoles}>
      <AppHeader />
      <main className="mx-auto w-full max-w-[1240px] px-8 py-8">
        {children}
      </main>
    </RouteGuard>
  );
}
