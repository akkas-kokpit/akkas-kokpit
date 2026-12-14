"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, Plus, Search, X } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { Button } from "@/components/ui/button";
import { reportBadgeOf } from "@/lib/checkup-reports";
import { fetchCheckups, type CheckupListItem } from "@/lib/checkups";
import { cn } from "@/lib/utils";

import { hasPermission } from "../../_lib/permissions";
import { CheckupPdfButton } from "./checkup/checkup-pdf-button";
import { CheckupReportButton } from "./checkup/checkup-report-button";
import { formatPhone } from "@/lib/phone";

function toSearchText(value: string) {
  return value.toLocaleLowerCase("tr-TR").replace(/\s+/g, "");
}

/** "0216 123 45 67 / 0216 765 43 21" → "02161234567" (ilk numara, arama bağlantısı için) */
function toTelHref(phone: string) {
  const first = phone.split(/[\/,]/)[0] ?? "";
  return `tel:${first.replace(/[^\d+]/g, "")}`;
}

const LOWERCASE_WORDS = new Set(["ve", "ile", "veya"]);

/**
 * "METAROLLER MAKİNA VE KONVEYÖR SAN TİC LTD ŞTİ"
 * → "Metaroller Makina ve Konveyör San Tic Ltd Şti"
 * Sadece listede gösterim için; veritabanındaki ad değişmez.
 * Noktalı kısaltmalar (A.Ş.) olduğu gibi kalır.
 */
function toDisplayName(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .map((word, index) => {
      if (word.includes(".")) return word.toLocaleUpperCase("tr-TR");
      const lower = word.toLocaleLowerCase("tr-TR");
      if (index > 0 && LOWERCASE_WORDS.has(lower)) return lower;
      return lower.charAt(0).toLocaleUpperCase("tr-TR") + lower.slice(1);
    })
    .join(" ");
}

/**
 * İşin aşaması. Her firma tek bir aşamada sayılır; sekmelerdeki sayıların
 * toplamı firma sayısına eşittir.
 */
type Stage =
  | "FORM_INCOMPLETE"
  | "REPORT_PENDING"
  | "AWAITING_APPROVAL"
  | "OUTDATED"
  | "APPROVED";

function stageOf(item: CheckupListItem): Stage {
  const badge = reportBadgeOf(item.report);
  if (badge === "APPROVED") return "APPROVED";
  if (badge === "OUTDATED") return "OUTDATED";
  if (badge === "DRAFT") return "AWAITING_APPROVAL";
  return item.completionPercent < 100 ? "FORM_INCOMPLETE" : "REPORT_PENDING";
}

/** Rapor yetkisi olanların gördüğü sekmeler */
const REPORT_TABS: { stage: Stage; label: string; hint: string; dot: string }[] = [
  { stage: "FORM_INCOMPLETE", label: "Formu eksik", hint: "Soruları tamamlanacak", dot: "bg-slate-400" },
  { stage: "REPORT_PENDING", label: "Rapor hazırlanacak", hint: "Form tamam, rapor oluşturulacak", dot: "bg-sky-500" },
  { stage: "AWAITING_APPROVAL", label: "Onay bekliyor", hint: "Raporu kontrol edilecek", dot: "bg-amber-500" },
  { stage: "OUTDATED", label: "Güncelleme gerekli", hint: "Firma bilgileri değişti", dot: "bg-orange-500" },
  { stage: "APPROVED", label: "Onaylandı", hint: "Rapor firmaya hazır", dot: "bg-emerald-500" },
];

type Tab = "all" | Stage | "FORM_OPEN" | "FORM_COMPLETE";

