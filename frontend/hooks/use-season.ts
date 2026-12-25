import { useSyncExternalStore } from "react";

import {
  findHolyDay,
  getSeasonDay,
  isNewYear,
  isWinterDay,
  isWinterEnabled,
  subscribeSeason,
} from "@/lib/season";

/** Türkiye'de bugün; sunucuda ve ilk çizimde null. Gece yarısı kendiliğinden değişir. */
export function useSeasonDay(): string | null {
  return useSyncExternalStore(subscribeSeason, getSeasonDay, () => null);
}

/** Kandil, Ramazan'ın ilk günü ve bayramlarda o günün bilgisi; diğer günlerde null */
export function useHolyDay() {
  const day = useSeasonDay();
  return day ? findHolyDay(day) : null;
}

export function useWinter() {
  const day = useSeasonDay();
  const enabled = useSyncExternalStore(subscribeSeason, isWinterEnabled, () => true);
  const inSeason = day !== null && isWinterDay(day);

  return {
    /** Bugün kış teması günlerinden biri (kişi kapatmış olabilir) */
    inSeason,
    enabled,
    /** Kar ve ışıklar görünsün mü */
    active: inSeason && enabled,
    /** 1 Ocak'tan itibaren true: "Yeni yıla doğru" → "Hoş geldin 2027" */
    newYear: day !== null && isNewYear(day),
  };
}
