"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, CircleAlert, Info, Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";
import {
  EXCUSE_REASONS,
  LEAVE_TYPES,
  fetchPersonLeaves,
  leaveDuration,
  leaveStatusText,
  leaveTypeFullLabel,
  leaveTypeLabel,
  saveLeaveOpening,
  type AnnualBalance,
  type ExcuseBalance,
  type LeaveLedgerEntry,
  type LeaveListItem,
  type LeaveStatus,
  type PersonLeaves,
} from "@/lib/my-teams";
import { LeaveFiles } from "@/app/(dashboard)/_components/leave-files";

import { Section, formatDate } from "../person-card-ui";
import type { Notify } from "./profile-form";

/* ------------------------------------------------------------------ */
/* Kişi kartı › İzinler                                                */
/* Yıllık izin bakiyesi (devir girilebilir) ve kişinin bütün izinleri  */
/* ------------------------------------------------------------------ */

const STATUS_STYLES: Record<LeaveStatus, string> = {
  PENDING: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
  MANAGER_APPROVED: "bg-sky-500/15 text-sky-800 dark:text-sky-200",
  APPROVED: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
  REJECTED: "bg-destructive/10 text-destructive",
  CANCELLED: "bg-secondary text-muted-foreground",
};

const inputClass =
  "h-8 w-full min-w-0 rounded-md border border-input bg-popover px-2.5 text-[13px] text-foreground outline-none transition-colors placeholder:text-subtle focus:border-ring";

function days(value: number): string {
  return `${value.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} gün`;
}

/** Yıl dahil tarih aralığı: "03.11.2026" ya da "03.11.2026 – 05.11.2026" */
function dateRange(leave: LeaveListItem): string {
  const start = formatDate(leave.startDate) ?? leave.startDate;
  if (leave.startDate === leave.endDate) return start;
  return `${start} – ${formatDate(leave.endDate) ?? leave.endDate}`;
}

function isActive(leave: LeaveListItem): boolean {
  return leave.status !== "CANCELLED" && leave.status !== "REJECTED";
}

