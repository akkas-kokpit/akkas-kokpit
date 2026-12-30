"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { Check, ChevronDown, Search } from "lucide-react";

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
 * Dar ekranda yazılar ve düğmeler küçülmez: tablolu sayfalar lg'den, takvim
 * md'den itibaren küçülür.
 */
export const ISG_ZOOM_CLASS = "lg:[zoom:0.68] lg:[&_dialog]:[zoom:1.4706]";
export const ISG_CALENDAR_ZOOM_CLASS =
  "md:[zoom:0.68] md:[&_dialog]:[zoom:1.4706]";
/** Sayfanın dışında (document.body'de) açılan listenin ölçeği, yukarıdakiyle aynı */
export function isgCalendarZoom() {
  return window.matchMedia("(min-width: 48rem)").matches ? 0.68 : 1;
}

/**
 * Tablolar dar ekranda (lg altı) alt alta kart olur: her satır bir kart, her
 * hücre "başlık … değer". Başlık hücrenin data-label'ından yazılır.
 */
export const ISG_CARD_TABLE = {
  table: "max-lg:block",
  head: "max-lg:hidden",
  body: "max-lg:block",
  row: "max-lg:relative max-lg:flex max-lg:flex-col max-lg:gap-2 max-lg:p-4",
  title: "max-lg:block max-lg:w-full max-lg:p-0",
  cell: "max-lg:flex max-lg:w-full max-lg:items-start max-lg:justify-between max-lg:gap-4 max-lg:p-0 max-lg:text-right max-lg:before:shrink-0 max-lg:before:text-left max-lg:before:text-muted-foreground max-lg:before:content-[attr(data-label)]",
  /** Hücredeki seçim kutusu: parmakla rahat basılır, iPhone yakınlaştırmaz */
  select: "max-lg:h-10 max-lg:w-52 max-lg:max-w-[46vw] max-lg:text-base",
};

export const ISG_INPUT_CLASS = "h-9 bg-background";
/** Önerili yazı kutusu (SuggestInput) formdaki öteki kutularla aynı görünür */
export const SUGGEST_FIELD_CLASS =
  "h-8 w-full min-w-0 rounded-lg border border-input bg-background px-2.5 py-1 text-base transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 md:text-sm";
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
  const [canAssign, setCanAssign] = useState(false);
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
        setCanAssign(result.canAssign);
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
    /** Firmayı uzmana atayabilir (ayrı izin) */
    canAssign,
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

/** Aramada "Uz." yazılmasın, "cicek" yazınca "ÇİÇEK" bulunsun */
function searchKey(value: string): string {
  return value
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[.\s]+/g, " ")
    .trim();
}

