"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { fetchIsgExperts, type IsgExpert } from "@/lib/isg";
import { cn } from "@/lib/utils";

/**
 * İSG sayfaları (Firmalar, Ziyaret Takvimi, Plan Takibi) küçük ölçekte:
 * tarayıcıda %80 gibi, ilk bakışta daha çok bilgi sığsın. Sayfanın içinde
 * açılan paneller ve onay pencereleri tam boyutta kalır (ölçek geri alınır).
 * Sayfanın dışında (document.body'de) açılan listenin konumu ISG_PAGE_ZOOM'a
 * göre hesaplanır; ikisi aynı olmalı.
 */
export const ISG_PAGE_ZOOM = 0.82;
export const ISG_ZOOM_CLASS = "[zoom:0.82] [&_dialog]:[zoom:1.2195]";

export const ISG_INPUT_CLASS = "h-9 bg-background";
export const ISG_SELECT_CLASS =
  "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm disabled:opacity-50";

/**
 * Hangi uzmanın kayıtlarına bakılıyor. Uzman kendisini görür; "Bütün
 * uzmanlar" izni olan adres çubuğundan seçer (?uzman=12). Seçim adreste
 * durduğu için Firmalar ile Ziyaret Takvimi arasında geçince korunur.
 */
export function useIsgExpert() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [experts, setExperts] = useState<IsgExpert[]>([]);
  const [canViewAll, setCanViewAll] = useState(false);
  const [me, setMe] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchIsgExperts()
      .then((result) => {
        if (cancelled) return;
        setExperts(result.experts);
        setCanViewAll(result.canViewAll);
        setMe(result.me);
      })
      .catch(() => undefined)
      .finally(() => !cancelled && setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, []);

  const fromUrl = Number(params.get("uzman"));
  const expertId =
    canViewAll && Number.isInteger(fromUrl) && fromUrl > 0 ? fromUrl : me;

  const setExpertId = useCallback(
    (id: number) => {
      const next = new URLSearchParams(params.toString());
      if (id === me) next.delete("uzman");
      else next.set("uzman", String(id));
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    },
    [params, pathname, router, me],
  );

  const expertName =
    experts.find((expert) => expert.id === expertId)?.name ?? null;

  return {
    experts,
    canViewAll,
    me,
    loaded,
    expertId,
    expertName,
    isSelf: expertId === me,
    setExpertId,
    /** Diğer İSG sayfasına giderken seçili uzman korunsun */
    linkQuery: expertId && expertId !== me ? `?uzman=${expertId}` : "",
  };
}

/** Yönetici için uzman seçimi; uzmanın kendisine görünmez */
export function ExpertPicker({
  experts,
  expertId,
  me,
  onChange,
  className,
}: {
  experts: IsgExpert[];
  expertId: number | null;
  me: number | null;
  onChange: (id: number) => void;
  className?: string;
}) {
  const hasMe = experts.some((expert) => expert.id === me);

  return (
    <label className={cn("flex items-center gap-2", className)}>
      <span className="sr-only">Uzman seç</span>
      <select
        value={expertId ?? ""}
        onChange={(event) => onChange(Number(event.target.value))}
        className={cn(ISG_SELECT_CLASS, "h-8 w-auto max-w-56")}
      >
        {!hasMe && me && <option value={me}>Kendim</option>}
        {experts.map((expert) => (
          <option key={expert.id} value={expert.id}>
            {expert.name}
            {expert.id === me ? " (ben)" : ""}
            {expert.activeFirmCount ? ` · ${expert.activeFirmCount} firma` : ""}
            {expert.isActive === false ? " · ayrıldı" : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

/** "2026-12-05" → "05.12.2026" */
export function formatIsgDate(value: string | null): string {
  if (!value) return "–";
  const [year, month, day] = value.split("-");
  return `${day}.${month}.${year}`;
}
