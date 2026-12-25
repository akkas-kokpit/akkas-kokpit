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
import { cn } from "@/lib/utils";

function Crescent() {
  return (
    <svg viewBox="0 0 52 52" className="size-12 shrink-0" fill="#e8d3a0" aria-hidden="true">
      <path d="M33 6A21 21 0 1 0 46 35A17 17 0 1 1 33 6Z" />
      <circle cx="42" cy="15" r="1.6" />
      <circle cx="48" cy="24" r="1.1" />
      <circle cx="36" cy="22" r="1.1" />
    </svg>
  );
}

/** Ana sayfanın üstündeki yeni yıl / kandil / bayram kartı. Tarihler ve metinler: lib/season.ts */
export function GreetingCard({ userId, firstName }: { userId: number; firstName: string }) {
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
  const isNewYear = greeting.kind === "yeni-yil";

  return (
    <section
      aria-label={greeting.title(firstName)}
      className={cn(
        "flex items-center gap-4 rounded-2xl px-5 py-5 md:px-8",
        isNewYear
          ? "border border-[#b9dfe8] bg-[#e0f3f8] text-[#0b3f4c]"
          : "bg-[#0e3a4a] text-white dark:bg-[#12303f]",
      )}
    >
      {isNewYear ? (
        <Snowflake className="size-10 shrink-0 text-[#1f8a9c]" strokeWidth={1.5} aria-hidden />
      ) : (
        <Crescent />
      )}

      <div className="min-w-0 flex-1">
        <h2 className="text-lg leading-snug font-semibold">{greeting.title(firstName)}</h2>
        <p className={cn("mt-1 text-sm leading-relaxed", isNewYear ? "text-[#2f5564]" : "text-[#c9dde4]")}>
          {greeting.text}
        </p>
        <p className={cn("mt-2 text-xs font-medium", isNewYear ? "text-[#126a84]" : "text-[#e8d3a0]")}>
          Akkaş Group
        </p>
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