/** Rapor yetkisi olmayanlar sadece form durumunu görür */
function matchesTab(item: CheckupListItem, tab: Tab): boolean {
  if (tab === "all") return true;
  if (tab === "FORM_OPEN") return item.completionPercent < 100;
  if (tab === "FORM_COMPLETE") return item.completionPercent >= 100;
  return stageOf(item) === tab;
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export function CheckupsScreen() {
  const router = useRouter();
  const user = useSessionUser();
  // Analiz raporu sütunu sadece raporu yükleyen ya da onaylayanlara görünür
  const canSeeReport =
    hasPermission(user, "checkup:report-upload") || hasPermission(user, "checkup:approve");
  const [checkups, setCheckups] = useState<CheckupListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [creatorId, setCreatorId] = useState<number | "all">("all");
  const [tab, setTab] = useState<Tab>("all");

  const load = useCallback(async () => {
    try {
      setCheckups(await fetchCheckups());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Firmalar yüklenemedi.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // Formu dolduran kişiler (filtre menüsü için)
  const creators = useMemo(() => {
    const map = new Map<number, string>();
    checkups.forEach((item) =>
      map.set(
        item.createdBy.id,
        `${item.createdBy.firstName} ${item.createdBy.lastName}`,
      ),
    );
    return Array.from(map, ([id, name]) => ({ id, name })).sort((a, b) =>
      a.name.localeCompare(b.name, "tr"),
    );
  }, [checkups]);

  // Arama ve kişi filtresi; sekme sayıları bunun üzerinden hesaplanır
  const searched = useMemo(() => {
    const query = toSearchText(search);

    return checkups.filter((item) => {
      if (creatorId !== "all" && item.createdBy.id !== creatorId) {
        return false;
      }

      if (!query) return true;

      return [
        item.companyName,
        item.naceCode ?? "",
        ...item.contactPersons.flatMap((person) => [
          person.fullName,
          person.role,
          person.phone,
          person.email,
        ]),
      ].some((text) => toSearchText(text).includes(query));
    });
  }, [checkups, search, creatorId]);

  const rows = useMemo(
    () => searched.filter((item) => matchesTab(item, tab)),
    [searched, tab],
  );

  const tabs = useMemo(() => {
    const count = (value: Tab) => searched.filter((item) => matchesTab(item, value)).length;
    const list: { value: Tab; label: string; hint: string; dot: string }[] = canSeeReport
      ? REPORT_TABS.map(({ stage, ...rest }) => ({ value: stage, ...rest }))
      : [
          { value: "FORM_OPEN", label: "Formu eksik", hint: "Soruları tamamlanacak", dot: "bg-slate-400" },
          { value: "FORM_COMPLETE", label: "Formu tamamlanan", hint: "Bütün sorular cevaplandı", dot: "bg-emerald-500" },
        ];
    return list.map((item) => ({ ...item, count: count(item.value) }));
  }, [searched, canSeeReport]);

  const activeTab = tabs.find((item) => item.value === tab);

  // Bilgisayarda liste %90 boyutunda görünsün (lg:[zoom:0.8]); telefon etkilenmez
  return (
    <div className="flex flex-col gap-6 lg:[zoom:0.8]">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[26px] font-semibold tracking-tight">
            Teşvik Check-Up
          </h1>
          <p className="text-sm text-muted-foreground">
            {checkups.length} firma kayıtlı
            {activeTab && (
              <>
                {" · "}
                <span className="text-foreground">
                  {activeTab.label}: {rows.length} firma
                </span>{" "}
                <button
                  type="button"
                  onClick={() => setTab("all")}
                  className="font-medium text-primary underline underline-offset-2"
                >
                  Tümünü göster
                </button>
              </>
            )}
          </p>
        </div>
        <Button
          onClick={() => router.push("/checkup/yeni")}
          className="h-10 gap-2"
        >
          <Plus className="size-4" aria-hidden />
          Yeni firma
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Uyarıyı kapat"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      <section className="flex min-w-0 flex-col gap-3.5">
        {/* İş takibi: aşamaya göre süzen kartlar. Seçili karta tekrar basmak filtreyi kaldırır. */}
        <div
          role="group"
          aria-label="Firmaları aşamaya göre süz"
          className={cn(
            "grid grid-cols-2 gap-3",
            tabs.length > 2 ? "sm:grid-cols-3 xl:grid-cols-5" : "sm:max-w-xl",
          )}
        >
          {tabs.map((item) => {
            const isActive = tab === item.value;
            const isEmpty = item.count === 0 && !isActive;
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={isActive}
                onClick={() => setTab(isActive ? "all" : item.value)}
                title={isActive ? "Filtreyi kaldır" : `${item.label} firmaları göster`}
                className={cn(
                  "flex flex-col items-start gap-1 rounded-xl border bg-card px-4 py-3.5 text-left transition-colors",
                  isActive
                    ? "border-primary ring-1 ring-primary"
                    : "border-border hover:border-primary/40 hover:bg-secondary/40",
                  isEmpty && "opacity-55",
                )}
              >
                <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <span className={cn("size-2 rounded-full", item.dot)} aria-hidden />
                  {item.label}
                </span>
                <span className="text-2xl font-semibold tabular-nums tracking-tight">
                  {item.count}
                </span>
                <span className="text-xs text-subtle">{item.hint}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-2.5">
          <div className="flex h-11 w-full items-center sm:w-auto sm:min-w-[240px] sm:max-w-[480px] sm:flex-1 gap-2.5 rounded-lg border border-input bg-popover px-3.5">
            <Search className="size-4 text-subtle" aria-hidden />
            <label htmlFor="checkup-search" className="sr-only">
              Firma, kişi veya NACE kodu ara
            </label>
            <input
              id="checkup-search"
              type="search"
              placeholder="Firma, kişi, telefon veya NACE kodu ara"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
            />
          </div>
          <label htmlFor="checkup-creator" className="sr-only">
            Formu dolduran kişiye göre filtrele
          </label>
          <select
            id="checkup-creator"
            value={creatorId}
            onChange={(event) =>
              setCreatorId(
                event.target.value === "all"
                  ? "all"
                  : Number(event.target.value),
              )
            }
            className="h-11 w-full rounded-lg border border-input bg-popover px-3 text-sm sm:w-auto sm:min-w-[200px]"
          >
            <option value="all">Formu dolduran: Tümü</option>
            {creators.map((creator) => (
              <option key={creator.id} value={creator.id}>
                {creator.name}
              </option>
            ))}
          </select>
        </div>

        {/* Telefon: her firma bir kart */}
        <div className="flex flex-col gap-3 md:hidden">
          {isLoading ? (
            <p className="rounded-xl border border-border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
              Firmalar yükleniyor...
            </p>
          ) : rows.length === 0 ? (
            <p className="rounded-xl border border-border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
              {checkups.length === 0
                ? 'Henüz firma eklenmedi. "Yeni firma" ile ilk kaydı oluşturun.'
                : "Bu aşamada ya da aramaya uygun firma bulunamadı."}
            </p>
          ) : (
            rows.map((item) => {
              const contact = item.contactPersons.at(-1);
              return (
                <article
                  key={item.id}
                  onClick={() => router.push(`/checkup/${item.id}`)}
                  className="flex cursor-pointer flex-col gap-3 rounded-xl border border-border bg-card p-4 active:bg-secondary/60"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="font-medium leading-snug" title={item.companyName}>
                        {toDisplayName(item.companyName)}
                      </span>
                      <span className="text-xs text-subtle">
                        {item.naceCode ? `NACE ${item.naceCode}` : "NACE kodu girilmedi"}
                        {item.employeeCount !== null && ` · ${item.employeeCount} çalışan`}
                      </span>
                    </div>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      %{item.completionPercent}
                    </span>
                  </div>

                  <div
                    className="h-1.5 w-full overflow-hidden rounded-full bg-secondary"
                    role="progressbar"
                    aria-valuenow={item.completionPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`${item.companyName} form doluluğu`}
                  >
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${item.completionPercent}%` }}
                    />
                  </div>

                  {contact && (
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate">{contact.fullName}</span>
                      {contact.phone && (
                        <a
                          href={toTelHref(contact.phone)}
                          onClick={(event) => event.stopPropagation()}
                          className="shrink-0 text-xs font-medium text-primary-foreground underline-offset-2 hover:underline"
                        >
                          {formatPhone(contact.phone)}
                        </a>
                      )}
                    </div>
                  )}

                  <span className="text-xs text-subtle">
                    {item.createdBy.firstName} {item.createdBy.lastName} ·{" "}
                    {formatDate(item.updatedAt)}
                  </span>

                  {/* İşlemler */}
                  <div className="flex items-center gap-2 border-t border-secondary pt-3">
                    <CheckupPdfButton
                      id={item.id}
                      companyName={item.companyName}
                      label="Form çıktısı"
                      className="flex-1"
                    />
                    {canSeeReport && (
                      <CheckupReportButton item={item} className="flex-1 justify-end" />
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>

        {/* Bilgisayar: tablo */}
        <div className="hidden overflow-x-auto rounded-xl border border-border bg-card md:block">
          <table className="w-full min-w-[900px] border-collapse text-sm">
            <thead>
              <tr className="text-left text-xs text-subtle">
                <th
                  scope="col"
                  className="border-b border-border px-[18px] py-3.5 font-medium"
                >
                  Firma
                </th>
                <th
                  scope="col"
                  className="w-[90px] border-b border-border px-[18px] py-3.5 text-center font-medium"
                >
                  Çalışan
                </th>
                <th
                  scope="col"
                  className="w-[150px] border-b border-border px-[18px] py-3.5 font-medium"
                >
                  İletişim
                </th>
                <th
                  scope="col"
                  className="w-[130px] border-b border-border px-[18px] py-3.5 font-medium"
                >
                  Form doluluğu
                </th>
                <th
                  scope="col"
                  className="w-[160px] border-b border-border px-[18px] py-3.5 font-medium"
                >
                  Formu dolduran
                </th>
                <th
                  scope="col"
                  className="w-[140px] border-b border-border px-[18px] py-3.5 font-medium"
                >
                  Son güncelleme
                </th>
                <th
                  scope="col"
                  className="w-[110px] border-b border-border px-[18px] py-3.5 font-medium"
                >
                  Form çıktısı
                </th>
                {canSeeReport && (
                  <th
                    scope="col"
                    className="w-[160px] border-b border-border px-[18px] py-3.5 font-medium"
                  >
                    Analiz raporu
                  </th>
                )}
                <th
                  scope="col"
                  className="w-[80px] border-b border-border px-[18px] py-3.5 text-right font-medium"
                >
                  <span className="sr-only">İşlem</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td
                    colSpan={canSeeReport ? 9 : 8}
                    className="px-[18px] py-10 text-center text-muted-foreground"
                  >
                    Firmalar yükleniyor...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={canSeeReport ? 9 : 8}
                    className="px-[18px] py-10 text-center text-muted-foreground"
                  >
                    {checkups.length === 0
                      ? 'Henüz firma eklenmedi. "Yeni firma" ile ilk kaydı oluşturun.'
                      : "Bu aşamada ya da aramaya uygun firma bulunamadı."}
                  </td>
                </tr>
              ) : (
                rows.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => router.push(`/checkup/${item.id}`)}
                    className="cursor-pointer border-b border-secondary transition-colors last:border-b-0 hover:bg-secondary/60"
                  >
                    {/* Firma */}
                    <td className="px-[18px] py-3.5">
                      <div className="flex min-w-[200px] flex-col gap-0.5">
                        <span
                          className="line-clamp-2 font-medium"
                          title={item.companyName}
                        >
                          {toDisplayName(item.companyName)}
                        </span>
                        <span className="text-xs text-subtle">
                          {item.naceCode
                            ? `NACE ${item.naceCode}`
                            : "NACE kodu girilmedi"}
                        </span>
                      </div>
                    </td>

                    {/* Çalışan */}
                    <td className="px-[18px] py-3.5 text-center tabular-nums text-muted-foreground">
                      {item.employeeCount ?? "—"}
                    </td>

                    <td className="px-[18px] py-3.5">
                      {item.contactPersons.length > 0 ? (
                        <div className="flex flex-col gap-0.5">
                          <span className="truncate text-sm font-medium">
                            {item.contactPersons.at(-1)?.fullName}
                          </span>
                          <span className="whitespace-nowrap text-xs text-muted-foreground">
                            {formatPhone(item.contactPersons.at(-1)?.phone)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>

                    {/* Form doluluğu */}
                    <td className="px-[18px] py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div
                          className="h-1.5 w-16 overflow-hidden rounded-full bg-secondary"
                          role="progressbar"
                          aria-valuenow={item.completionPercent}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={`${item.companyName} form doluluğu`}
                        >
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${item.completionPercent}%` }}
                          />
                        </div>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          %{item.completionPercent}
                        </span>
                      </div>
                    </td>

                    {/* Formu dolduran */}
                    <td className="px-[18px] py-3.5 text-muted-foreground">
                      {item.createdBy.firstName} {item.createdBy.lastName}
                    </td>

                    {/* Son güncelleme */}
                    <td className="px-[18px] py-3.5">
                      <div className="flex flex-col gap-0.5">
                        <span className="whitespace-nowrap">
                          {formatDate(item.updatedAt)}
                        </span>
                        {item.updatedBy.id !== item.createdBy.id && (
                          <span className="text-xs text-subtle">
                            Güncelleyen: {item.updatedBy.firstName}{" "}
                            {item.updatedBy.lastName}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Form çıktısı */}
                    <td className="px-[18px] py-2.5">
                      <CheckupPdfButton
                        id={item.id}
                        companyName={item.companyName}
                      />
                    </td>

                    {/* Analiz raporu */}
                    {canSeeReport && (
                      <td className="px-[18px] py-2.5">
                        <CheckupReportButton item={item} />
                      </td>
                    )}

                    {/* İşlem */}
                    <td className="px-[18px] py-2.5 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={(event) => {
                          event.stopPropagation();
                          router.push(`/checkup/${item.id}`);
                        }}
                        className="h-9"
                      >
                        Aç
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}