export function LeaveSection({
  userId,
  canEdit,
  onNotify,
}: {
  userId: number;
  canEdit: boolean;
  onNotify: Notify;
}) {
  const [data, setData] = useState<PersonLeaves | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ days: "", date: "", note: "" });

  const load = useCallback(async () => {
    try {
      setData(await fetchPersonLeaves(userId));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "İzinler yüklenemedi.");
    }
  }, [userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  function startEdit() {
    const opening = data?.balance.opening;
    setForm({
      days: opening ? String(opening.days).replace(".", ",") : "",
      date: opening?.date ?? data?.today ?? "",
      note: opening?.note ?? "",
    });
    setEditing(true);
  }

  async function save() {
    const raw = form.days.trim().replace(",", ".");
    const value = raw === "" ? null : Number(raw);

    if (value !== null && (!Number.isFinite(value) || Math.round(value * 2) !== value * 2)) {
      onNotify({
        kind: "error",
        title: "Gün sayısı tam ya da yarım gün olmalı.",
        description: "Örnek: 12 ya da 12,5",
      });
      return;
    }
    if (value !== null && !form.date) {
      onNotify({ kind: "error", title: "Bakiyenin hangi tarihe ait olduğunu seçin." });
      return;
    }

    setSaving(true);
    try {
      await saveLeaveOpening(userId, {
        days: value,
        date: value === null ? null : form.date,
        note: value === null ? null : form.note.trim() || null,
      });
      await load();
      setEditing(false);
      onNotify({
        kind: "success",
        title: value === null ? "Devir bakiyesi kaldırıldı." : "Yıllık izin bakiyesi kaydedildi.",
      });
    } catch (err) {
      onNotify({
        kind: "error",
        title: "Kaydedilemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  }

  if (error) {
    return (
      <p className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
        <CircleAlert className="size-4 shrink-0" aria-hidden />
        {error}
      </p>
    );
  }

  if (!data) {
    return (
      <p className="flex items-center gap-2 px-1 py-3 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden />
        Yükleniyor…
      </p>
    );
  }

  const { balance } = data;
  const year = data.today.slice(0, 4);

  // Bu yıl onaylanan izinler, türe göre toplam
  const thisYear = new Map<string, number>();
  data.leaves
    .filter((leave) => leave.status === "APPROVED" && leave.startDate.startsWith(year))
    .forEach((leave) => {
      const label = leave.type ? leaveTypeLabel(leave.type) : "Türü seçilmemiş";
      thisYear.set(label, (thisYear.get(label) ?? 0) + leave.workDays);
    });

  // Bütün izinler tek listede; iptal / red olanlar soluk görünür
  const leaves = data.leaves;

  return (
    <div className="flex flex-col gap-4">
    <div
      className={cn(
        "grid items-start gap-4",
        // Geniş ekranda yıllık izin solda dar sütun, izin listesi sağda
        "xl:grid-cols-[300px_minmax(0,1fr)]",
      )}
    >
      <Section
        id="yillik-izin"
        title="Yıllık izin"
        description={
          balance.opening
            ? `${formatDate(balance.opening.date)} itibarıyla devir girilmiş`
            : "Kalan izin henüz girilmedi"
        }
        editing={editing}
        canEdit={canEdit}
        saving={saving}
        onEdit={startEdit}
        onCancel={() => setEditing(false)}
        onSave={() => void save()}
      >
        {editing ? (
          <div className={cn("xl:pr-1", CARD_BODY_HEIGHT)}>
            <OpeningForm form={form} onChange={setForm} disabled={saving} balance={balance} />
          </div>
        ) : (
          <div className={cn("flex flex-col gap-3 xl:pr-1", CARD_BODY_HEIGHT)}>
            <BalanceView balance={balance} />
            <ExcuseInfo />
          </div>
        )}
      </Section>

      <Section
        id="kullandigi-izinler"
        title="Kullandığı izinler"
        description={`${data.leaves.length} kayıt`}
      >
        <div className="flex min-w-0 flex-col gap-2">
          {thisYear.size > 0 && (
            // Kartın üstünde sabit durur; tablo altında kendi içinde kayar
            <p className="flex flex-wrap items-center gap-1 text-[11px]">
              <span className="mr-1 text-subtle">{year} onaylanan:</span>
              {[...thisYear.entries()]
                .sort(([a], [b]) => a.localeCompare(b, "tr"))
                .map(([label, total]) => (
                  <span
                    key={label}
                    className="rounded bg-secondary px-1.5 py-0.5 tabular-nums"
                  >
                    {label} <strong className="font-semibold">{days(total)}</strong>
                  </span>
                ))}
            </p>
          )}

          {leaves.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">Kayıtlı izin yok.</p>
          ) : (
            <div className={cn("overflow-x-auto rounded-lg border border-border", TABLE_BODY_HEIGHT)}>
              <table className="w-full min-w-[860px] text-left text-[12px]">
                <thead className="bg-secondary text-[11px] font-semibold uppercase tracking-wide text-muted-foreground xl:sticky xl:top-0 xl:z-10">
                  <tr>
                    <th className="px-2.5 py-1.5">Tarih</th>
                    <th className="px-2.5 py-1.5">Tür</th>
                    <th className="px-2.5 py-1.5">Süre</th>
                    <th className="px-2.5 py-1.5">Yıllıktan</th>
                    <th className="px-2.5 py-1.5">Durum</th>
                    <th className="px-2.5 py-1.5">Onaylayan</th>
                    <th className="px-2.5 py-1.5">Açıklama</th>
                    <th className="px-2.5 py-1.5">Belge</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {leaves.map((leave) => (
                    <LeaveRow key={leave.id} leave={leave} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Section>
    </div>
    </div>
  );
}

/**
 * Geniş ekranda kart gövdelerinin en fazla yüksekliği: sayfa kaymaz, kartlar
 * kendi içinde kayar. 430px ≈ üst menü + kişi başlığı + sekmeler + kart başlığı.
 * Sayfa yine de biraz kayarsa bu sayıyı büyüt, boşluk kalırsa küçült.
 */
const CARD_BODY_HEIGHT = "xl:max-h-[calc(100dvh-430px)] xl:overflow-y-auto";
/** Tablo: kartın üstündeki "onaylanan" satırı sabit kaldığı için biraz daha kısa */
const TABLE_BODY_HEIGHT = "xl:max-h-[calc(100dvh-465px)] xl:overflow-y-auto";

function BalanceView({ balance }: { balance: AnnualBalance }) {
  const { opening } = balance;

  if (!opening) {
    return (
      <div className="flex flex-col gap-1.5 text-[13px] text-muted-foreground">
        <p className="flex items-start gap-2">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
          <span>
            <strong className="text-foreground">Kalan yıllık izin henüz girilmedi.</strong>{" "}
            Düzenle ile kişinin şu anki kalan iznini ve bu sayının hangi tarihe ait olduğunu
            girin. Girildikten sonra her işe giriş yıldönümünde kanuni hak kendiliğinden eklenir,
            kullanılan izinler düşülür.
          </span>
        </p>
        {!balance.startDate && (
          <p className="pl-6 text-[12px]">
            İşe başlama tarihi de girilmemiş: yıldönümünde hakkın eklenebilmesi için İş bilgileri
            sekmesinden girin.
          </p>
        )}
      </div>
    );
  }

  const remaining = balance.remaining ?? 0;
  const anniversary = nextAnniversary(balance);
  const row = (label: string, value: string, tone?: string) => (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("font-medium tabular-nums", tone)}>{value}</dd>
    </div>
  );

  return (
    <div className="flex flex-col gap-2">
      {/* Kalan: her zaman görünür */}
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[12px] text-muted-foreground">Kalan yıllık izin</span>
        <span
          className={cn(
            "text-2xl font-bold tabular-nums",
            remaining < 0 ? "text-destructive" : "text-teal-700 dark:text-teal-300",
          )}
        >
          {balance.remaining === null ? "—" : days(balance.remaining)}
        </span>
      </div>

      {/* Ayrıntı: açılır-kapanır */}
      <details open className="group/balance rounded-lg border border-border px-3 py-2">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-1.5 text-[12px] font-medium text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
          Hesap ve tarihler
          <ChevronDown
            className="size-3.5 transition-transform group-open/balance:rotate-180"
            aria-hidden
          />
        </summary>
        <dl className="mt-2 flex flex-col gap-1 text-[12px]">
          {row(`Devir (${formatDate(opening.date) ?? "—"})`, days(opening.days))}
          {(balance.entitled ?? 0) > 0 && row("+ Yeni hak", days(balance.entitled ?? 0))}
          {row("− Kullanılan", days(balance.used))}
          <div className="my-0.5 border-t border-border" />
          {row(
            "= Kalan",
            balance.remaining === null ? "—" : days(balance.remaining),
            remaining < 0 ? "text-destructive" : "text-teal-700 dark:text-teal-300",
          )}
          {balance.pending > 0 &&
            row("Onay bekleyen", days(balance.pending), "text-amber-700 dark:text-amber-300")}
          {balance.planned > 0 &&
            row("Planlı (günü gelmemiş)", days(balance.planned), "text-sky-700 dark:text-sky-300")}
          <div className="my-0.5 border-t border-border" />
          {row(
            "İşe başlama",
            ((balance.startDate && formatDate(balance.startDate)) || "—") +
              (balance.serviceYears !== null ? ` · ${balance.serviceYears} yıl` : ""),
          )}
          {anniversary && row("Sonraki hak", anniversary)}
        </dl>
      </details>
    <HowCalculated balance={balance} />
    </div>
  );
}

/** "00 – Senelik İzin" → kod rozeti ve ad */
function LeaveTypeCell({ leave }: { leave: LeaveListItem }) {
  const code = LEAVE_TYPES.find((item) => item.value === leave.type)?.code ?? null;
  const name = leaveTypeFullLabel(leave).replace(/^\d{2} – /, "");
  return (
    <span className="flex max-w-[240px] items-center gap-1.5" title={name}>
      <span
        className={cn(
          "inline-flex h-4 min-w-6 shrink-0 items-center justify-center rounded px-1 font-mono text-[10px] font-semibold",
          code ? "bg-teal-500/15 text-teal-800 dark:text-teal-200" : "bg-secondary text-subtle",
        )}
      >
        {code ?? (leave.type ? "eski" : "—")}
      </span>
      <span className={cn("truncate", !code && "text-muted-foreground")}>{name}</span>
    </span>
  );
}

/** "Nasıl hesaplanır?": kalan izin sayısının nereden çıktığı (açılır-kapanır) */
function HowCalculated({ balance }: { balance: AnnualBalance }) {
  if (balance.remaining === null) return null;
  const { opening } = balance;
  const anniversary = nextAnniversary(balance);
  const entitled = balance.entitled ?? 0;

  return (
    <details className="group rounded-md bg-secondary/40 px-3 py-2 text-[12px] leading-5 text-muted-foreground">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-foreground [&::-webkit-details-marker]:hidden">
        <Info className="size-3.5" aria-hidden />
        Nasıl hesaplanır?
        <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="mt-2 flex flex-col gap-2">
        <p className="rounded bg-card px-2.5 py-1.5 font-medium tabular-nums text-foreground">
          {opening
            ? `Devir ${days(opening.days)} + Sonradan eklenen hak ${days(entitled)} − Kullanılan ${days(balance.used)} = Kalan ${days(balance.remaining)}`
            : `Bu izin yılı hakkı ${days(entitled)} − Kullanılan ${days(balance.used)} = Kalan ${days(balance.remaining)}`}
        </p>
        <ul className="flex list-disc flex-col gap-1 pl-4">
          {opening ? (
            <>
              <li>
                <strong className="text-foreground">Devir:</strong> {formatDate(opening.date)}{" "}
                itibarıyla Excel&apos;den girilen kalan izin
                {opening.note ? ` (${opening.note})` : ""}.
              </li>
              <li>
                <strong className="text-foreground">Sonradan eklenen hak:</strong> bu tarihten
                sonraki işe giriş yıldönümlerinde eklenen kanuni hak.
              </li>
              <li>
                <strong className="text-foreground">Kullanılan:</strong> {formatDate(opening.date)}{" "}
                ve sonrasında başlayan, onaylanmış ve yıllık izinden düşülen izinler.
              </li>
            </>
          ) : (
            <>
              <li>
                <strong className="text-foreground">İzin yılı:</strong> işe giriş yıldönümünde
                başlar
                {balance.periodStart && balance.periodEnd
                  ? ` (${formatDate(balance.periodStart)} – ${formatDate(balance.periodEnd)})`
                  : ""}
                .
              </li>
              <li>
                <strong className="text-foreground">Hak:</strong> kıdeme göre
                {balance.serviceYears !== null ? ` (${balance.serviceYears} yıl)` : ""}: 1–5 yıl
                14 gün, 5–15 yıl 20 gün, 15 yıl ve üzeri 26 gün. 18 yaş ve altı ile 50 yaş ve üstü
                için en az 20 gün. İlk yıl dolmadan hak yoktur.
              </li>
              <li>
                <strong className="text-foreground">Kullanılan:</strong> bu izin yılında
                onaylanmış ve yıllık izinden düşülen izinler.
              </li>
              <li>
                Önceki yıllardan kalan izin bu hesaba dahil değil. Excel&apos;deki bakiye
                Düzenle ile devir olarak girilebilir.
              </li>
            </>
          )}
          {balance.pending > 0 && (
            <li>
              Onay bekleyen {days(balance.pending)} henüz düşülmedi; onaylanınca düşer.
            </li>
          )}
          {anniversary && (
            <li>
              Bir sonraki işe giriş yıldönümü {anniversary}:{" "}
              {opening
                ? "o gün yeni yılın kanuni hakkı kalana eklenir."
                : "o gün yeni izin yılı başlar ve o yılın hakkı hesaplanır."}
            </li>
          )}
          <li>Raporlu, ücretsiz ve yasal mazeret izinleri yıllık izinden düşmez.</li>
        </ul>
      </div>
    </details>
  );
}

/** Bir sonraki işe giriş yıldönümü (hak bu gün eklenir) */
function nextAnniversary(balance: AnnualBalance): string | null {
  if (!balance.periodEnd) return null;
  const date = new Date(`${balance.periodEnd}T12:00:00`);
  date.setDate(date.getDate() + 1);
  return date.toLocaleDateString("tr-TR");
}

function OpeningForm({
  form,
  onChange,
  disabled,
  balance,
}: {
  form: { days: string; date: string; note: string };
  onChange: (form: { days: string; date: string; note: string }) => void;
  disabled: boolean;
  balance: AnnualBalance;
}) {
  const raw = form.days.trim().replace(",", ".");
  const value = raw === "" ? null : Number(raw);
  const valid = value !== null && Number.isFinite(value);
  const anniversary = nextAnniversary(balance);

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-2">
        <label className="flex flex-col gap-1 text-[11px] text-subtle">
          Kalan yıllık izin (gün)
          <input
            inputMode="decimal"
            value={form.days}
            disabled={disabled}
            placeholder="ör. 12,5"
            onChange={(event) => onChange({ ...form, days: event.target.value })}
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1 text-[11px] text-subtle">
          Hangi tarih itibarıyla
          <input
            type="date"
            value={form.date}
            disabled={disabled}
            onChange={(event) => onChange({ ...form, date: event.target.value })}
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1 text-[11px] text-subtle">
          Not (isteğe bağlı)
          <input
            value={form.note}
            maxLength={300}
            disabled={disabled}
            placeholder="ör. Excel'den devir"
            onChange={(event) => onChange({ ...form, note: event.target.value })}
            className={inputClass}
          />
        </label>
      </div>
      {/* Kaydedince ne olacak: girilen değerlere göre önizleme */}
      <p className="rounded-md border border-ring/40 bg-accent/40 px-3 py-2 text-[12px] leading-5">
        {value === null ? (
          <>
            <strong>Kaydedince:</strong> girilen bakiye kaldırılır; kalan izin yeniden girilene
            kadar hesaplanmaz ve gösterilmez.
          </>
        ) : !valid ? (
          <>Gün sayısını rakamla yazın (ör. 14 ya da 12,5).</>
        ) : (
          <>
            <strong>Kaydedince:</strong> {formatDate(form.date) ?? "seçilen tarih"} itibarıyla
            kalan izin <strong>{days(value)}</strong> olarak başlar.{" "}
            {form.date && (
              <>
                {formatDate(form.date)} ve sonrasında başlayan onaylı yıllık izinler bu sayıdan
                düşülür.{" "}
              </>
            )}
            {anniversary
              ? `Bir sonraki işe giriş yıldönümünde (${anniversary}) kanuni hak kendiliğinden eklenir.`
              : "İşe başlama tarihi girilmediği için yıldönümünde hak eklenemez; önce İş bilgileri sekmesinden tarihi girin."}
          </>
        )}
      </p>

      <details className="group rounded-md bg-secondary/40 px-3 py-2 text-[12px] leading-5 text-muted-foreground">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold text-foreground [&::-webkit-details-marker]:hidden">
          <Info className="size-3.5" aria-hidden />
          Nasıl doldurulur?
          <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-4">
          <li>
            <strong className="text-foreground">Kalan yıllık izin:</strong> Excel&apos;deki
            &quot;kalan izin&quot; sütunundaki sayıyı yazın. Yarım gün için virgül kullanın (12,5).
            Kişi hakkından fazla izin kullandıysa (avans izin) eksi yazın (-2).
          </li>
          <li>
            <strong className="text-foreground">Hangi tarih itibarıyla:</strong> Excel&apos;deki
            sayının en son güncellendiği gün. O güne kadar kullanılan izinler Excel&apos;de zaten
            düşülmüş kabul edilir. Bu tarihte ve sonrasında başlayan izinler sistemde ayrıca
            düşülür. Bir izni hem Excel&apos;den düştüyseniz hem de sistemde bu tarihten sonra
            kayıtlıysa iki kez düşülür. Tarihi buna göre seçin.
          </li>
          <li>
            <strong className="text-foreground">Kanuni hak:</strong> her işe giriş yıldönümünde
            kendiliğinden eklenir: 1–5 yıl arası 14 gün, 5–15 yıl arası 20 gün, 15 yıl ve üzeri 26
            gün. 18 yaş ve altı ile 50 yaş ve üstü için en az 20 gündür. Seçtiğiniz tarihten önceki
            yıldönümlerinin hakkı Excel&apos;deki sayının içinde kabul edilir, tekrar eklenmez.
          </li>
          <li>
            <strong className="text-foreground">Neler düşer:</strong> yalnızca onaylanmış ve
            yıllık izinden düşülen izinler (listede &quot;Yıllıktan&quot; sütununda gün yazanlar).
            Raporlu, ücretsiz ya da yasal mazeret izinleri düşmez. Onay bekleyen izinler ayrı
            gösterilir, onaylanınca düşer.
          </li>
          <li>
            <strong className="text-foreground">Kaldırmak için:</strong> gün alanını boşaltıp
            kaydedin.
          </li>
        </ul>
      </details>
    </div>
  );
}

/** Kanuni mazeret izni hakları: kullanılan / kalan (kişi kartı ve İzinlerim) */
/** Kanuni mazeret izni süreleri: küçük bir bilgi satırı (İK için) */
function ExcuseInfo() {
  const items = EXCUSE_REASONS.filter((item) => !item.legacy);
  return (
    <p className="flex items-start gap-1.5 px-1 text-[11px] leading-4 text-subtle">
      <Info className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>
        Mazeret izni (bilgi, 4857 s. İş Kanunu Ek Md. 2):{" "}
        {items
          .map((item) =>
            item.days ? `${item.label} ${item.days} gün` : `${item.label} yılda 10 güne kadar`,
          )
          .join(" · ")}
        . Ücretlidir, yıllık izinden düşmez; Kokpit&apos;te izin kodlarından uygun olanla girilir.
      </span>
    </p>
  );
}

export function ExcuseBalanceList({ items }: { items: ExcuseBalance[] }) {
  if (items.length === 0) return null;
  const format = (value: number) =>
    value.toLocaleString("tr-TR", { maximumFractionDigits: 1 });

  return (
    <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
      {items.map((item) => {
        const over = item.used > item.limit;
        const full = item.remaining === 0;
        return (
          <li
            key={item.reason}
            className={cn(
              "flex flex-col gap-1 rounded-lg border px-3 py-2",
              over
                ? "border-destructive/40 bg-destructive/5"
                : full
                  ? "border-amber-500/40 bg-amber-500/[0.06]"
                  : "border-border",
            )}
          >
            <span className="text-[12px] font-semibold">{item.label}</span>
            <span className="text-lg font-semibold tabular-nums">
              {format(item.remaining)}
              <span className="text-xs font-normal text-muted-foreground">
                {" "}
                / {format(item.limit)} gün kaldı
              </span>
            </span>
            <span className="text-[11px] leading-4 text-subtle">
              {item.used > 0 ? `${format(item.used)} gün kullanıldı / talep edildi · ` : ""}
              {item.note}
            </span>
            {over && (
              <span className="text-[11px] font-medium text-destructive">
                Kanuni sınır {format(item.used - item.limit)} gün aşılmış.
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const KIND_STYLES: Record<LeaveLedgerEntry["kind"], string> = {
  OPENING: "bg-sky-500/15 text-sky-800 dark:text-sky-200",
  PERIOD: "bg-teal-500/15 text-teal-800 dark:text-teal-200",
  GRANT: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
  LEAVE: "bg-amber-500/15 text-amber-800 dark:text-amber-200",
};

const KIND_LABELS: Record<LeaveLedgerEntry["kind"], string> = {
  OPENING: "Devir",
  PERIOD: "Hak",
  GRANT: "Hak",
  LEAVE: "Düşülen",
};

function signed(value: number): string {
  const text = Math.abs(value).toLocaleString("tr-TR", { maximumFractionDigits: 1 });
  return value > 0 ? `+${text}` : value < 0 ? `−${text}` : "0";
}

/** Kalan yıllık iznin hareket dökümü: devir, eklenen haklar, düşülen izinler */
export function LeaveLedger({
  data,
}: {
  data: Pick<PersonLeaves, "ledger" | "nextGrant" | "balance">;
}) {
  const { ledger, nextGrant, balance } = data;

  if (ledger.length === 0) {
    return (
      <p className="text-[13px] text-muted-foreground">
        Kalan izin henüz girilmedi. Yıllık izin kutusunda Düzenle ile girildikten sonra devir,
        yıldönümünde eklenen haklar ve düşülen izinler burada listelenir.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {nextGrant && (
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-md border border-dashed border-emerald-500/50 bg-emerald-500/[0.06] px-3 py-2 text-[12px]">
          <span className="font-semibold text-emerald-800 dark:text-emerald-200">
            Gelecek: {formatDate(nextGrant.date)} · {nextGrant.title} · +{days(nextGrant.days)}
          </span>
          <span className="text-muted-foreground">{nextGrant.detail}</span>
        </p>
      )}

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full min-w-[760px] text-left text-[13px]">
          <thead className="bg-secondary/40 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2">Tarih</th>
              <th className="px-3 py-2">Hareket</th>
              <th className="px-3 py-2">Nasıl hesaplandı</th>
              <th className="px-3 py-2 text-right">Gün</th>
              <th className="px-3 py-2 text-right">Bakiye</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {ledger.map((entry, index) => (
              <tr key={`${entry.date}-${entry.kind}-${index}`} className="align-top">
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                  {formatDate(entry.date)}
                  {entry.upcoming && (
                    <span className="ml-1.5 rounded bg-secondary px-1 text-[10px] font-medium text-muted-foreground">
                      ileri tarihli
                    </span>
                  )}
                </td>
                <td className="px-3 py-2">
                  <span className="flex flex-col items-start gap-1">
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                        KIND_STYLES[entry.kind],
                      )}
                    >
                      {KIND_LABELS[entry.kind]}
                    </span>
                    <span className="font-medium">{entry.title}</span>
                  </span>
                </td>
                <td className="max-w-[360px] px-3 py-2 text-[12px] leading-5 text-muted-foreground">
                  {entry.detail}
                </td>
                <td
                  className={cn(
                    "whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums",
                    entry.change > 0 && "text-emerald-700 dark:text-emerald-300",
                    entry.change < 0 && "text-amber-700 dark:text-amber-300",
                  )}
                >
                  {signed(entry.change)}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums">
                  {entry.balance.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-border bg-secondary/30">
            <tr>
              <td colSpan={4} className="px-3 py-2 text-right text-[12px] font-semibold">
                Kalan yıllık izin
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-right text-[14px] font-bold tabular-nums">
                {balance.remaining === null ? "—" : days(balance.remaining)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {balance.planned > 0 && (
        <p className="text-[12px] text-muted-foreground">
          Planlanan {days(balance.planned)} (onaylı, günü henüz geçmemiş izinler) bu dökümde yok;
          izin günü geçip PDKS kontrolünden geçince düşülen olarak eklenir.
        </p>
      )}

      {balance.pending > 0 && (
        <p className="text-[12px] text-muted-foreground">
          Onay bekleyen {days(balance.pending)} bu dökümde yok; onaylanınca düşülen olarak eklenir.
        </p>
      )}
    </div>
  );
}

function LeaveRow({ leave }: { leave: LeaveListItem }) {
  const approvers = [
    ...new Set(
      [leave.managerApprovedBy?.fullName, leave.decidedBy?.fullName].filter(
        (name): name is string => !!name,
      ),
    ),
  ];
  const closed = !isActive(leave);

  return (
    // Satırlar tek satır: uzun metinler kısalır, tamamı üzerine gelince görünür
    <tr className={cn("align-middle whitespace-nowrap", closed && "text-muted-foreground")}>
      <td className="whitespace-nowrap px-2.5 py-1 tabular-nums">{dateRange(leave)}</td>
      <td className="px-2.5 py-1">
        <LeaveTypeCell leave={leave} />
      </td>
      <td className="whitespace-nowrap px-2.5 py-1 tabular-nums">{leaveDuration(leave)}</td>
      <td className="whitespace-nowrap px-2.5 py-1 tabular-nums">
        {leave.deductAnnual ? (
          <span className="font-semibold text-teal-700 dark:text-teal-300">
            −{days(leave.workDays)}
          </span>
        ) : (
          <span className="text-subtle">—</span>
        )}
      </td>
      <td className="px-2.5 py-1">
        <span
          className={cn(
            "whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-medium",
            STATUS_STYLES[leave.status],
          )}
        >
          {leaveStatusText(leave)}
        </span>
      </td>
      <td className="px-2.5 py-1" title={approvers.join(" → ")}>
        <span className="block max-w-[200px] truncate">
          {approvers.length > 0 ? approvers.join(" → ") : <span className="text-subtle">—</span>}
        </span>
      </td>
      <td
        className="px-2.5 py-1"
        title={[leave.note, leave.decisionNote && `Karar notu: ${leave.decisionNote}`]
          .filter(Boolean)
          .join("\n")}
      >
        <span className="block max-w-[220px] truncate">
          {leave.note || leave.decisionNote ? (
            <>
              {leave.note}
              {leave.decisionNote && (
                <span className="text-subtle">
                  {leave.note ? " · " : ""}Karar notu: {leave.decisionNote}
                </span>
              )}
            </>
          ) : (
            <span className="text-subtle">—</span>
          )}
        </span>
      </td>
      <td className="px-2.5 py-1">
        {(leave.attachments?.length ?? 0) > 0 ? (
          <LeaveFiles leave={leave} compact />
        ) : (
          <span className="text-subtle">—</span>
        )}
      </td>
    </tr>
  );
}
