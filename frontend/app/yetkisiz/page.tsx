"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, ShieldOff } from "lucide-react";

import RouteGuard from "@/components/auth/route-guard";
import { AppHeader } from "@/app/(dashboard)/_components/app-header";
import { Button } from "@/components/ui/button";
import {
  getHomePath,
  logout,
  NO_ACCESS_PATH,
  refreshSessionUser,
} from "@/lib/auth";

/** Hiçbir sayfaya izni olmayan kişinin gördüğü ekran */
export default function NoAccessPage() {
  return (
    <RouteGuard>
      <AppHeader standalone />
      <NoAccessMessage />
    </RouteGuard>
  );
}

function NoAccessMessage() {
  const router = useRouter();
  const [isChecking, setIsChecking] = useState(false);
  const [stillEmpty, setStillEmpty] = useState(false);

  async function checkAgain() {
    setIsChecking(true);
    setStillEmpty(false);

    try {
      const user = await refreshSessionUser();
      const home = getHomePath(user);

      if (home === NO_ACCESS_PATH) {
        setStillEmpty(true);
      } else {
        router.replace(home);
      }
    } finally {
      setIsChecking(false);
    }
  }

  async function handleLogout() {
    await logout();
    router.replace("/login");
  }

  return (
    <main className="flex min-h-[calc(100dvh-64px)] items-center justify-center p-6">
      <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-xl border border-border bg-card p-8 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-secondary text-muted-foreground">
          <ShieldOff className="size-6" aria-hidden />
        </span>
        <div className="flex flex-col gap-1.5">
          <h1 className="text-xl font-semibold">Henüz yetkin yok</h1>
          <p className="text-sm text-muted-foreground">
            Bu hesaba henüz hiçbir sayfa açılmamış. Yöneticinden sana bir rol
            vermesini iste.
          </p>
        </div>
        {stillEmpty && (
          <p role="status" className="text-sm text-warning">
            Yetkilerin hâlâ tanımlanmamış görünüyor.
          </p>
        )}
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            className="h-9 gap-2"
            onClick={() => void checkAgain()}
            disabled={isChecking}
          >
            {isChecking && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Tekrar kontrol et
          </Button>
          <Button
            variant="outline"
            className="h-9"
            onClick={() => void handleLogout()}
          >
            Çıkış yap
          </Button>
        </div>
      </div>
    </main>
  );
}