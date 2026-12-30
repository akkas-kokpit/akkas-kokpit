"use client";

import { useEffect, useMemo, useState } from "react";

import { getFieldErrors } from "@/lib/api";
import { todayString } from "@/lib/isg-tracking";
import { moneyInput, parseMoney } from "@/lib/legal";
import {
  CUSTOMER_STATUS_LABELS,
  DEBT_STAGE_LABELS,
  NOTICE_DELIVERY_LABELS,
  createLegalDebt,
  fetchLegalDebtOptions,
  parseSignedMoney,
  searchLegalDebtCustomers,
  updateLegalDebt,
  type LegalCustomerStatus,
  type LegalDebt,
  type LegalDebtCustomer,
  type LegalDebtDetail,
  type LegalDebtOptions,
  type LegalDebtStage,
  type LegalNoticeDelivery,
} from "@/lib/legal-debt";

import { FormError, Modal, inputClass, textAreaClass } from "@/app/(dashboard)/_components/assets/asset-ui";

import { Field, LabelOptions, SubmitButtons, nullable, readableError } from "./legal-ui";

/** Yeni kayıt kapalı açılmaz */
const OPEN_STAGE_LABELS = Object.fromEntries(
  Object.entries(DEBT_STAGE_LABELS).filter(([value]) => value !== "CLOSED"),
);

