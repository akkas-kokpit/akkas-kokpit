"use client";

import { useState } from "react";

import { getFieldErrors } from "@/lib/api";
import {
  CASE_STATUS_LABELS,
  CASE_TYPE_LABELS,
  FOLLOW_STATE_LABELS,
  OUTCOME_LABELS,
  PARTY_ROLE_LABELS,
  RISK_LABELS,
  allowsOutcome,
  clientOf,
  lawyerCovers,
  moneyInput,
  ownerKey,
  parseMoney,
  saveLegalCase,
  type LegalCase,
  type LegalCaseDetail,
  type LegalCaseStatus,
  type LegalCaseType,
  type LegalCompany,
  type LegalFollowState,
  type LegalLawyer,
  type LegalOutcome,
  type LegalPartyRole,
  type LegalPrivateOptions,
  type LegalRisk,
} from "@/lib/legal";

import { FormError, Modal, inputClass, textAreaClass } from "@/app/(dashboard)/_components/assets/asset-ui";

import { Field, LabelOptions, OwnerOptions, SubmitButtons, nullable, readableError } from "./legal-ui";

/** Seçim kutusunda "başka bir müşteri": adı elle yazılır */
const NEW_CLIENT = "new";

/** Dosya ekleme / düzenleme. Zorunlular: firma ya da müşteri, tür, durum. */
export function LegalCaseDialog({
  item,
  companies = [],
  clients = [],
  lawyers: companyLawyers = [],
  privateOptions,
  lockedLawyerId,
  defaults,
  onClose,
  onSaved,
}: {
  /** Doluysa düzenleme */
  item: LegalCase | null;
  companies?: LegalCompany[];
  /** Dosyası takip edilen müşterilerin adları */
  clients?: string[];
  lawyers?: Pick<LegalLawyer, "id" | "name" | "selectable" | "companyIds">[];
  /** Doluysa özel dosya: firma yerine dosya muhatabı seçilir, avukat dosyayı ekleyendir */
  privateOptions?: LegalPrivateOptions;
  /** Verilirse avukat değiştirilemez: kendi dosyasını yöneten, dosyanın avukatıdır */
  lockedLawyerId?: number | null;
  /** Listede seçili firma ve avukat yeni dosyaya gelir */
  defaults?: { owner: string; lawyerId: number | null };
  onClose: () => void;
  onSaved: (saved: LegalCaseDetail) => void;
}) {
  const isPrivate = privateOptions !== undefined;
  const people = privateOptions?.people ?? [];
  const lawyers = privateOptions?.lawyers.map((l) => ({ ...l, companyIds: [] })) ?? companyLawyers;
  const lawyerLocked = lockedLawyerId !== undefined || (isPrivate && !privateOptions.canChooseLawyer);
  /** Kendi dosyasını yöneten muhatap, dosyayı başkasına geçiremez */
  const personLocked = isPrivate && lawyerLocked && item !== null && item.lawyer?.id !== privateOptions.ownLawyerId;
  const [owner, setOwner] = useState(item && !isPrivate ? ownerKey(item) : (defaults?.owner ?? ""));
  const [personId, setPersonId] = useState(String(item?.person?.id ?? ""));
  const [newClient, setNewClient] = useState("");
  const [lawyerId, setLawyerId] = useState(
    String(item?.lawyer?.id ?? lockedLawyerId ?? defaults?.lawyerId ?? privateOptions?.ownLawyerId ?? ""),
  );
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
  const [followState, setFollowState] = useState<LegalFollowState | "">(item?.followState ?? "");
  const [paidAmount, setPaidAmount] = useState(moneyInput(item?.paidAmount ?? null));
  const [paidAt, setPaidAt] = useState(item?.paidAt ?? "");
  const [amount, setAmount] = useState(moneyInput(item?.amount ?? null));
  const [risk, setRisk] = useState<LegalRisk | "">(item?.risk ?? "");
  const [outcome, setOutcome] = useState<LegalOutcome | "">(item?.outcome ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  /** Bu firmaya bakan avukatlar + dosyadaki avukat (listeden çıkmış olsa bile) */
  function lawyersFor(next: string) {
    return lawyers.filter(
      (l) =>
        (l.selectable && (!next || next === NEW_CLIENT || lawyerCovers(l, next))) ||
        (l.id === item?.lawyer?.id && (isPrivate || next === ownerKey(item))),
    );
  }
  const lawyerOptions = lawyersFor(owner);
  // Firma değişince o firmaya bakmayan avukat seçili kalmaz
  const selectedLawyer = lawyerOptions.some((l) => String(l.id) === lawyerId) ? lawyerId : "";

  async function submit() {
    const clientName = owner === NEW_CLIENT ? nullable(newClient) : clientOf(owner);
    const companyId = owner === NEW_CLIENT || clientName ? null : Number(owner);
    if (isPrivate && !personId) {
      setError("Dosya muhatabını seçin.");
      return;
    }
    if (isPrivate && !selectedLawyer) {
      setError("Dosyanın avukatını seçin.");
      return;
    }
    if (!isPrivate && !companyId && !clientName) {
      setError(owner === NEW_CLIENT ? "Müşterinin adını yazın." : "Firma ya da müşteri seçin.");
      return;
    }
    const parsedAmount = parseMoney(amount);
    const parsedPaid = parseMoney(paidAmount);
    if (parsedAmount === undefined || parsedPaid === undefined) {
      const wrong = parsedAmount === undefined ? `Dosya borcu ("${amount}")` : `Yatan para ("${paidAmount}")`;
      setError(`${wrong} okunamadı. Örnek: 1.250.000,50`);
      return;
    }

    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      onSaved(
        await saveLegalCase(
          item?.id ?? null,
          {
            companyId: isPrivate ? null : companyId,
            clientName: isPrivate ? null : clientName,
            ...(isPrivate && { personId: Number(personId) }),
            lawyerId: lockedLawyerId ?? (selectedLawyer ? Number(selectedLawyer) : null),
            type,
            status,
            subject: nullable(subject),
            court: nullable(court),
            fileNo: nullable(fileNo),
            decisionNo: nullable(decisionNo),
            partyRole: partyRole || null,
            counterparty: nullable(counterparty),
            counterpartyLawyer: nullable(counterpartyLawyer),
            openedAt: openedAt || null,
            amount: parsedAmount,
            paidAmount: parsedPaid,
            paidAt: paidAt || null,
            followState: followState || null,
            risk: risk || null,
            outcome: allowsOutcome(status) ? outcome || null : null,
            description: nullable(description),
          },
          isPrivate,
        ),
      );
    } catch (e) {
      setError(readableError(e));
      setFieldErrors(getFieldErrors(e));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={item ? "Dosyayı düzenle" : isPrivate ? "Özel dosya ekle" : "Dosya ekle"}
      subtitle="Yalnızca yıldızlı alanlar zorunlu; kalanlar sonradan tamamlanabilir."
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={<SubmitButtons busy={busy} label={item ? "Kaydet" : "Ekle"} onClose={onClose} />}
    >
      <FormError message={error} />
      <div className="grid gap-4 sm:grid-cols-2">
        {isPrivate ? (
          <Field
            label="Dosya muhatabı"
            required
            error={fieldErrors.personId}
            hint="Dosya kimin? Görebilmesi için Özel Dosyalar izni de olmalı."
          >
            <select className={inputClass} value={personId} disabled={busy || personLocked} onChange={(e) => setPersonId(e.target.value)}>
              <option value="">Seçin</option>
              {/* Ayrılmış çalışanın dosyası düzenlenirken adı kaybolmasın */}
              {item?.person && !people.some((p) => p.id === item.person?.id) && (
                <option value={item.person.id}>{item.person.name}</option>
              )}
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <Field label="Firma / müşteri" required error={fieldErrors.companyId}>
            <select className={inputClass} value={owner} disabled={busy} onChange={(e) => setOwner(e.target.value)}>
              <option value="">Seçin</option>
              <OwnerOptions companies={companies} clients={clients} />
              <option value={NEW_CLIENT}>Başka bir müşterimiz…</option>
            </select>
          </Field>
        )}
        <Field
          label="Avukat / hukuk bürosu"
          required={isPrivate}
          error={fieldErrors.lawyerId}
          hint={
            isPrivate
              ? lawyerLocked
                ? "Özel dosyayı davanın avukatı ekler."
                : "Avukatın da Özel Dosyalar izni olmalı."
              : lawyerLocked
                ? "Dosyanın avukatı sizsiniz."
              : Number(owner)
                ? "Seçilen firmaya bakan avukatlar listelenir."
                : undefined
          }
        >
          <select className={inputClass} value={selectedLawyer} disabled={busy || lawyerLocked} onChange={(e) => setLawyerId(e.target.value)}>
            <option value="">Belirlenmedi</option>
            {lawyerOptions.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
                {l.selectable ? "" : " (listede değil)"}
              </option>
            ))}
          </select>
        </Field>
        {owner === NEW_CLIENT && (
          <Field label="Müşterinin adı" required className="sm:col-span-2" error={fieldErrors.clientName}>
            <input
              className={inputClass}
              value={newClient}
              maxLength={200}
              disabled={busy}
              placeholder="Örn. Kurukahveci"
              onChange={(e) => setNewClient(e.target.value)}
            />
          </Field>
        )}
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
        <Field label="Konu" className="sm:col-span-2" error={fieldErrors.subject}>
          <input
            className={inputClass}
            value={subject}
            maxLength={300}
            disabled={busy}
            placeholder={isPrivate ? "Örn. Miras davası" : "Örn. İşe iade, alacak, marka hükümsüzlüğü"}
            onChange={(e) => setSubject(e.target.value)}
          />
        </Field>
        <Field label="Birim (mahkeme / icra dairesi)" className="sm:col-span-2" error={fieldErrors.court}>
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
        <Field label={isPrivate ? "Karşı taraf" : "Borçlu / karşı taraf"} error={fieldErrors.counterparty}>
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
        <Field label={isPrivate ? "Dava değeri (TL)" : "Dosya borcu / dava değeri (TL)"}
          error={fieldErrors.amount}
          hint={isPrivate ? undefined : "Kalan borç."}
        >
          <input
            className={inputClass}
            inputMode="decimal"
            value={amount}
            disabled={busy}
            placeholder="1.250.000,50"
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        {!isPrivate && (
          <>
            <Field label="Takip" hint="İcra dosyasında itiraz ya da takipsizlik varsa seçin.">
              <select
                className={inputClass}
                value={followState}
                disabled={busy}
                onChange={(e) => setFollowState(e.target.value as LegalFollowState | "")}
              >
                <option value="">Sürüyor</option>
                <LabelOptions labels={FOLLOW_STATE_LABELS} />
              </select>
            </Field>
            <Field label="Yatan para (TL)" error={fieldErrors.paidAmount}>
              <input
                className={inputClass}
                inputMode="decimal"
                value={paidAmount}
                disabled={busy}
                onChange={(e) => setPaidAmount(e.target.value)}
              />
            </Field>
            <Field label="Paranın yattığı tarih" error={fieldErrors.paidAt}>
              <input type="date" className={inputClass} value={paidAt} disabled={busy} onChange={(e) => setPaidAt(e.target.value)} />
            </Field>
          </>
        )}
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
