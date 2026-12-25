"use client";

import { useEffect, useState } from "react";

import {
  fetchKvkSheet,
  updateKvkFirm,
  type KvkExpert,
  type KvkOverview,
  type KvkSheetFirm,
} from "@/lib/kvk";
import { cn } from "@/lib/utils";

import {
  daysText,
  errorText,
  formatKvkDate,
  isOverdue,
  isSoon,
  KVK_DOCUMENTS,
  KVK_TONES,
  kvkTone,
  matchesKvkSearch,
} from "./kvk-shared";

type Column = {
  key: string;
  label: string;
  width: number;
  text: (firm: KvkSheetFirm) => string | null;
  /** Hücre rengi (Excel'deki anlamıyla) */
  tone?: (firm: KvkSheetFirm) => string | false | undefined;
  /** Ücret sütunu: 0 güncel ücret, diğerleri yıl */
  fee?: number;
};

const YELLOW = "bg-[#fff200] text-[#0b2a33]";

const yesNo = (value: boolean | null) =>
  value === null ? null : value ? "VAR" : "YOK";
const date = (value: string | null) => (value ? formatKvkDate(value) : null);
const months = (value: number | null) => (value ? `${value} ay` : null);

/** Sütunlar SÖZLEŞME sayfasındaki sırayla; yıllar kayıtlardan gelir */
function columnsOf(
  firms: KvkSheetFirm[],
  experts: Map<number, string>,
): Column[] {
  const yearsWith = (field: "fee" | "training") =>
    [
      ...new Set(
        firms.flatMap((firm) =>
          firm.years.filter((item) => item[field]).map((item) => item.year),
        ),
      ),
    ].sort((a, b) => b - a);
  const plain = (
    key: keyof KvkSheetFirm,
    label: string,
    width: number,
  ): Column => ({
    key,
    label,
    width,
    text: (firm) => {
      const value = firm[key];
      return value === null || value === "" ? null : String(value);
    },
  });

  return [
    {
      key: "expert",
      label: "KVK uzmanı",
      width: 110,
      text: (firm) =>
        firm.expertId ? (experts.get(firm.expertId) ?? null) : "Atanmamış",
    },
    plain("consultingNo", "Danışmanlık sıra no", 90),
    plain("prokvkNo", "ProKVK sıra no", 80),
    {
      key: "prokvkOpenedAt",
      label: "ProKVK hesap açılışı",
      width: 90,
      text: (firm) => date(firm.prokvkOpenedAt),
    },
    plain("signedBy", "Sözleşmeyi imzalayan", 120),
    {
      key: "verbis",
      label: "VERBİS kaydı",
      width: 64,
      text: (firm) => yesNo(firm.verbisRegistered),
    },
    plain("contactName", "Yetkili", 170),
    plain("phone", "İletişim", 130),
    plain("email", "Mail", 180),
    plain("description", "Açıklama", 150),
    plain("address", "Adres", 200),
    plain("meetingBy", "Randevuyu alan", 100),
    plain("visitedBy", "Randevuya giden", 100),
    plain("offerText", "Teklif verilen rakam", 130),
    {
      key: "contractDate",
      label: "Sözleşme tarihi",
      width: 96,
      text: (firm) => firm.contractDateText ?? date(firm.contractDate),
    },
    {
      key: "endDate",
      label: "Bitiş tarihi",
      width: 86,
      text: (firm) => date(firm.endDate),
    },
    plain("salesperson", "Satışçı", 100),
    {
      key: "consultingAutoRenew",
      label: "Otomatik uzama",
      width: 72,
      text: (firm) => yesNo(firm.consultingAutoRenew),
      tone: (firm) =>
        firm.consultingAutoRenew === false && "bg-[#e97132] text-[#0b2a33]",
    },
    {
      key: "consultingDocument",
      label: "Sözleşme",
      width: 80,
      text: (firm) => KVK_DOCUMENTS[firm.consultingDocument],
    },
    {
      key: "durationMonths",
      label: "Sözleşme süresi",
      width: 72,
      text: (firm) => months(firm.durationMonths),
    },
    {
      key: "daysLeft",
      label: "Uzamaya kalan",
      width: 96,
      text: (firm) =>
        firm.renewal.daysLeft === null ? null : daysText(firm.renewal.daysLeft),
      tone: (firm) =>
        isOverdue(firm)
          ? "bg-red-100 text-red-800"
          : isSoon(firm) && "bg-amber-100 text-amber-900",
    },
    {
      key: "prokvkAutoRenew",
      label: "ProKVK uzama",
      width: 72,
      text: (firm) => yesNo(firm.prokvkAutoRenew),
    },
    {
      key: "prokvkDocument",
      label: "ProKVK sözleşme",
      width: 150,
      text: (firm) =>
        firm.prokvkNote ??
        (firm.prokvkDocument === "NONE"
          ? null
          : KVK_DOCUMENTS[firm.prokvkDocument]),
      tone: (firm) =>
        ({
          NONE: false as const,
          COPY: "bg-[#e97132] text-[#0b2a33]",
          ORIGINAL: "bg-[#7030a0] text-white",
        })[firm.prokvkDocument],
    },
    {
      key: "prokvkCpi",
      label: "ProKVK TÜFE",
      width: 64,
      text: (firm) => yesNo(firm.prokvkCpi),
    },
    {
      key: "prokvkMonths",
      label: "ProKVK süresi",
      width: 64,
      text: (firm) => months(firm.prokvkMonths),
    },
    {
      ...plain("currentFee", "Güncel ücret", 130),
      fee: 0,
      tone: (firm) => firm.currentFeeInvoiced === true && YELLOW,
    },
    ...yearsWith("fee").map((year): Column => ({
      key: `fee-${year}`,
      label: `${year} ücreti`,
      width: 120,
      fee: year,
      text: (firm) =>
        firm.years.find((item) => item.year === year)?.fee ?? null,
      tone: (firm) =>
        firm.years.find((item) => item.year === year)?.feeInvoiced === true &&
        YELLOW,
    })),
    plain("auditFee", "Denetim ücreti", 110),
    plain("auditCount", "Denetim sayısı", 64),
    plain("expertHistory", "Uzman geçmişi", 140),
    ...yearsWith("training").map((year): Column => ({
      key: `training-${year}`,
      label: `${year} eğitimi`,
      width: 120,
      text: (firm) =>
        firm.years.find((item) => item.year === year)?.training ?? null,
    })),
    {
      key: "notes",
      label: "Özel notlar",
      width: 420,
      text: (firm) => firm.notes.join("\n") || null,
    },
  ];
}