/** Alacak dosyası ekleme / düzenleme. Aşama düzenlemede değişmez: ayrıntıdaki "Aşama değiştir" ile. */
export function LegalDebtDialog({
  item,
  onClose,
  onSaved,
}: {
  /** Doluysa düzenleme */
  item: LegalDebt | null;
  onClose: () => void;
  onSaved: (saved: LegalDebtDetail) => void;
}) {
  const [options, setOptions] = useState<LegalDebtOptions | null>(null);
  const [customerId, setCustomerId] = useState<number | null>(item?.customerId ?? null);
  const [debtorName, setDebtorName] = useState(item?.debtorName ?? "");
  const [companyId, setCompanyId] = useState(String(item?.company.id ?? ""));
  const [lawyerId, setLawyerId] = useState(String(item?.lawyer?.id ?? ""));
  const [collectorId, setCollectorId] = useState(String(item?.collector?.id ?? ""));
  const [stage, setStage] = useState<LegalDebtStage>("NOTICE");
  const [date, setDate] = useState(todayString());
  const [fileNo, setFileNo] = useState("");
  const [customerStatus, setCustomerStatus] = useState<LegalCustomerStatus | "">(item?.customerStatus ?? "");
  const [noticeDelivery, setNoticeDelivery] = useState<LegalNoticeDelivery | "">(item?.noticeDelivery ?? "");
  const [noticeDate, setNoticeDate] = useState(item?.noticeDate ?? "");
  const [noticeSentAt, setNoticeSentAt] = useState(item?.noticeSentAt ?? "");
  const [noticeDeliveredAt, setNoticeDeliveredAt] = useState(item?.noticeDeliveredAt ?? "");
  const [noticeAmount, setNoticeAmount] = useState(moneyInput(item?.noticeAmount ?? null));
  const [accelerationAmount, setAccelerationAmount] = useState(moneyInput(item?.accelerationAmount ?? null));
  const [balance, setBalance] = useState(moneyInput(item?.balance ?? null));
  const [contact, setContact] = useState(item?.contact ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    fetchLegalDebtOptions()
      .then((loaded) => !cancelled && setOptions(loaded))
      .catch((e) => !cancelled && setError(readableError(e)));
    return () => {
      cancelled = true;
    };
  }, []);

  /** Seçilen firmaya bakan avukatlar + dosyadaki avukat (listeden çıkmış olsa bile) */
  const lawyers = useMemo(() => {
    const company = options?.companies.find((c) => String(c.id) === companyId);
    return (options?.lawyers ?? []).filter(
      (l) =>
        (l.selectable &&
          (!company ||
            l.companyIds.length === 0 ||
            l.companyIds.includes(company.id))) ||
        (l.id === item?.lawyer?.id && companyId === String(item.company.id)),
    );
  }, [options, companyId, item]);
  const selectedLawyer = lawyers.some((l) => String(l.id) === lawyerId) ? lawyerId : "";

  function pickCustomer(customer: LegalDebtCustomer) {
    setCustomerId(customer.id);
    setDebtorName(customer.name);
  }

  async function submit() {
    if (!debtorName.trim() || !companyId) {
      setError("Borçlu müşteri ve alacaklı firma zorunludur.");
      return;
    }
    // Borçlusu değişmeyen eski kayıt, listede olmasa da düzenlenebilir
    if (customerId === null && debtorName.trim() !== item?.debtorName) {
      setError("Borçlu müşteriyi müşteri listesinden seçin.");
      return;
    }
    if (!item && !date) {
      setError(`${DEBT_STAGE_LABELS[stage]} tarihi zorunludur.`);
      return;
    }
    const amounts = [parseMoney(noticeAmount), parseMoney(accelerationAmount), parseSignedMoney(balance)] as const;
    if (amounts.includes(undefined)) {
      setError("Tutarlardan biri okunamadı. Örnek: 251.056,30");
      return;
    }

    const input = {
      companyId: Number(companyId),
      customerId,
      debtorName: debtorName.trim(),
      lawyerId: selectedLawyer ? Number(selectedLawyer) : null,
      collectorId: collectorId ? Number(collectorId) : null,
      customerStatus: customerStatus || null,
      noticeDelivery: noticeDelivery || null,
      // Yeni ihtarda ihtar tarihi, aşamanın tarihidir
      noticeDate: (!item && stage === "NOTICE" ? date : noticeDate) || null,
      noticeSentAt: noticeSentAt || null,
      noticeDeliveredAt: (noticeDelivery === "DELIVERED" && noticeDeliveredAt) || null,
      noticeAmount: amounts[0] ?? null,
      accelerationAmount: amounts[1] ?? null,
      balance: amounts[2] ?? null,
      contact: nullable(contact),
    };
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      onSaved(
        item
          ? await updateLegalDebt(item.id, input)
          : await createLegalDebt({ ...input, stage, date, fileNo: nullable(fileNo), note: null }),
      );
    } catch (e) {
      setError(readableError(e));
      setFieldErrors(getFieldErrors(e));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={item ? "Alacak dosyasını düzenle" : "Alacak ekle"}
      subtitle="Yalnızca yıldızlı alanlar zorunlu; kalanlar sonradan tamamlanabilir."
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={<SubmitButtons busy={busy} label={item ? "Kaydet" : "Ekle"} onClose={onClose} />}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <CustomerField
          value={debtorName}
          matched={customerId !== null}
          disabled={busy}
          error={fieldErrors.debtorName}
          onType={(value) => {
            setDebtorName(value);
            setCustomerId(null);
          }}
          onPick={pickCustomer}
        />
        <Field label="Alacaklı firma" required error={fieldErrors.companyId} hint="Hizmeti veren grup firmamız">
          <select
            className={inputClass}
            value={companyId}
            disabled={busy || !options}
            onChange={(e) => setCompanyId(e.target.value)}
          >
            <option value="">{options ? "Seçin" : "Yükleniyor…"}</option>
            {options?.companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Müşteri durumu">
          <select
            className={inputClass}
            value={customerStatus}
            disabled={busy}
            onChange={(e) => setCustomerStatus(e.target.value as LegalCustomerStatus | "")}
          >
            <option value="">Seçin</option>
            <LabelOptions labels={CUSTOMER_STATUS_LABELS} />
          </select>
        </Field>
        {!item && (
          <>
            <Field label="Aşama" required>
              <select
                className={inputClass}
                value={stage}
                disabled={busy}
                onChange={(e) => setStage(e.target.value as LegalDebtStage)}
              >
                <LabelOptions labels={OPEN_STAGE_LABELS} />
              </select>
            </Field>
            <Field
              label={`${DEBT_STAGE_LABELS[stage]} tarihi`}
              required
              error={fieldErrors.date}
              hint={stage === "NOTICE" ? "İhtarın üzerinde yazan tarih." : undefined}
            >
              <input type="date" className={inputClass} value={date} disabled={busy} onChange={(e) => setDate(e.target.value)} />
            </Field>
            {stage !== "NOTICE" && (
              <Field label="Dosya no" className="sm:col-span-2" error={fieldErrors.fileNo}>
                <input
                  className={inputClass}
                  value={fileNo}
                  maxLength={100}
                  disabled={busy}
                  onChange={(e) => setFileNo(e.target.value)}
                />
              </Field>
            )}
          </>
        )}
        <Field label="İhtar çekilen tutar (TL)" error={fieldErrors.noticeAmount}>
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="251.056,30"
            value={noticeAmount}
            disabled={busy}
            onChange={(e) => setNoticeAmount(e.target.value)}
          />
        </Field>
        <Field
          label="İçindeki muacceliyet (TL)"
          error={fieldErrors.accelerationAmount}
          hint="İhtar tutarına sözleşmeden eklenen kısım"
        >
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder="17.724,00"
            value={accelerationAmount}
            disabled={busy}
            onChange={(e) => setAccelerationAmount(e.target.value)}
          />
        </Field>
        <Field label="Güncel bakiye (TL)" error={fieldErrors.balance} hint="Elle girilir. Müşteri alacaklıysa başına - koyun.">
          <input
            className={inputClass}
            placeholder="47.186,80"
            value={balance}
            disabled={busy}
            onChange={(e) => setBalance(e.target.value)}
          />
        </Field>
        {/* Yeni ihtarda ihtar tarihi yukarıda, aşamayla birlikte girilir */}
        {(item || stage !== "NOTICE") && (
          <Field label="İhtar tarihi" error={fieldErrors.noticeDate} hint="İhtarın üzerinde yazan tarih.">
            <input
              type="date"
              className={inputClass}
              value={noticeDate}
              disabled={busy}
              onChange={(e) => setNoticeDate(e.target.value)}
            />
          </Field>
        )}
        <Field
          label="Gönderildiği tarih"
          error={fieldErrors.noticeSentAt}
          hint="Noterden ya da postayla yola çıktığı gün. Sonradan girilebilir."
        >
          <input
            type="date"
            className={inputClass}
            value={noticeSentAt}
            disabled={busy}
            onChange={(e) => setNoticeSentAt(e.target.value)}
          />
        </Field>
        <Field label="İhtar tebliği">
          <select
            className={inputClass}
            value={noticeDelivery}
            disabled={busy}
            onChange={(e) => setNoticeDelivery(e.target.value as LegalNoticeDelivery | "")}
          >
            <option value="">Seçin</option>
            <LabelOptions labels={NOTICE_DELIVERY_LABELS} />
          </select>
        </Field>
        {noticeDelivery === "DELIVERED" && (
          <Field label="Tebliğ tarihi" error={fieldErrors.noticeDeliveredAt} hint="Tebliğ belgesindeki tarih.">
            <input
              type="date"
              className={inputClass}
              value={noticeDeliveredAt}
              disabled={busy}
              onChange={(e) => setNoticeDeliveredAt(e.target.value)}
            />
          </Field>
        )}
        <Field label="Avukat" error={fieldErrors.lawyerId}>
          <select
            className={inputClass}
            value={selectedLawyer}
            disabled={busy || !options}
            onChange={(e) => setLawyerId(e.target.value)}
          >
            <option value="">Belirlenmedi</option>
            {lawyers.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Tahsilat sorumlusu" error={fieldErrors.collectorId}>
          <select
            className={inputClass}
            value={collectorId}
            disabled={busy || !options}
            onChange={(e) => setCollectorId(e.target.value)}
          >
            <option value="">Belirlenmedi</option>
            {item?.collector && !options?.collectors.some((c) => c.id === item.collector?.id) && (
              <option value={item.collector.id}>{item.collector.name}</option>
            )}
            {options?.collectors.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="İletişim" className="sm:col-span-2" error={fieldErrors.contact}>
          <textarea
            className={textAreaClass}
            value={contact}
            maxLength={2000}
            disabled={busy}
            placeholder="Görüşülen kişi, telefon, e-posta"
            onChange={(e) => setContact(e.target.value)}
          />
        </Field>
      </div>
      {/* Pencere uzun: hata, basılan düğmenin yanında görünsün */}
      <FormError message={error} />
    </Modal>
  );
}

/** Müşteri listesinde arar; borçlu yalnızca listeden seçilir */
function CustomerField({
  value,
  matched,
  disabled,
  error,
  onType,
  onPick,
}: {
  value: string;
  matched: boolean;
  disabled: boolean;
  error?: string;
  onType: (value: string) => void;
  onPick: (customer: LegalDebtCustomer) => void;
}) {
  const [found, setFound] = useState<{ query: string; items: LegalDebtCustomer[]; error?: string }>({
    query: "",
    items: [],
  });
  const [open, setOpen] = useState(false);
  const query = value.trim();

  useEffect(() => {
    if (!open || matched || query.length < 2) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchLegalDebtCustomers(query)
        .then((items) => !cancelled && setFound({ query, items }))
        .catch((e) => !cancelled && setFound({ query, items: [], error: readableError(e) }));
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, open, matched]);

  const visible = open && !matched && query.length >= 2;
  const message =
    found.query !== query
      ? "Müşteri listesinde aranıyor…"
      : (found.error ?? (found.items.length === 0 ? "Bu adla müşterimiz yok." : null));
  return (
    <div
      className="relative sm:col-span-2"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <Field
        label="Borçlu müşteri"
        required
        error={error}
        hint={
          matched
            ? "Müşteri listesinden seçildi."
            : "En az 2 harf yazıp müşteri listesinden seçin."
        }
      >
        <input
          className={inputClass}
          value={value}
          maxLength={300}
          disabled={disabled}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setOpen(true);
            onType(e.target.value);
          }}
        />
      </Field>
      {visible && (
        <ul className="absolute inset-x-0 top-[4.25rem] z-10 max-h-60 overflow-y-auto rounded-lg border border-border bg-card py-1 shadow-lg">
          {found.items.map((customer) => (
            <li key={customer.id}>
              <button
                type="button"
                className="w-full px-3 py-2 text-left text-sm hover:bg-secondary"
                onClick={() => {
                  onPick(customer);
                  setOpen(false);
                }}
              >
                {customer.name}
                {customer.units.length > 0 && (
                  <span className="ml-2 text-xs text-muted-foreground">{customer.units.join(", ")}</span>
                )}
              </button>
            </li>
          ))}
          {message && <li className="px-3 py-2 text-xs text-muted-foreground">{message}</li>}
        </ul>
      )}
    </div>
  );
}
