"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, Pencil, Trash2 } from "lucide-react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  addKvkNote,
  deleteKvkNote,
  fetchKvkFirm,
  updateKvkFirm,
  type KvkExpert,
  type KvkFirmDetail,
  type KvkFirmInput,
  type KvkNote,
} from "@/lib/kvk";
import { cn } from "@/lib/utils";

import { KvkCustomerPicker } from "./kvk-customer-picker";
import {
  errorText,
  formatKvkDate,
  isOverdue,
  isSoon,
  KVK_BILLING_LABELS,
  KVK_DOCUMENTS,
  KVK_TONES,
  KVK_TRACKING_LABELS,
  kvkTone,
} from "./kvk-shared";

/* ---------- Alan tanımları: görünüm ve düzenleme formu bunlardan çizilir ---------- */

type FieldType =
  | "text"
  | "area"
  | "date"
  | "number"
  | "yesno"
  | "flag"
  | { [value: string]: string };
type FieldKey = Exclude<keyof KvkFirmInput, "years" | "customerId">;
type Field = { key: FieldKey; label: string; type: FieldType; suffix?: string };
/** years: grubun altında yıl yıl ücret ya da eğitim satırları */
type Group = { title: string; fields: Field[]; years?: "fee" | "training" };

const f = (
  key: FieldKey,
  label: string,
  type: FieldType = "text",
  suffix?: string,
): Field => ({ key, label, type, suffix });

type TabKey = "all" | "contracts" | "contact" | "status" | "notes" | "history";

type TabItem = { key: TabKey; label: string; groups: Group[] };

const DETAIL_TABS: TabItem[] = [
  {
    key: "contracts",
    label: "Sözleşme ve ücret",
    groups: [
      {
        title: "Danışmanlık sözleşmesi",
        fields: [
          f("consultingDocument", "Sözleşme", KVK_DOCUMENTS),
          f("consultingNo", "Sıra no"),
          f("contractDate", "Sözleşme tarihi", "date"),
          f("endDate", "Bitiş tarihi", "date"),
          f("durationMonths", "Süre", "number", "ay"),
          f("autoRenew", "Otomatik uzama", "yesno"),
          f("signedBy", "İmzalayan"),
        ],
      },
      {
        title: "ProKVK",
        fields: [
          f("prokvkDocument", "Sözleşme", KVK_DOCUMENTS),
          f("prokvkNo", "Sıra no"),
          f("prokvkOpenedAt", "Hesap açılışı", "date"),
          f("prokvkMonths", "Süre", "number", "ay"),
          f("prokvkAutoRenew", "Otomatik uzama", "yesno"),
          f("prokvkCpi", "TÜFE maddesi", "yesno"),
          f("prokvkNote", "Not", "area"),
        ],
      },
      {
        title: "Ücretler",
        years: "fee",
        fields: [f("currentFee", "Güncel ücret")],
      },
    ],
  },
  {
    key: "contact",
    label: "Firma ve iletişim",
    groups: [
      {
        title: "Firma",
        fields: [
          f("name", "Resmi unvan"),
          f("shortName", "Kısa ad"),
          f("address", "Adres", "area"),
          f("description", "Açıklama", "area"),
        ],
      },
      {
        title: "İletişim",
        fields: [
          f("contactName", "Yetkili", "area"),
          f("phone", "Telefon"),
          f("email", "E-posta", "area"),
        ],
      },
    ],
  },
  {
    key: "status",
    label: "Satış, denetim ve takip",
    groups: [
      {
        title: "Satış",
        fields: [
          f("salesperson", "Satışçı"),
          f("meetingBy", "Randevuyu alan"),
          f("visitedBy", "Randevuya giden"),
          f("offerText", "Verilen teklif", "area"),
        ],
      },
      {
        title: "Denetim ve eğitim",
        years: "training",
        fields: [
          f("auditFee", "Denetim ücreti"),
          f("auditCount", "Denetim sayısı", "number"),
          f("expertHistory", "Uzman geçmişi"),
          f("verbisRegistered", "VERBİS kaydı", "yesno"),
        ],
      },
      {
        title: "Takip ve durum",
        fields: [
          f("tracking", "Takip sıklığı", KVK_TRACKING_LABELS),
          f("billing", "Fatura durumu", KVK_BILLING_LABELS),
          f("mustVisitMonthly", "Her ay ziyaret", "flag"),
          f("startYear", "Başlangıç yılı", "number"),
          f("returning", "Yeniden başladı", "flag"),
          f("inAudit", "Denetimde", "flag"),
          f("notStarted", "Başlanamadı", "flag"),
          f("status", "Hizmet", { ACTIVE: "Sürüyor", ENDED: "Bitti" }),
        ],
      },
    ],
  },
  { key: "notes", label: "Notlar", groups: [] },
  { key: "history", label: "Geçmiş", groups: [] },
];

