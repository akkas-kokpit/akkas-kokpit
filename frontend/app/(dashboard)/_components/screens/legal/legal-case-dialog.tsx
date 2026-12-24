"use client";

import { useMemo, useState } from "react";

import { getFieldErrors } from "@/lib/api";
import {
  CASE_STATUS_LABELS,
  CASE_TYPE_LABELS,
  OUTCOME_LABELS,
  PARTY_ROLE_LABELS,
  RISK_LABELS,
  allowsOutcome,
  lawyerCovers,
  moneyInput,
  parseMoney,
  saveLegalCase,
  type LegalCase,
  type LegalCaseDetail,
  type LegalCaseStatus,
  type LegalCaseType,
  type LegalCompany,
  type LegalLawyer,
  type LegalOutcome,
  type LegalPartyRole,
  type LegalRisk,
} from "@/lib/legal";

import { FormError, Modal, inputClass, textAreaClass } from "@/app/(dashboard)/_components/assets/asset-ui";

import { Field, LabelOptions, SubmitButtons, companyTree, nullable, readableError } from "./legal-ui";

/** Dosya ekleme / düzenleme. Zorunlular: firma, tür, konu, durum. */
export function LegalCaseDialog({
  item,
  companies,
  lawyers,
  defaults,
  onClose,
  onSaved,
}: {
  /** Doluysa düzenleme */
  item: LegalCase | null;
  companies: LegalCompany[];
  lawyers: LegalLawyer[];
  /** Listede seçili firma ve avukat yeni dosyaya gelir */
  defaults?: { companyId: number | null; lawyerId: number | null };
  onClose: () => void;
  onSaved: (saved: LegalCaseDetail) => void;
}) {
  const [companyId, setCompanyId] = useState(String(item?.company.id ?? defaults?.companyId ?? ""));
  const [lawyerId, setLawyerId] = useState(String(item?.lawyer?.id ?? defaults?.lawyerId ?? ""));
  const [type, setType] = useState<LegalCaseType>(item?.type ?? "LAWSUIT");
  const [status, setStatus] = useState<LegalCaseStatus>(item?.status ?? "PENDING");
  const [subject, setSubject] = useState(item?.subject ?? "");
  const [court, setCourt] = useState(item?.court ?? "");
  const [fileNo, setFileNo] = useState(item?.fileNo ?? "");
  const [decisionNo, setDecisionNo] = useState(item?.decisionNo ?? "");
  const [partyRole, setPartyRole] = useState<LegalPartyRole | "">(item?.partyRole ?? "");
  const [counterparty, setCounterparty] = useState(item?.counterparty ?? "");
  const [counterpartyLawyer, setCounterpartyLawyer] = useState(item?.counterpartyLawyer ?? "");
  const [openedAt, setOpenedAt] = useState(item?.openedAt ?? "");
  const [amount, setAmount] = useState(moneyInput(item?.amount ?? null));
  const [risk, setRisk] = useState<LegalRisk | "">(item?.risk ?? "");
  const [outcome, setOutcome] = useState<LegalOutcome | "">(item?.outcome ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const tree = useMemo(() => companyTree(companies), [companies]);

  /** Bu firmaya bakan avukatlar + dosyadaki avukat (listeden çıkmış olsa bile) */
  function lawyersFor(nextCompanyId: string): LegalLawyer[] {
    const company = companies.find((c) => String(c.id) === nextCompanyId);
    return lawyers.filter(
      (l) =>
        (l.selectable && (!company || lawyerCovers(l, company))) ||
        (l.id === item?.lawyer?.id && nextCompanyId === String(item.company.id)),
    );
  }
  const lawyerOptions = lawyersFor(companyId);
  // Firma değişince o firmaya bakmayan avukat seçili kalmaz
  const selectedLawyer = lawyerOptions.some((l) => String(l.id) === lawyerId) ? lawyerId : "";

  async function submit() {
    if (!companyId || !subject.trim()) {
      setError("Firma ve konu zorunludur.");
      return;
    }
    const parsedAmount = parseMoney(amount);
    if (parsedAmount === undefined) {
      setError("Dava değeri okunamadı. Örnek: 1.250.000,50");
      return;
    }

    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      onSaved(
        await saveLegalCase(item?.id ?? null, {
          companyId: Number(companyId),
          lawyerId: selectedLawyer ? Number(selectedLawyer) : null,
          type,
          status,
          subject: subject.trim(),
          court: nullable(court),
          fileNo: nullable(fileNo),
          decisionNo: nullable(decisionNo),
          partyRole: partyRole || null,
          counterparty: nullable(counterparty),
          counterpartyLawyer: nullable(counterpartyLawyer),
          openedAt: openedAt || null,
          amount: parsedAmount,
          risk: risk || null,
          outcome: allowsOutcome(status) ? outcome || null : null,
          description: nullable(description),
        }),
      );
    } catch (e) {
      setError(readableError(e));
      setFieldErrors(getFieldErrors(e));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={item ? "Dosyayı düzenle" : "Dosya ekle"}
      subtitle="Yalnızca yıldızlı alanlar zorunlu; kalanlar sonradan tamamlanabilir."
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={<SubmitButtons busy={busy} label={item ? "Kaydet" : "Ekle"} onClose={onClose} />}
    >
      <FormError message={error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Firma" required error={fieldErrors.companyId}>
          <select className={inputClass} value={companyId} disabled={busy} onChange={(e) => setCompanyId(e.target.value)}>
            <option value="">Seçin</option>
            {tree.map(({ company, children }) =>
              children.length ? (
                <optgroup key={company.id} label={company.name}>
                  <option value={company.id}>{company.name} (üst firma)</option>
                  {children.map((child) => (
                    <option key={child.id} value={child.id}>
                      {child.name}
                    </option>
                  ))}
                </optgroup>
              ) : (
                <option key={company.id} value={company.id}>
                  {company.name}
                </option>
              ),
            )}
          </select>
        </Field>
        <Field
          label="Avukat / hukuk bürosu"
          error={fieldErrors.lawyerId}
          hint={companyId ? "Seçilen firmaya bakan avukatlar listelenir." : undefined}
        >
          <select className={inputClass} value={selectedLawyer} disabled={busy} onChange={(e) => setLawyerId(e.target.value)}>
            <option value="">Belirlenmedi</option>
            {lawyerOptions.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
                {l.selectable ? "" : " (listede değil)"}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Tür" required>
          <select className={inputClass} value={type} disabled={busy} onChange={(e) => setType(e.target.value as LegalCaseType)}>
            <LabelOptions labels={CASE_TYPE_LABELS} />
          </select>
        </Field>
        <Field label="Durum" required>
          <select
            className={inputClass}
            value={status}
            disabled={busy}
            onChange={(e) => setStatus(e.target.value as LegalCaseStatus)}
          >
            <LabelOptions labels={CASE_STATUS_LABELS} />
          </select>
        </Field>
        {allowsOutcome(status) && (
          <Field label="Sonuç" className="sm:col-span-2" error={fieldErrors.outcome}>
            <select
              className={inputClass}
              value={outcome}
              disabled={busy}
              onChange={(e) => setOutcome(e.target.value as LegalOutcome | "")}
            >
              <option value="">Girilmedi</option>
              <LabelOptions labels={OUTCOME_LABELS} />
            </select>
          </Field>
        )}
        <Field label="Konu" required className="sm:col-span-2" error={fieldErrors.subject}>
          <input
            className={inputClass}
            value={subject}
            maxLength={300}
            disabled={busy}
            placeholder="Örn. İşe iade, alacak, marka hükümsüzlüğü"
            onChange={(e) => setSubject(e.target.value)}
          />
        </Field>
        <Field label="Mahkeme / icra dairesi" className="sm:col-span-2" error={fieldErrors.court}>
          <input className={inputClass} value={court} maxLength={200} disabled={busy} onChange={(e) => setCourt(e.target.value)} />
        </Field>
        <Field label="Dosya / esas no" error={fieldErrors.fileNo}>
          <input
            className={inputClass}
            value={fileNo}
            maxLength={100}
            disabled={busy}
            placeholder="2026/145 E."
            onChange={(e) => setFileNo(e.target.value)}
          />
        </Field>
        <Field label="Karar no" error={fieldErrors.decisionNo}>
          <input
            className={inputClass}
            value={decisionNo}
            maxLength={100}
            disabled={busy}
            onChange={(e) => setDecisionNo(e.target.value)}
          />
        </Field>
        <Field label="Tarafımız">
          <select
            className={inputClass}
            value={partyRole}
            disabled={busy}
            onChange={(e) => setPartyRole(e.target.value as LegalPartyRole | "")}
          >
            <option value="">Seçin</option>
            <LabelOptions labels={PARTY_ROLE_LABELS} />
          </select>
        </Field>
        <Field label="Açılış tarihi" error={fieldErrors.openedAt}>
          <input type="date" className={inputClass} value={openedAt} disabled={busy} onChange={(e) => setOpenedAt(e.target.value)} />
        </Field>
        <Field label="Karşı taraf" error={fieldErrors.counterparty}>
          <input
            className={inputClass}
            value={counterparty}
            maxLength={300}
            disabled={busy}
            onChange={(e) => setCounterparty(e.target.value)}
          />
        </Field>
        <Field label="Karşı taraf vekili" error={fieldErrors.counterpartyLawyer}>
          <input
            className={inputClass}
            value={counterpartyLawyer}
            maxLength={200}
            disabled={busy}
            onChange={(e) => setCounterpartyLawyer(e.target.value)}
          />
        </Field>
        <Field label="Dava değeri (TL)" error={fieldErrors.amount}>
          <input
            className={inputClass}
            inputMode="decimal"
            value={amount}
            disabled={busy}
            placeholder="1.250.000,50"
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label="Risk">
          <select className={inputClass} value={risk} disabled={busy} onChange={(e) => setRisk(e.target.value as LegalRisk | "")}>
            <option value="">Seçin</option>
            <LabelOptions labels={RISK_LABELS} />
          </select>
        </Field>
        <Field label="Açıklama" className="sm:col-span-2" error={fieldErrors.description}>
          <textarea
            className={textAreaClass}
            value={description}
            maxLength={5000}
            disabled={busy}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}
