"use client";

import { useState } from "react";

import { todayString } from "@/lib/isg-tracking";
import { ApiError } from "@/lib/api";
import { CASE_TYPE_LABELS, moneyInput, parseMoney, type LegalCaseType } from "@/lib/legal";
import {
  DEBT_RESULT_LABELS,
  DEBT_STAGES,
  DEBT_STAGE_LABELS,
  PAYMENT_METHOD_LABELS,
  moveLegalDebt,
  saveLegalDebtRecord,
  transferLegalDebt,
  updateLegalDebtStep,
  type LegalDebtDetail,
  type LegalDebtNote,
  type LegalDebtPayment,
  type LegalDebtResult,
  type LegalDebtStage,
  type LegalDebtStep,
  type LegalPaymentMethod,
} from "@/lib/legal-debt";

import { inputClass, textAreaClass } from "@/app/(dashboard)/_components/assets/asset-ui";

import { RecordModal, useSave } from "./legal-record-dialog";
import { Field, LabelOptions, nullable } from "./legal-ui";

/** Açılacak pencere; aşamada kayıt boşsa "Aşama değiştir" */
export type DebtRecordTarget =
  | { kind: "steps"; record: LegalDebtStep | null }
  | { kind: "payments"; record: LegalDebtPayment | null }
  | { kind: "notes"; record: LegalDebtNote | null };

type FormProps<T> = {
  debt: LegalDebtDetail;
  record: T | null;
  onClose: () => void;
  onSaved: (debt: LegalDebtDetail, message: string) => void;
};

/** Alacak ayrıntısındaki pencereler: aşama, ödeme, görüşme notu */
export function LegalDebtRecordDialog({
  target,
  ...props
}: { target: DebtRecordTarget } & Omit<FormProps<never>, "record">) {
  switch (target.kind) {
    case "steps":
      return <StepForm record={target.record} {...props} />;
    case "payments":
      return <PaymentForm record={target.record} {...props} />;
    case "notes":
      return <NoteForm record={target.record} {...props} />;
  }
}

