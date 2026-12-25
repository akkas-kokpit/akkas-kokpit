"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";

import { useSessionActivity } from "@/hooks/use-session-activity";
import { getHomePath, refreshSessionUser } from "@/lib/auth";
import {
  getSessionUser,
  type AuthUser,
  type UserRole,
} from "@/lib/auth-storage";

const SessionUserContext = createContext<AuthUser | null>(null);

export function useSessionUser(): AuthUser {
  const user = useContext(SessionUserContext);

  if (!user) {
    throw new Error(
      "useSessionUser yalnÄ±zca RouteGuard iÃ§inde kullanÄ±labilir.",
    );
  }

  return user;
}

/** Giriş yapılmamış sayfalarda (müşteri formu) null döner. */
export function useOptionalSessionUser(): AuthUser | null {
  return useContext(SessionUserContext);
}

interface RouteGuardProps {
  children: ReactNode;
  /** Belirtilmezse giriÅŸ yapmÄ±ÅŸ herkes girebilir. */
  allowedRoles?: UserRole[];
  /** Sadece ÅŸifre deÄŸiÅŸtirme sayfasÄ± iÃ§in true. */
  passwordChangePage?: boolean;
}

export default function RouteGuard({
  children,
  allowedRoles,
  passwordChangePage = false,
}: RouteGuardProps) {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    const sessionUser = getSessionUser();

    if (!sessionUser) {
      router.replace("/login");
      return;
    }

    if (sessionUser.mustChangePassword !== passwordChangePage) {
      router.replace(getHomePath(sessionUser));
      return;
    }

    if (allowedRoles && !allowedRoles.includes(sessionUser.role)) {
      router.replace(getHomePath(sessionUser));
      return;
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUser(sessionUser);

    // Rol / izin deÄŸiÅŸiklikleri yeniden giriÅŸ yapmadan da geÃ§erli olsun
    refreshSessionUser()
      .then(setUser)
      .catch(() => {
        // Sunucuya ulaÅŸÄ±lamazsa kayÄ±tlÄ± oturumla devam edilir
      });
  }, [allowedRoles, passwordChangePage, router]);

  useSessionActivity(user !== null);

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="size-9 animate-spin rounded-full border-[3px] border-border border-t-foreground" />
          <p className="text-sm text-muted-foreground">
            Oturum kontrol ediliyor...
          </p>
        </div>
      </div>
    );
  }

  return (
    <SessionUserContext.Provider value={user}>
      {children}
    </SessionUserContext.Provider>
  );
}