/**
 * Yönetici için uzman seçimi; uzmanın kendisine görünmez. Uzman sayısı çok
 * olduğu için arama kutulu, sabit yükseklikte bir liste açılır; takvimi
 * doldurulanlar (firması olanlar) üstte durur.
 */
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
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [searching, setSearching] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  // Arama yazısı bir sonraki açılışa kalmasın
  const hide = useCallback(() => {
    setOpen(false);
    setQuery("");
  }, []);

  const people: IsgExpert[] =
    me && !experts.some((expert) => expert.id === me)
      ? [
          { id: me, name: "Kendim", activeFirmCount: 0, isExpert: false },
          ...experts,
        ]
      : experts;
  const words = searchKey(query).split(" ").filter(Boolean);
  const found = people.filter((expert) => {
    const name = ` ${searchKey(expert.name)}`;
    return words.every((word) => name.includes(` ${word}`));
  });
  const groups = [
    {
      label: "Firması olanlar",
      rows: found.filter((expert) => expert.activeFirmCount > 0),
    },
    {
      label: "Diğer uzmanlar",
      rows: found.filter(
        (expert) => !expert.activeFirmCount && expert.isExpert !== false,
      ),
    },
    {
      label: "Diğer yetkililer",
      rows: found.filter(
        (expert) => !expert.activeFirmCount && expert.isExpert === false,
      ),
    },
  ].filter((group) => group.rows.length > 0);
  const rows = groups.flatMap((group) => group.rows);
  const current = people.find((expert) => expert.id === expertId);
  const label = (expert: IsgExpert) =>
    `${expert.name}${expert.id === me && expert.name !== "Kendim" ? " (ben)" : ""}`;

  // Dışarı tıklanınca kapanır
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) hide();
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open, hide]);

  const show = () => {
    setActive(0);
    setOpen(true);
  };
  const pick = (id: number) => {
    hide();
    buttonRef.current?.focus();
    if (id !== expertId) onChange(id);
  };
  const move = (next: number) => {
    const index = Math.min(Math.max(next, 0), rows.length - 1);
    setActive(index);
    document
      .getElementById(`${listId}-${rows[index]?.id}`)
      ?.scrollIntoView({ block: "nearest" });
  };

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => (open ? hide() : show())}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Uzman seç: ${current ? label(current) : "seçilmedi"}`}
        className={cn(
          ISG_SELECT_CLASS,
          "flex h-8 w-56 items-center justify-between gap-2 text-left",
        )}
      >
        <span className="truncate">
          {current ? label(current) : "Uzman seçin"}
          {!!current?.activeFirmCount && (
            <span className="text-muted-foreground">
              {" "}
              · {current.activeFirmCount} firma
            </span>
          )}
        </span>
        <ChevronDown className="size-4 shrink-0" aria-hidden />
      </button>

      {open && (
        <div className="absolute top-full left-0 z-40 mt-1 w-80 overflow-hidden rounded-lg border border-border bg-card shadow-lg">
          <div className="relative border-b border-border p-2">
            <Search
              className="absolute top-4.5 left-4.5 size-4 text-muted-foreground"
              aria-hidden
            />
            <Input
              autoFocus
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown") move(active + 1);
                else if (event.key === "ArrowUp") move(active - 1);
                else if (event.key === "Enter" && rows[active])
                  pick(rows[active].id);
                else if (event.key === "Escape") {
                  hide();
                  buttonRef.current?.focus();
                } else return;
                event.preventDefault();
              }}
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={
                rows[active] ? `${listId}-${rows[active].id}` : undefined
              }
              aria-label="Uzman ara"
              placeholder="Uzman ara"
              className="h-9 pl-8"
            />
          </div>
          <div
            id={listId}
            role="listbox"
            aria-label="Uzmanlar"
            className="max-h-80 overflow-y-auto py-1"
          >
            {groups.map((group) => (
              <div key={group.label} role="group" aria-label={group.label}>
                <p className="px-3 pt-2 pb-1 text-xs font-semibold text-muted-foreground">
                  {group.label}
                </p>
                {group.rows.map((expert) => {
                  const index = rows.indexOf(expert);
                  return (
                    <div
                      key={expert.id}
                      id={`${listId}-${expert.id}`}
                      role="option"
                      aria-selected={expert.id === expertId}
                      onClick={() => pick(expert.id)}
                      onPointerMove={() => setActive(index)}
                      className={cn(
                        "flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm",
                        index === active && "bg-muted",
                        expert.id === expertId && "font-semibold",
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {label(expert)}
                        {expert.isActive === false && (
                          <span className="text-muted-foreground">
                            {" "}
                            · ayrıldı
                          </span>
                        )}
                      </span>
                      {expert.activeFirmCount > 0 && (
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          {expert.activeFirmCount} firma
                        </span>
                      )}
                      {expert.id === expertId && (
                        <Check className="size-4 shrink-0" aria-hidden />
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
            {!rows.length && (
              <p className="px-3 py-3 text-sm text-muted-foreground">
                Bu adla uzman yok.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              hide();
              setSearching(true);
            }}
            className="w-full border-t border-border px-3 py-2 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            Listede yok, kişi ara…
          </button>
        </div>
      )}
      {searching && (
        <PersonSearch
          onClose={() => setSearching(false)}
          onPick={(person) => {
            setSearching(false);
            onAdd(person);
          }}
        />
      )}
    </div>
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
