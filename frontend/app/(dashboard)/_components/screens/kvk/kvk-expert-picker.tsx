"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import type { KvkExpert, KvkPlan } from "@/lib/kvk-calendar";
import { cn } from "@/lib/utils";

/** "28 Aralık" */
export const planDay = (value: string) =>
  new Date(value).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Istanbul",
  });

/** Planın durumu: nokta ve kısa yazı */
export function planState(plan: KvkPlan | null) {
  if (!plan) return { dot: "bg-slate-300", text: "Göndermedi" };
  return plan.changed
    ? { dot: "bg-amber-500", text: "Sonra değişti" }
    : { dot: "bg-emerald-500", text: "Gönderdi" };
}

/** "cicek" yazınca "ÇİÇEK" bulunsun */
const searchKey = (value: string) =>
  value
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[.\s]+/g, " ")
    .trim();

/**
 * Yetkili kişi için uzman seçimi (Akkaş İSG'deki kutunun düzeni). Planını
 * göndermeyenler ve gönderenler ayrı durur; uzmanın kendisine görünmez.
 */
export function KvkExpertPicker({
  experts,
  expertId,
  monthTitle,
  onChange,
}: {
  experts: KvkExpert[];
  expertId: number;
  monthTitle: string;
  onChange: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const hide = () => {
    setOpen(false);
    setQuery("");
  };

  // Dışarı tıklanınca kapanır
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      setOpen(false);
      setQuery("");
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  const words = searchKey(query).split(" ").filter(Boolean);
  const found = experts.filter((expert) =>
    words.every((word) => ` ${searchKey(expert.name)}`.includes(` ${word}`)),
  );
  const groups = [
    { title: "Planını gönderenler", rows: found.filter((item) => item.plan) },
    {
      title: "Göndermeyenler",
      rows: found.filter((item) => !item.plan),
    },
  ].filter((group) => group.rows.length > 0);
  const first = groups[0]?.rows[0];

  const pick = (id: number) => {
    hide();
    buttonRef.current?.focus();
    if (id !== expertId) onChange(id);
  };
  const current = experts.find((expert) => expert.id === expertId);

  return (
    <div
      ref={rootRef}
      className="relative"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.preventDefault();
        hide();
        buttonRef.current?.focus();
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Uzman seç: ${current ? current.name : "seçilmedi"}`}
        onClick={() => (open ? hide() : setOpen(true))}
        className="flex h-9 w-64 cursor-pointer items-center gap-2 rounded-lg border border-input bg-background px-2.5 text-left text-sm font-medium"
      >
        {current && (
          <span
            className={cn(
              "size-2.5 shrink-0 rounded-full",
              planState(current.plan).dot,
            )}
            aria-hidden
          />
        )}
        <span className="min-w-0 flex-1 truncate">
          {current ? current.name : "Uzman seçin"}
        </span>
        <ChevronDown className="size-4 shrink-0" aria-hidden />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Uzmanlar"
          className="absolute top-full left-0 z-40 max-md:right-0 max-md:left-auto mt-1 w-104 max-w-[calc(100vw-3rem)] overflow-hidden rounded-lg border border-border bg-card shadow-lg"
        >
          <div className="relative border-b border-border p-2">
            <Search
              className="absolute top-4.5 left-4.5 size-4 text-muted-foreground"
              aria-hidden
            />
            <Input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && first) pick(first.id);
              }}
              aria-label="Uzman ara"
              placeholder="Uzman ara"
              className="h-9 pl-8"
            />
          </div>
          <div className="max-h-96 overflow-y-auto py-1">
            {groups.map((group) => (
              <section key={group.title} aria-label={group.title}>
                <p className="px-3 pt-2 pb-1 text-xs font-semibold text-muted-foreground">
                  {group.title} ({group.rows.length}) · {monthTitle}
                </p>
                {group.rows.map((expert) => (
                  <button
                    key={expert.id}
                    type="button"
                    aria-current={expert.id === expertId}
                    onClick={() => pick(expert.id)}
                    className={cn(
                      "flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none",
                      expert.id === expertId &&
                        "bg-teal-50 font-semibold dark:bg-teal-950",
                    )}
                  >
                    <span
                      className={cn(
                        "size-2.5 shrink-0 rounded-full",
                        planState(expert.plan).dot,
                      )}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {expert.name}
                      {!expert.isActive && (
                        <span className="text-muted-foreground">
                          {" "}
                          · ayrıldı
                        </span>
                      )}
                    </span>
                    {expert.firmCount > 0 && (
                      <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">
                        {expert.firmCount} firma
                      </span>
                    )}
                    {expert.unseen && expert.id !== expertId && (
                      <span className="shrink-0 rounded bg-teal-600 px-1.5 text-xs font-semibold text-white">
                        yeni
                      </span>
                    )}
                    {expert.plan && (
                      <span className="flex shrink-0 items-center gap-1 text-xs font-normal text-muted-foreground">
                        {expert.plan.changed ? (
                          "sonra değişti"
                        ) : (
                          <Check
                            className="size-3.5 text-emerald-600"
                            aria-hidden
                          />
                        )}
                        {!expert.plan.changed &&
                          planDay(expert.plan.submittedAt)}
                      </span>
                    )}
                  </button>
                ))}
              </section>
            ))}
            {!groups.length && (
              <p className="px-3 py-3 text-sm text-muted-foreground">
                Bu adla uzman yok.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