/** Yeni eklenen firmanın formu: bütün bölümler tek seferde doldurulur */
const NEW_FIRM: TabItem = {
  key: "all",
  label: "Yeni firmanın bilgileri",
  groups: DETAIL_TABS.flatMap((item) => item.groups),
};

type Value = string | number | boolean | null;

/** Otomatik uzama listede iki sözleşmenin birleşimidir; formda danışmanlığınki düzenlenir */
function valueOf(firm: KvkFirmDetail, key: FieldKey): Value {
  return (key === "autoRenew" ? firm.consultingAutoRenew : firm[key]) as Value;
}

function show(value: Value, field: Field): string {
  if (field.type === "flag") return value ? "Evet" : "Hayır";
  if (value === null || value === "") return "–";
  if (field.type === "yesno") return value ? "Var" : "Yok";
  if (field.type === "date") return formatKvkDate(String(value));
  if (typeof field.type === "object")
    return field.type[String(value)] ?? String(value);
  return field.suffix ? `${value} ${field.suffix}` : String(value);
}

/* ---------- Firma sekmesi ---------- */

export function KvkFirmView({
  firmId,
  experts,
  startEditing,
  version,
  onChanged,
  onMove,
}: {
  firmId: number;
  experts: KvkExpert[];
  /** Yeni eklenen firma doğrudan bilgi formuyla açılır */
  startEditing: boolean;
  /** Uzmanı başka yerden değişince artar, firma yeniden okunur */
  version: number;
  onChanged: () => void;
  onMove: (firmIds: number[], expertId: number | null) => void;
}) {
  const [firm, setFirm] = useState<KvkFirmDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("contracts");
  /** section: açık bölüm düzenleniyor · all: yeni firmanın formu dolduruluyor */
  const [editing, setEditing] = useState<false | "section" | "all">(
    startEditing ? "all" : false,
  );

  useEffect(() => {
    let cancelled = false;
    fetchKvkFirm(firmId)
      .then((result) => {
        if (cancelled) return;
        setFirm(result);
        setError(null);
      })
      .catch((reason) => !cancelled && setError(errorText(reason)));
    return () => {
      cancelled = true;
    };
  }, [firmId, version]);

  const saved = useCallback(
    (next: KvkFirmDetail) => {
      setFirm(next);
      setEditing(false);
      onChanged();
    },
    [onChanged],
  );

  if (!firm) {
    return (
      <p className="rounded-xl border border-border bg-card px-4 py-12 text-center text-sm text-muted-foreground">
        {error ?? "Yükleniyor…"}
      </p>
    );
  }

  const section = DETAIL_TABS.find((item) => item.key === tab)!;
  const current = editing === "all" ? NEW_FIRM : section;
  const tone = KVK_TONES[kvkTone(firm)];

  return (
    <div className="flex flex-col gap-2">
      <section className="shrink-0 rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 py-1.5">
          <div className="flex min-w-0 flex-1 basis-72 flex-wrap items-baseline gap-x-3">
            <h2 className="text-lg font-semibold leading-tight">
              {firm.displayName}
            </h2>
            {firm.name !== firm.displayName && (
              <p className="text-[13px] text-muted-foreground">{firm.name}</p>
            )}
          </div>
          {firm.status === "ENDED" && (
            <span className="rounded-md bg-muted px-2.5 py-1 text-[13px] font-semibold">
              Hizmet bitti · {formatKvkDate(firm.endedAt)}
            </span>
          )}
          <span
            className={cn(
              "rounded-md border border-foreground/30 px-2.5 py-1 text-[13px] font-semibold",
              tone.cell,
            )}
          >
            {tone.meaning}
          </span>
          <label className="flex items-center gap-2 text-sm">
            KVK uzmanı
            <select
              value={firm.expertId ?? ""}
              onChange={(event) =>
                onMove(
                  [firm.id],
                  event.target.value ? Number(event.target.value) : null,
                )
              }
              className="h-9 rounded-lg border border-input bg-background px-2 text-sm font-medium"
            >
              <option value="">Atanmamış</option>
              {experts
                .filter(
                  (expert) => expert.isActive || expert.id === firm.expertId,
                )
                .map((expert) => (
                  <option key={expert.id} value={expert.id}>
                    {expert.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <Summary firm={firm} />
      </section>

      <section className="rounded-xl border border-border bg-card">
        <div className="sticky -top-(--kvk-edge) z-10 flex flex-wrap items-center gap-x-1 rounded-t-xl border-b border-border bg-card px-2">
          {editing === "all" ? (
            <h3 className="px-2 py-2.5 text-sm font-semibold">
              {NEW_FIRM.label}
            </h3>
          ) : (
            <div
              role="tablist"
              aria-label="Firma bilgileri"
              className="flex flex-wrap"
            >
              {DETAIL_TABS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  onClick={() => {
                    setTab(item.key);
                    setEditing(false);
                  }}
                  disabled={editing !== false}
                  className={cn(
                    "h-10 cursor-pointer border-b-2 px-3 text-sm disabled:cursor-default",
                    tab === item.key
                      ? "border-ring font-semibold"
                      : "border-transparent text-muted-foreground hover:text-foreground disabled:opacity-50",
                  )}
                >
                  {item.label}
                  {item.key === "notes" &&
                    firm.notes.length > 0 &&
                    ` (${firm.notes.length})`}
                </button>
              ))}
            </div>
          )}
          {current.groups.length > 0 && !editing && (
            <Button
              variant="outline"
              className="ml-auto"
              onClick={() => setEditing("section")}
            >
              <Pencil aria-hidden />
              Düzenle
            </Button>
          )}
        </div>

        <div role="tabpanel" className="p-2.5">
          {current.key === "notes" ? (
            <Notes firm={firm} onSaved={saved} />
          ) : current.key === "history" ? (
            <Lines items={firm.logs} empty="Henüz değişiklik yok." />
          ) : editing ? (
            <EditForm
              key={current.key}
              firm={firm}
              tab={current}
              onSaved={saved}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <View firm={firm} tab={current} />
          )}
        </div>
      </section>
    </div>
  );
}

/* ---------- Özet: ilk bakışta sorulanlar ---------- */

function Summary({ firm }: { firm: KvkFirmDetail }) {
  const { daysLeft, date, source } = firm.renewal;
  const months = firm.durationMonths ?? firm.prokvkMonths;
  const tiles: [string, string, boolean?][] = [
    [
      "KVKK danışmanlık sözleşmesi",
      KVK_DOCUMENTS[firm.consultingDocument],
      firm.consultingDocument !== "ORIGINAL",
    ],
    [
      "ProKVK sözleşmesi",
      KVK_DOCUMENTS[firm.prokvkDocument],
      firm.prokvkDocument !== "ORIGINAL",
    ],
    [
      "Otomatik yenileme",
      firm.autoRenew === null
        ? "Bilinmiyor"
        : // Danışmanlık sözleşmesinde yazmıyorsa bilgi ProKVK sözleşmesinden gelir
          `${firm.autoRenew ? "Var" : "Yok"}${firm.consultingAutoRenew === null ? " (ProKVK)" : ""}`,
      !firm.autoRenew,
    ],
    [
      source === "written" ? "Bitiş tarihi" : "Yenileme tarihi",
      formatKvkDate(date),
      date === null,
    ],
    [
      "Sözleşme tarihi ve süresi",
      `${firm.contractDateText ?? formatKvkDate(firm.contractDate)}${months ? ` · ${months} ay` : ""}`,
    ],
    ["Güncel ücret", firm.currentFee ?? "Kayıt yok", !firm.currentFee],
    ["Denetim ücreti", firm.auditFee ?? "Kayıt yok"],
    [
      "VERBİS kaydı",
      firm.verbisRegistered === null
        ? "Bilinmiyor"
        : firm.verbisRegistered
          ? "Var"
          : "Kayıt yok",
      !firm.verbisRegistered,
    ],
  ];
  const sourceText = {
    written: "Yazılı bitiş tarihine göre",
    calculated: "Sözleşme tarihi ve süreden hesaplandı",
    rolled: "Sözleşme otomatik uzadı, yeni dönemin bitişi",
  };

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2">
      <div className="basis-44">
        <p
          className={cn(
            "text-3xl leading-none font-semibold tabular-nums",
            isOverdue(firm)
              ? "text-red-700 dark:text-red-400"
              : isSoon(firm) && "text-warning",
          )}
        >
          {daysLeft === null ? "–" : Math.abs(daysLeft)}
        </p>
        <p className="text-sm font-medium">
          {daysLeft === null
            ? "Tarih yazılmamış"
            : daysLeft < 0
              ? "gün önce süresi doldu"
              : "gün kaldı"}
        </p>
        {source && (
          <p className="mt-1 text-xs text-muted-foreground">
            {sourceText[source]}
          </p>
        )}
      </div>
      <dl className="grid flex-1 basis-[540px] grid-cols-2 gap-1.5 lg:grid-cols-4">
        {tiles.map(([label, value, missing]) => (
          <div
            key={label}
            className={cn(
              "rounded-lg px-3 py-1",
              missing ? "bg-warning-muted" : "bg-muted/60",
            )}
          >
            <dt className="text-xs leading-tight text-muted-foreground">
              {label}
            </dt>
            <dd
              className={cn(
                "line-clamp-2 text-sm font-semibold break-words",
                missing && "text-warning",
              )}
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/* ---------- Görünüm ---------- */

/** Bir konunun bilgileri: başlığı olan küçük kutu */
function Box({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <h3 className="bg-muted px-3 py-1.5 text-[13px] font-semibold">
        {title}
      </h3>
      <div className="px-3 py-0.5">{children}</div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[112px_minmax(0,1fr)] gap-2 border-t border-border py-[3px] text-sm first:border-t-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "break-words whitespace-pre-line",
          value === "–" ? "text-muted-foreground" : "font-medium",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function View({ firm, tab }: { firm: KvkFirmDetail; tab: TabItem }) {
  const customer = firm.customer;
  return (
    <div className="grid gap-2.5 lg:grid-cols-3">
      {tab.groups.map((group) => (
        <Box key={group.title} title={group.title}>
          <dl>
            {group.fields.map((field) => (
              <Row
                key={field.key}
                label={field.label}
                value={show(valueOf(firm, field.key), field)}
              />
            ))}
            {group.years &&
              firm.years
                .filter((item) => item[group.years!])
                .map((item) => (
                  <Row
                    key={item.year}
                    label={`${item.year} ${group.years === "fee" ? "ücreti" : "eğitimi"}`}
                    value={item[group.years!]!}
                  />
                ))}
          </dl>
        </Box>
      ))}
      {tab.key === "contact" && (
        <Box title="Kokpit kaydı">
          {customer ? (
            <dl>
              <Row
                label="Unvan"
                value={
                  customer.isActive ? customer.name : `${customer.name} (pasif)`
                }
              />
              <Row label="Birimler" value={customer.units.join(", ") || "–"} />
              <Row
                label="Adres"
                value={
                  [customer.address1, customer.district, customer.city]
                    .filter(Boolean)
                    .join(" ") || "–"
                }
              />
              <Row
                label="Vergi"
                value={
                  [customer.taxOffice, customer.taxNumber]
                    .filter(Boolean)
                    .join(" / ") || "–"
                }
              />
            </dl>
          ) : (
            <p className="py-1.5 text-sm text-warning">
              Bu firma henüz Kokpit&apos;teki bir kayda bağlı değil. Bağlamak
              için Düzenle&apos;ye basın.
            </p>
          )}
        </Box>
      )}
    </div>
  );
}

/* ---------- Düzenleme ---------- */

const CONTROL =
  "w-full rounded-lg border border-input bg-background px-2.5 text-sm";

function EditForm({
  firm,
  tab,
  onSaved,
  onCancel,
}: {
  firm: KvkFirmDetail;
  tab: TabItem;
  onSaved: (firm: KvkFirmDetail) => void;
  onCancel: () => void;
}) {
  const fields = tab.groups.flatMap((group) => group.fields);
  const [values, setValues] = useState<Record<string, Value>>(() =>
    Object.fromEntries(
      fields.map((field) => [field.key, valueOf(firm, field.key)]),
    ),
  );
  const [customer, setCustomer] = useState<{ id: number; name: string } | null>(
    firm.customer,
  );
  const [years, setYears] = useState(() => {
    if (!tab.groups.some((group) => group.years)) return [];
    const thisYear = new Date().getFullYear();
    const list = new Set([
      ...firm.years.map((item) => item.year),
      thisYear,
      thisYear - 1,
    ]);
    return [...list]
      .sort((a, b) => b - a)
      .map((year) => {
        const old = firm.years.find((item) => item.year === year);
        return { year, fee: old?.fee ?? null, training: old?.training ?? null };
      });
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (key: string, value: Value) =>
    setValues((old) => ({ ...old, [key]: value }));

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const input: Record<string, unknown> = {};
    for (const field of fields) {
      if (values[field.key] !== valueOf(firm, field.key))
        input[field.key] = values[field.key];
    }
    if (
      (tab.key === "contact" || tab.key === "all") &&
      (customer?.id ?? null) !== firm.customerId
    )
      input.customerId = customer?.id ?? null;
    const changedYears = years.filter((item) => {
      const old = firm.years.find((entry) => entry.year === item.year);
      return (
        (old?.fee ?? null) !== (item.fee || null) ||
        (old?.training ?? null) !== (item.training || null)
      );
    });
    if (changedYears.length) input.years = changedYears;
    if (Object.keys(input).length === 0) return onCancel();

    setBusy(true);
    setError(null);
    try {
      onSaved(await updateKvkFirm(firm.id, input as KvkFirmInput));
    } catch (reason) {
      const detail =
        reason && typeof reason === "object" && "fieldErrors" in reason
          ? (reason.fieldErrors as { message: string }[])
          : [];
      setError(detail[0]?.message ?? errorText(reason));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-5">
      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
        {tab.groups.map((group) => (
          <fieldset key={group.title} className="flex min-w-0 flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold">
              {group.title}
            </legend>
            {group.fields.map((field) => (
              <FieldInput
                key={field.key}
                field={field}
                value={values[field.key]}
                onChange={(value) => set(field.key, value)}
              />
            ))}
            {group.years &&
              years.map((item) => (
                <label
                  key={item.year}
                  className="grid grid-cols-[minmax(110px,38%)_minmax(0,1fr)] items-center gap-3 text-sm"
                >
                  <span className="text-muted-foreground">
                    {item.year} {group.years === "fee" ? "ücreti" : "eğitimi"}
                  </span>
                  <Input
                    value={item[group.years!] ?? ""}
                    maxLength={300}
                    onChange={(event) =>
                      setYears((list) =>
                        list.map((entry) =>
                          entry.year === item.year
                            ? {
                                ...entry,
                                [group.years!]: event.target.value || null,
                              }
                            : entry,
                        ),
                      )
                    }
                  />
                </label>
              ))}
          </fieldset>
        ))}
        {(tab.key === "contact" || tab.key === "all") && (
          <div className="flex flex-col gap-2 lg:col-span-2 lg:w-1/2">
            <h3 className="text-sm font-semibold">Kokpit kaydı</h3>
            <KvkCustomerPicker
              value={customer}
              initialQuery={firm.displayName}
              onChange={setCustomer}
            />
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      <div className="sticky -bottom-[calc(var(--kvk-edge)+2px)] z-10 -mx-2.5 -mb-2.5 flex justify-end gap-2 rounded-b-xl border-t border-border bg-card px-4 py-3">
        <Button
          type="button"
          variant="outline"
          size="lg"
          onClick={onCancel}
          disabled={busy}
        >
          Vazgeç
        </Button>
        <Button type="submit" size="lg" disabled={busy}>
          {busy && <LoaderCircle className="animate-spin" aria-hidden />}
          Kaydet
        </Button>
      </div>
    </form>
  );
}

function FieldInput({
  field,
  value,
  onChange,
}: {
  field: Field;
  value: Value;
  onChange: (value: Value) => void;
}) {
  const text = value === null ? "" : String(value);
  if (field.type === "flag") {
    return (
      <label className="flex items-center gap-2 py-1 text-sm">
        <input
          type="checkbox"
          checked={Boolean(value)}
          onChange={(event) => onChange(event.target.checked)}
          className="size-4 accent-primary"
        />
        {field.label}
      </label>
    );
  }
  return (
    <label className="grid grid-cols-[minmax(110px,38%)_minmax(0,1fr)] items-center gap-3 text-sm">
      <span className="text-muted-foreground">
        {field.label}
        {field.suffix && ` (${field.suffix})`}
      </span>
      {field.type === "yesno" ? (
        <select
          value={value === null ? "" : value ? "1" : "0"}
          onChange={(event) =>
            onChange(
              event.target.value === "" ? null : event.target.value === "1",
            )
          }
          className={cn(CONTROL, "h-8")}
        >
          <option value="">Bilinmiyor</option>
          <option value="1">Var</option>
          <option value="0">Yok</option>
        </select>
      ) : typeof field.type === "object" ? (
        <select
          value={text}
          onChange={(event) => onChange(event.target.value)}
          className={cn(CONTROL, "h-8")}
        >
          {Object.entries(field.type).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      ) : field.type === "area" ? (
        <textarea
          value={text}
          rows={2}
          onChange={(event) => onChange(event.target.value || null)}
          className={cn(CONTROL, "py-1.5")}
        />
      ) : (
        <Input
          type={field.type}
          value={text}
          onChange={(event) =>
            onChange(
              event.target.value === ""
                ? null
                : field.type === "number"
                  ? Number(event.target.value)
                  : event.target.value,
            )
          }
        />
      )}
    </label>
  );
}

/* ---------- Notlar ve geçmiş ---------- */

function Notes({
  firm,
  onSaved,
}: {
  firm: KvkFirmDetail;
  onSaved: (firm: KvkFirmDetail) => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<KvkNote | null>(null);

  const run = async (action: Promise<KvkFirmDetail>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await action);
      after?.();
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim())
            void run(addKvkNote(firm.id, text), () => setText(""));
        }}
        className="flex flex-wrap items-end gap-2"
      >
        <textarea
          aria-label="Yeni not"
          value={text}
          rows={2}
          maxLength={4000}
          placeholder="Görüşme notu yazın"
          onChange={(event) => setText(event.target.value)}
          className={cn(CONTROL, "min-w-60 flex-1 py-1.5")}
        />
        <Button type="submit" size="lg" disabled={busy || !text.trim()}>
          Not ekle
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      <Lines items={firm.notes} empty="Henüz not yok." onRemove={setRemoving} />
      <ConfirmDialog
        open={removing !== null}
        title="Not silinsin mi?"
        description="Bu işlem geri alınamaz."
        confirmLabel="Notu sil"
        destructive
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) void run(deleteKvkNote(removing.id));
          setRemoving(null);
        }}
      />
    </div>
  );
}

function Lines({
  items,
  empty,
  onRemove,
}: {
  items: KvkNote[];
  empty: string;
  onRemove?: (item: KvkNote) => void;
}) {
  if (items.length === 0)
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>
    );
  return (
    <ul>
      {items.map((item) => (
        <li
          key={item.id}
          className="flex items-start gap-4 border-t border-border py-2 text-sm"
        >
          <span className="w-28 shrink-0 text-xs leading-5 text-muted-foreground">
            {formatKvkDate(item.createdAt)}
            <span className="block">{item.author ?? "Excel"}</span>
          </span>
          <span className="min-w-0 flex-1 break-words whitespace-pre-line">
            {item.text}
          </span>
          {onRemove && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Notu sil"
              onClick={() => onRemove(item)}
            >
              <Trash2 aria-hidden />
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
