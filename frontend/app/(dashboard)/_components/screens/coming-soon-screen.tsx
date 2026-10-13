"use client";

import { useSessionUser } from "@/components/auth/route-guard";

export function ComingSoonScreen({ title }: { title: string }) {
  const user = useSessionUser();

  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-[26px] font-semibold tracking-tight">{title}</h1>
      <p className="text-muted-foreground">
        Hoş geldin {user.firstName}. Bu ekran yakında burada olacak.
      </p>
    </div>
  );
}