function StepForm({ debt, record, onClose, onSaved }: FormProps<LegalDebtStep>) {
  const save = useSave();
  /** Hukuki dosyaya yalnızca icradan ve bir kez aktarılır */
  const stages = DEBT_STAGES.filter(
    (value) =>
      value !== debt.stage && (value !== "TRANSFERRED" || (debt.stage === "ENFORCEMENT" && debt.caseId === null)),
  );
  const next = stages.find((value) => DEBT_STAGES.indexOf(value) > DEBT_STAGES.indexOf(debt.stage)) ?? stages[0]!;
  const [stage, setStage] = useState<LegalDebtStage>(
    record?.stage ?? (debt.stage === "CLOSED" ? "ENFORCEMENT" : next),
  );
  const [result, setResult] = useState<LegalDebtResult | "">("");
  const [date, setDate] = useState(record ? (record.date ?? "") : todayString());
  const lastFileNo = debt.steps.filter((step) => step.stage === "ENFORCEMENT").at(-1)?.fileNo ?? "";
  const [fileNo, setFileNo] = useState(record ? (record.fileNo ?? "") : stage === "TRANSFERRED" ? lastFileNo : "");
  const [note, setNote] = useState(record?.note ?? "");
  const [court, setCourt] = useState("");
  const [caseType, setCaseType] = useState<LegalCaseType>("ENFORCEMENT");
  /** Aynı dosya Hukuki Dosyalar'da var; onay verilirse veriler ona eklenir */
  const [existing, setExisting] = useState(false);
  const transferring = !record && stage === "TRANSFERRED";
  const closing = !record && stage === "CLOSED";

  function submit() {
    if (!date) return save.setError("Tarih zorunludur.");
    if (closing && !result) return save.setError("Kapatırken sonuç seçin.");
    const input = { date, fileNo: nullable(fileNo), note: nullable(note) };
    void save.run(async () => {
      if (record) onSaved(await updateLegalDebtStep(record.id, input), "Aşama güncellendi.");
      else if (transferring) {
        try {
          const saved = await transferLegalDebt(debt.id, {
            ...input,
            court: nullable(court),
            type: caseType,
            useExisting: existing,
          });
          onSaved(saved, "Hukuki Dosyalar'a aktarıldı.");
        } catch (error) {
          // Pencere açık kalır: uyarı görünür, düğme "Var olan dosyaya ekle" olur
          if (error instanceof ApiError && error.code === "LEGAL_CASE_EXISTS") setExisting(true);
          throw error;
        }
      }
      else {
        const saved = await moveLegalDebt(debt.id, { ...input, stage, result: closing ? result || null : null });
        onSaved(saved, closing ? "Dosya kapatıldı." : `${DEBT_STAGE_LABELS[stage]} listesine geçti.`);
      }
    });
  }

  return (
    <RecordModal
      title={record ? `${DEBT_STAGE_LABELS[record.stage]} aşamasını düzenle` : "Aşama değiştir"}
      subtitle={record ? undefined : `Şu an: ${DEBT_STAGE_LABELS[debt.stage]}. Önceki aşamalar geçmişte kalır.`}
      editing={record !== null}
      submitLabel={
        record ? "Kaydet" : closing ? "Dosyayı kapat" : existing ? "Var olan dosyaya ekle" : transferring ? "Aktar" : "Geçir"
      }
      save={save}
      onClose={onClose}
      onSubmit={submit}
    >
      {!record && (
        <Field label="Yeni aşama" required>
          <select
            className={inputClass}
            value={stage}
            disabled={save.busy}
            onChange={(e) => {
              const value = e.target.value as LegalDebtStage;
              setStage(value);
              // Hukuki dosyaya icranın dosya numarasıyla geçer
              if (value === "TRANSFERRED" && !fileNo) setFileNo(lastFileNo);
              setExisting(false);
            }}
          >
            {stages.map((value) => (
              <option key={value} value={value}>
                {value === "TRANSFERRED" ? "Hukuki dosyaya aktar" : DEBT_STAGE_LABELS[value]}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Tarih" required error={save.fieldErrors.date}>
        <input type="date" className={inputClass} value={date} disabled={save.busy} onChange={(e) => setDate(e.target.value)} />
      </Field>
      {closing && (
        <Field label="Sonuç" required className="sm:col-span-2" error={save.fieldErrors.result}>
          <select
            className={inputClass}
            value={result}
            disabled={save.busy}
            onChange={(e) => setResult(e.target.value as LegalDebtResult | "")}
          >
            <option value="">Seçin</option>
            <LabelOptions labels={DEBT_RESULT_LABELS} />
          </select>
        </Field>
      )}
      {transferring && (
        <>
          <p className="text-sm text-muted-foreground sm:col-span-2">
            Notlar, belgeler, ödemeler, tutarlar, tebliğ tarihi, iletişim ve aşama geçmişi hukuki dosyaya gelir. Alacak
            burada da &quot;Hukuki dosyaya aktarıldı&quot; olarak kalır.
          </p>
          <Field label="Dosya türü" required>
            <select
              className={inputClass}
              value={caseType}
              disabled={save.busy}
              onChange={(e) => setCaseType(e.target.value as LegalCaseType)}
            >
              <LabelOptions labels={CASE_TYPE_LABELS} />
            </select>
          </Field>
          <Field label="Birim (mahkeme / icra dairesi)" error={save.fieldErrors.court}>
            <input
              className={inputClass}
              value={court}
              maxLength={200}
              disabled={save.busy}
              placeholder="Örn. İstanbul 14. İcra Dairesi"
              onChange={(e) => {
                setCourt(e.target.value);
                setExisting(false);
              }}
            />
          </Field>
        </>
      )}
      {(stage === "MEDIATION" || stage === "ENFORCEMENT" || stage === "TRANSFERRED") && (
        <Field label="Dosya no" className="sm:col-span-2" error={save.fieldErrors.fileNo}>
          <input
            className={inputClass}
            value={fileNo}
            maxLength={100}
            disabled={save.busy}
            onChange={(e) => {
              setFileNo(e.target.value);
              setExisting(false);
            }}
          />
        </Field>
      )}
      <Field label="Açıklama" className="sm:col-span-2" error={save.fieldErrors.note}>
        <textarea
          className={textAreaClass}
          value={note}
          maxLength={5000}
          disabled={save.busy}
          placeholder="Örn. Avukata yönlendirildi, banka haczi istendi"
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
    </RecordModal>
  );
}

function PaymentForm({ debt, record, onClose, onSaved }: FormProps<LegalDebtPayment>) {
  const save = useSave();
  const [date, setDate] = useState(record?.date ?? todayString());
  const [amount, setAmount] = useState(moneyInput(record?.amount ?? null));
  const [method, setMethod] = useState<LegalPaymentMethod>(record?.method ?? "CARD");
  const [note, setNote] = useState(record?.note ?? "");
  const [reduceBalance, setReduceBalance] = useState(true);
  const canReduce = !record && debt.balance !== null;

  function submit() {
    const value = parseMoney(amount);
    if (!date || !value) return save.setError("Tarih ve tutar zorunludur. Tutar örneği: 50.000");
    void save.run(async () => {
      const input = { date, amount: value, method, note: nullable(note) };
      const saved = await saveLegalDebtRecord("payments", debt.id, record?.id ?? null, {
        ...input,
        ...(canReduce && { reduceBalance }),
      });
      onSaved(saved, record ? "Ödeme güncellendi. Güncel bakiye değişmedi." : "Ödeme eklendi.");
    });
  }

  return (
    <RecordModal
      title={record ? "Ödemeyi düzenle" : "Ödeme ekle"}
      subtitle={record ? "Güncel bakiye değişmez; gerekiyorsa dosyayı düzenleyip elle değiştirin." : undefined}
      editing={record !== null}
      save={save}
      onClose={onClose}
      onSubmit={submit}
    >
      <Field label="Tarih" required error={save.fieldErrors.date}>
        <input type="date" className={inputClass} value={date} disabled={save.busy} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="Tutar (TL)" required error={save.fieldErrors.amount}>
        <input
          className={inputClass}
          inputMode="decimal"
          placeholder="50.000"
          value={amount}
          disabled={save.busy}
          onChange={(e) => setAmount(e.target.value)}
        />
      </Field>
      <Field label="Ödeme şekli" required>
        <select
          className={inputClass}
          value={method}
          disabled={save.busy}
          onChange={(e) => setMethod(e.target.value as LegalPaymentMethod)}
        >
          <LabelOptions labels={PAYMENT_METHOD_LABELS} />
        </select>
      </Field>
      {canReduce && (
        <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={reduceBalance}
            disabled={save.busy}
            onChange={(e) => setReduceBalance(e.target.checked)}
          />
          Güncel bakiyeden düş
        </label>
      )}
      <Field label="Not" className="sm:col-span-2" error={save.fieldErrors.note}>
        <textarea
          className={textAreaClass}
          value={note}
          maxLength={2000}
          disabled={save.busy}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
    </RecordModal>
  );
}

function NoteForm({ debt, record, onClose, onSaved }: FormProps<LegalDebtNote>) {
  const save = useSave();
  const [date, setDate] = useState(record?.date ?? todayString());
  const [text, setText] = useState(record?.text ?? "");

  function submit() {
    if (!date || !text.trim()) return save.setError("Tarih ve not zorunludur.");
    void save.run(async () => {
      const saved = await saveLegalDebtRecord("notes", debt.id, record?.id ?? null, { date, text: text.trim() });
      onSaved(saved, record ? "Not güncellendi." : "Not eklendi.");
    });
  }

  return (
    <RecordModal
      title={record ? "Görüşme notunu düzenle" : "Görüşme notu ekle"}
      editing={record !== null}
      save={save}
      onClose={onClose}
      onSubmit={submit}
    >
      <Field label="Tarih" required error={save.fieldErrors.date}>
        <input type="date" className={inputClass} value={date} disabled={save.busy} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="Not" required className="sm:col-span-2" error={save.fieldErrors.text}>
        <textarea
          className={textAreaClass}
          value={text}
          maxLength={10000}
          disabled={save.busy}
          placeholder="Örn. Arandı, haftaya cuma ödeme sözü verdi"
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
    </RecordModal>
  );
}
