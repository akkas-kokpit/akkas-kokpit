import { useCallback, useEffect, useState } from "react";

import { useSeasonDay } from "@/hooks/use-season";
import { fetchMyBirthday, isBirthdayPreview, isGiftSeen, markGiftSeen } from "@/lib/birthday";

/** Bugün kişinin doğum günü mü ve hediye kutusu açık mı. Gece yarısı kendiliğinden değişir. */
export function useBirthday(userId: number) {
  const day = useSeasonDay();
  /** Doğum günü olduğu anlaşılan gün; başka güne geçilince kutlama kendiliğinden kalkar */
  const [birthday, setBirthday] = useState<string | null>(null);
  const [giftOpen, setGiftOpen] = useState(false);

  useEffect(() => {
    if (!day) return;
    let cancelled = false;
    const preview = isBirthdayPreview();

    (preview ? Promise.resolve(true) : fetchMyBirthday())
      .then((today) => {
        if (cancelled || !today) return;
        setBirthday(day);
        if (preview || !isGiftSeen(userId, day)) setGiftOpen(true);
      })
      // Ana sayfa bu yüzden hata göstermesin; kutlama sadece çıkmaz
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [day, userId]);

  const active = day !== null && birthday === day;

  const openGift = useCallback(() => setGiftOpen(true), []);
  const closeGift = useCallback(() => {
    if (day && !isBirthdayPreview()) markGiftSeen(userId, day);
    setGiftOpen(false);
  }, [day, userId]);

  return { active, giftOpen: active && giftOpen, openGift, closeGift };
}