const NAME_WIDTH = 190;
const CELL = "border-r border-b border-[#5f7a83]/45 px-1.5";

/**
 * Tüm liste: Excel'deki SÖZLEŞME sayfası. Bütün firmalar alt alta, bütün
 * bilgiler yan yana; firma adı ve başlık kaydırırken yerinde kalır. Seçilen
 * hücrenin tamamı üstteki satırda okunur, ücretin faturası oradan işaretlenir.
 */
export function KvkSheet({
  experts,
  source,
  search,
  searchBox,
  onOpen,
  onChanged,
}: {
  experts: KvkExpert[];
  /** Başka sekmede bir şey değişince yenilenir, liste yeniden okunur */
  source: KvkOverview;
  search: string;
  searchBox: React.ReactNode;
  onOpen: (id: number) => void;
  onChanged: () => void;
}) {
  const [firms, setFirms] = useState<KvkSheetFirm[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expertId, setExpertId] = useState("");
  const [selected, setSelected] = useState<{
    firmId: number;
    key: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchKvkSheet()
      .then((result) => !cancelled && setFirms(result))
      .catch((reason) => !cancelled && setError(errorText(reason)));
    return () => {
      cancelled = true;
    };
  }, [source]);

  if (!firms) {
    return (
      <p className="rounded-xl border border-border bg-card px-4 py-12 text-center text-sm text-muted-foreground">
        {error ?? "Yükleniyor…"}
      </p>
    );
  }

  const names = new Map(experts.map((expert) => [expert.id, expert.name]));
  const order = new Map(experts.map((expert, index) => [expert.id, index]));
  const place = (firm: KvkSheetFirm) =>
    firm.expertId === null ? -1 : (order.get(firm.expertId) ?? 0);
  const columns = columnsOf(firms, names);
  const rows = firms
    .filter(
      (firm) =>
        (expertId === "" || String(firm.expertId) === expertId) &&
        (!search || matchesKvkSearch(firm, search)),
    )
    .sort((a, b) => place(a) - place(b) || a.id - b.id);

  const firm = rows.find((item) => item.id === selected?.firmId);
  const column = columns.find((item) => item.key === selected?.key);
  const text = firm && column ? column.text(firm) : null;
  const year = firm?.years.find((item) => item.year === column?.fee);
  const invoiced =
    column?.fee === 0 ? firm?.currentFeeInvoiced : year?.feeInvoiced;

  const setInvoiced = async (value: boolean) => {
    if (!firm || column?.fee === undefined) return;
    setBusy(true);
    setError(null);
    try {
      await updateKvkFirm(
        firm.id,
        column.fee === 0
          ? { currentFeeInvoiced: value }
          : { years: year ? [{ ...year, feeInvoiced: value }] : [] },
      );
      setFirms(await fetchKvkSheet());
      onChanged();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Tüm liste"
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card"
    >
      <div className="flex items-center gap-3 border-b border-border px-3 py-2">
        <div className="max-h-16 min-h-9 min-w-0 flex-1 overflow-y-auto rounded-lg border border-input bg-background px-2.5 py-1.5 text-[13px] leading-snug">
          {error ? (
            <span role="alert" className="font-medium text-destructive">
              {error}
            </span>
          ) : firm && column ? (
            <>
              <b className="mr-2">
                {firm.displayName} · {column.label}:
              </b>
              <span className="break-words whitespace-pre-line">
                {text ?? "boş"}
              </span>
            </>
          ) : (
            <span className="text-muted-foreground">
              Bir hücreye tıklayın, tamamı burada görünür. Firma adına
              tıklayınca firma açılır.
            </span>
          )}
        </div>
        {firm && column?.fee !== undefined && text ? (
          <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-sm font-medium">
            <input
              type="checkbox"
              checked={invoiced === true}
              disabled={busy}
              onChange={(event) => void setInvoiced(event.target.checked)}
              className="size-4 accent-primary"
            />
            Faturası kesildi
          </label>
        ) : (
          <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
            <span
              aria-hidden
              className={cn("size-3 border border-foreground/40", YELLOW)}
            />
            Faturası kesildi
          </span>
        )}
        <select
          aria-label="Uzman"
          value={expertId}
          onChange={(event) => setExpertId(event.target.value)}
          className="h-9 max-w-44 rounded-lg border border-input bg-background px-2 text-sm font-medium"
        >
          <option value="">Tüm uzmanlar</option>
          {firms.some((item) => item.expertId === null) && (
            <option value="null">Atanmamış</option>
          )}
          {experts
            .filter((expert) => expert.isActive)
            .map((expert) => (
              <option key={expert.id} value={expert.id}>
                {expert.name}
              </option>
            ))}
        </select>
        {searchBox}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        <table
          style={{
            width:
              NAME_WIDTH + columns.reduce((sum, item) => sum + item.width, 0),
          }}
          className="table-fixed border-separate border-spacing-0 text-left text-xs"
        >
          <colgroup>
            <col style={{ width: NAME_WIDTH }} />
            {columns.map((item) => (
              <col key={item.key} style={{ width: item.width }} />
            ))}
          </colgroup>
          <thead>
            <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:z-10 [&>th]:h-9 [&>th]:bg-muted [&>th]:leading-tight [&>th]:font-semibold">
              <th
                scope="col"
                className={cn(CELL, "left-0 !z-20 border-r-2 border-[#5f7a83]")}
              >
                Firma adı ({rows.length})
              </th>
              {columns.map((item) => (
                <th key={item.key} scope="col" className={CELL}>
                  {item.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((item) => (
              <tr key={item.id}>
                <th
                  scope="row"
                  className={cn(
                    CELL,
                    "sticky left-0 h-[23px] border-r-2 border-r-[#5f7a83] font-semibold",
                    KVK_TONES[kvkTone(item)].cell,
                  )}
                >
                  <button
                    type="button"
                    title={item.name}
                    onClick={() => onOpen(item.id)}
                    className="block w-full cursor-pointer truncate text-left hover:underline"
                  >
                    {item.displayName}
                  </button>
                </th>
                {columns.map((entry) => {
                  const value = entry.text(item);
                  const active =
                    selected?.firmId === item.id && selected.key === entry.key;
                  return (
                    <td
                      key={entry.key}
                      title={value ?? undefined}
                      onClick={() =>
                        setSelected({ firmId: item.id, key: entry.key })
                      }
                      className={cn(
                        CELL,
                        "h-[23px] cursor-cell truncate",
                        value && entry.tone?.(item),
                        active && "outline-2 -outline-offset-2 outline-primary",
                      )}
                    >
                      {value}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            Aramaya uyan firma yok.
          </p>
        )}
      </div>
    </section>
  );
}
