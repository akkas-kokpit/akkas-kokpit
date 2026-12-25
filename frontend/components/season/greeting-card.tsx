"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Snowflake, X } from "lucide-react";

import { useSeasonDay } from "@/hooks/use-season";
import {
  closeGreeting,
  findGreeting,
  markGreetingSeen,
  subscribeSeason,
} from "@/lib/season";

/** Ana sayfanın üstündeki yeni yıl kartı. Tarih ve metin: lib/season.ts */
export function GreetingCard({ userId, fullName }: { userId: number; fullName: string }) {
  const day = useSeasonDay();
  const greeting = useSyncExternalStore(
    subscribeSeason,
    () => (day ? findGreeting(day, userId) : null),
    () => null,
  );

  useEffect(() => {
    if (greeting && day) markGreetingSeen(greeting.id, userId, day);
  }, [greeting, day, userId]);

  if (!greeting) return null;

  return (
    <section
      aria-label={greeting.title(fullName)}
      className="flex items-center gap-4 rounded-2xl border border-[#b9dfe8] bg-[#e0f3f8] px-5 py-5 text-[#0b3f4c] md:px-8"
    >
      <Snowflake className="size-10 shrink-0 text-[#1f8a9c]" strokeWidth={1.5} aria-hidden />

      <div className="min-w-0 flex-1">
        <h2 className="text-lg leading-snug font-semibold">{greeting.title(fullName)}</h2>
        <p className="mt-1 text-sm leading-relaxed text-[#2f5564]">{greeting.text}</p>
        <p className="mt-2 text-xs font-medium text-[#126a84]">Akkaş Group</p>
      </div>

      <button
        type="button"
        onClick={() => closeGreeting(greeting.id, userId)}
        aria-label="Kartı kapat"
        title="Kapat"
        className="flex size-9 shrink-0 items-center justify-center self-start rounded-lg transition-colors hover:bg-black/10 focus-visible:ring-2 focus-visible:ring-current focus-visible:outline-none"
      >
        <X className="size-4" aria-hidden />
      </button>
    </section>
  );
}
