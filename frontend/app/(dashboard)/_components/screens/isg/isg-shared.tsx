"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { Search } from "lucide-react";

import { SidePanel } from "@/components/side-panel";
import { Input } from "@/components/ui/input";
import {
  fetchIsgExperts,
  searchIsgPeople,
  type IsgExpert,
  type IsgPerson,
} from "@/lib/isg";
import { cn } from "@/lib/utils";

/**
 * İSG sayfaları (Firmalar, Ziyaret Takvimi, Plan Takibi) aynı küçük ölçekte:
 * ilk bakışta daha çok bilgi sığsın. Sayfanın içinde açılan paneller ve onay
 * pencereleri tam boyutta kalır (ölçek geri alınır).
 * Sayfanın dışında (document.body'de) açılan listenin konumu ISG_PAGE_ZOOM'a
 * göre hesaplanır; ikisi aynı olmalı.
 */
export const ISG_PAGE_ZOOM = 0.68;
export const ISG_ZOOM_CLASS = "[zoom:0.68] [&_dialog]:[zoom:1.4706]";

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

  const fromUrl = Number(params.get("uzman"));
  // Sayfa açılırken adresteki kişi: henüz kaydı yoksa da listede gelsin
  const [initialId] = useState(() =>
    Number.isInteger(fromUrl) && fromUrl > 0 ? fromUrl : null,
  );

  useEffect(() => {
    let cancelled = false;
    fetchIsgExperts(initialId)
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
  }, [initialId]);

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

  /** Adla aranıp seçilen kişi: listeye eklenir ve takvimi açılır */
  const addExpert = (person: IsgPerson) => {
    setExperts((current) =>
      current.some((expert) => expert.id === person.id)
        ? current
        : [
            ...current,
            {
              id: person.id,
              name: person.name,
              activeFirmCount: 0,
              isExpert: true,
            },
          ],
    );
    setExpertId(person.id);
  };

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
    addExpert,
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
  onAdd,
  className,
}: {
  experts: IsgExpert[];
  expertId: number | null;
  me: number | null;
  onChange: (id: number) => void;
  /** Listede olmayan kişi adıyla aranıp seçildi */
  onAdd: (person: IsgPerson) => void;
  className?: string;
}) {
  const [searching, setSearching] = useState(false);
  const hasMe = experts.some((expert) => expert.id === me);
  const groups = [
    {
      label: "İSG uzmanları",
      rows: experts.filter((expert) => expert.isExpert !== false),
    },
    {
      label: "Diğer yetkililer",
      rows: experts.filter((expert) => expert.isExpert === false),
    },
  ].filter((group) => group.rows.length > 0);

  return (
    <>
      <label className={cn("flex items-center gap-2", className)}>
        <span className="sr-only">Uzman seç</span>
        <select
          value={expertId ?? ""}
          onChange={(event) => {
            if (event.target.value === "ara") setSearching(true);
            else onChange(Number(event.target.value));
          }}
          className={cn(ISG_SELECT_CLASS, "h-8 w-auto max-w-56")}
        >
          {!hasMe && me && <option value={me}>Kendim</option>}
          {groups.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.rows.map((expert) => (
                <option key={expert.id} value={expert.id}>
                  {expert.name}
                  {expert.id === me ? " (ben)" : ""}
                  {expert.activeFirmCount
                    ? ` · ${expert.activeFirmCount} firma`
                    : ""}
                  {expert.isActive === false ? " · ayrıldı" : ""}
                </option>
              ))}
            </optgroup>
          ))}
          <option value="ara">Listede yok, kişi ara…</option>
        </select>
      </label>
      {searching && (
        <PersonSearch
          onClose={() => setSearching(false)}
          onPick={(person) => {
            setSearching(false);
            onAdd(person);
          }}
        />
      )}
    </>
  );
}

/** Unvanı girilmemiş uzman için: aktif çalışanlar arasında adla arama */
function PersonSearch({
  onClose,
  onPick,
}: {
  onClose: () => void;
  onPick: (person: IsgPerson) => void;
}) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{
    query: string;
    people: IsgPerson[] | null;
  } | null>(null);
  const text = query.trim();

  useEffect(() => {
    if (text.length < 2) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchIsgPeople(text)
        .then((people) => !cancelled && setResult({ query: text, people }))
        .catch(() => !cancelled && setResult({ query: text, people: null }));
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [text]);

  const current = text.length >= 2 && result?.query === text ? result : null;

  return (
    <SidePanel label="Uzman ara" onClose={onClose}>
      <div className="flex flex-col gap-4 p-5">
        <div className="pr-10">
          <h2 className="text-lg font-semibold">Uzman ara</h2>
          <p className="text-sm text-muted-foreground">
            Kişinin Akkaş İSG izni olması gerekmez. Takvimine kayıt girildikten
            sonra uzman listesinde kendiliğinden görünür.
          </p>
        </div>
        <div className="relative">
          <Search
            className="absolute top-2.5 left-2.5 size-4 text-muted-foreground"
            aria-hidden
          />
          <Input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Ad ya da soyad yazın"
            aria-label="Kişi ara"
            className="h-9 pl-8"
          />
        </div>
        {current && !current.people && (
          <p role="alert" className="text-sm text-destructive">
            Arama yapılamadı, tekrar deneyin.
          </p>
        )}
        {current?.people?.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Bu adla aktif çalışan yok.
          </p>
        )}
        {!!current?.people?.length && (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {current.people.map((person) => (
              <li key={person.id}>
                <button
                  type="button"
                  onClick={() => onPick(person)}
                  className="w-full px-3 py-2 text-left hover:bg-muted"
                >
                  <span className="block text-sm font-medium">
                    {person.name}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {person.title ?? "Unvan girilmemiş"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </SidePanel>
  );
}

/** "2026-12-05" → "05.12.2026" */
export function formatIsgDate(value: string | null): string {
  if (!value) return "–";
  const [year, month, day] = value.split("-");
  return `${day}.${month}.${year}`;
}
