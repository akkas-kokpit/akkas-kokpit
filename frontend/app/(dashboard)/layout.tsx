"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

import RouteGuard, { useSessionUser } from "@/components/auth/route-guard";
import { getHomePath } from "@/lib/auth";

import { DashboardShell } from "./_components/dashboard-shell";
import { findNavigationItem } from "./_lib/navigation";
import { hasPermission } from "./_lib/permissions";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <RouteGuard>
      <PermissionGate>{children}</PermissionGate>
    </RouteGuard>
  );
}

function PermissionGate({ children }: { children: ReactNode }) {
  const user = useSessionUser();
  const pathname = usePathname();
  const router = useRouter();

  const item = findNavigationItem(pathname);
  const isAllowed = !item || hasPermission(user.role, item.permission);

  useEffect(() => {
    if (!isAllowed) {
      router.replace(getHomePath(user));
    }
  }, [isAllowed, router, user]);

  if (!isAllowed) {
    return null;
  }

  return <DashboardShell>{children}</DashboardShell>;
}
