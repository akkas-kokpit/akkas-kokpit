"use client";

import { useState, type ReactNode } from "react";

import { getFieldErrors } from "@/lib/api";
import { todayString } from "@/lib/isg-tracking";
import {
  EXPENSE_TYPE_LABELS,
  moneyInput,
  parseMoney,
  saveLegalRecord,
  type LegalCaseDetail,
  type LegalDeadline,
  type LegalExpense,
  type LegalExpenseType,
  type LegalHearing,
  type LegalNote,
} from "@/lib/legal";

import { FormError, Modal, inputClass, textAreaClass } from "@/app/(dashboard)/_components/assets/asset-ui";

import { Field, LabelOptions, SubmitButtons, nullable, readableError } from "./legal-ui";

/** Açılacak pencere: kayıt boşsa ekleme */
export type RecordTarget =
  | { kind: "notes"; record: LegalNote | null }
  | { kind: "hearings"; record: LegalHearing | null }
  | { kind: "deadlines"; record: LegalDeadline | null }
  | { kind: "expenses"; record: LegalExpense | null };

type FormProps<T> = {
  caseId: number;
  isPrivate: boolean;
  record: T | null;
  onClose: () => void;
  onSaved: (item: LegalCaseDetail, message: string) => void;
};

/** Dosya ayrıntısındaki dört küçük pencere: son durum, duruşma, son tarih, masraf */
export function LegalRecordDialog({
  target,
  ...props
}: { target: RecordTarget } & Omit<FormProps<never>, "record">) {
  switch (target.kind) {
    case "notes":
      return <NoteForm record={target.record} {...props} />;
    case "hearings":
      return <HearingForm record={target.record} {...props} />;
    case "deadlines":
      return <DeadlineForm record={target.record} {...props} />;
    case "expenses":
      return <ExpenseForm record={target.record} {...props} />;
  }
}

/** Kaydetme durumu ve hata gösterimi: dört pencerede ortak */
export function useSave() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      await action();
    } catch (e) {
      setError(readableError(e));
      setFieldErrors(getFieldErrors(e));
      setBusy(false);
    }
  }
  return { busy, error, fieldErrors, setError, run };
}

export function RecordModal({
  title,
  subtitle,
  editing,
  submitLabel,
  save,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  subtitle?: string;
  editing: boolean;
  /** Yazılmazsa "Kaydet" ya da "Ekle" */
  submitLabel?: string;
  save: ReturnType<typeof useSave>;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <Modal
      title={title}
      subtitle={subtitle}
      busy={save.busy}
      onClose={onClose}
      onSubmit={onSubmit}
      footer={<SubmitButtons busy={save.busy} label={submitLabel ?? (editing ? "Kaydet" : "Ekle")} onClose={onClose} />}
    >
      <FormError message={save.error} />
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </Modal>
  );
}

function NoteForm({ caseId, isPrivate, record, onClose, onSaved }: FormProps<LegalNote>) {
  const save = useSave();
  const [date, setDate] = useState(record?.date ?? todayString());
  const [text, setText] = useState(record?.text ?? "");

  function submit() {
    if (!date || !text.trim()) return save.setError("Tarih ve not zorunludur.");
    void save.run(async () => {
      const item = await saveLegalRecord("notes", caseId, record?.id ?? null, { date, text: text.trim() }, isPrivate);
      onSaved(item, record ? "Not güncellendi." : "Son durum eklendi.");
    });
  }

  return (
    <RecordModal
      title={record ? "Son durum notunu düzenle" : "Son durum ekle"}
      subtitle="En yeni tarihli not listede dosyanın son durumu olarak görünür."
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
          maxLength={5000}
          disabled={save.busy}
          placeholder="Örn. Bilirkişi raporu geldi, itiraz edilecek"
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
    </RecordModal>
  );
}

function HearingForm({ caseId, isPrivate, record, onClose, onSaved }: FormProps<LegalHearing>) {
  const save = useSave();
  const [date, setDate] = useState(record?.date ?? "");
  const [time, setTime] = useState(record?.time ?? "");
  const [room, setRoom] = useState(record?.room ?? "");
  const [result, setResult] = useState(record?.result ?? "");

  function submit() {
    if (!date) return save.setError("Duruşma tarihi zorunludur.");
    void save.run(async () => {
      const item = await saveLegalRecord(
        "hearings",
        caseId,
        record?.id ?? null,
        {
          date,
          time: time || null,
          room: nullable(room),
          result: nullable(result),
        },
        isPrivate,
      );
      onSaved(item, record ? "Duruşma güncellendi." : "Duruşma eklendi.");
    });
  }

  return (
    <RecordModal
      title={record ? "Duruşmayı düzenle" : "Duruşma ekle"}
      editing={record !== null}
      save={save}
      onClose={onClose}
      onSubmit={submit}
    >
      <Field label="Tarih" required error={save.fieldErrors.date}>
        <input type="date" className={inputClass} value={date} disabled={save.busy} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="Saat" error={save.fieldErrors.time}>
        <input type="time" className={inputClass} value={time} disabled={save.busy} onChange={(e) => setTime(e.target.value)} />
      </Field>
      <Field label="Salon" className="sm:col-span-2" error={save.fieldErrors.room}>
        <input className={inputClass} value={room} maxLength={100} disabled={save.busy} onChange={(e) => setRoom(e.target.value)} />
      </Field>
      <Field
        label="Sonuç"
        className="sm:col-span-2"
        error={save.fieldErrors.result}
        hint="Duruşmadan sonra girilir. Yeni duruşma günü verildiyse ayrı bir duruşma ekleyin."
      >
        <textarea
          className={textAreaClass}
          value={result}
          maxLength={5000}
          disabled={save.busy}
          onChange={(e) => setResult(e.target.value)}
        />
      </Field>
    </RecordModal>
  );
}

function DeadlineForm({ caseId, isPrivate, record, onClose, onSaved }: FormProps<LegalDeadline>) {
  const save = useSave();
  const [title, setTitle] = useState(record?.title ?? "");
  const [dueDate, setDueDate] = useState(record?.dueDate ?? "");
  const [isCompleted, setIsCompleted] = useState(record?.isCompleted ?? false);
  const [note, setNote] = useState(record?.note ?? "");

  function submit() {
    if (!title.trim() || !dueDate) return save.setError("Yapılacak işlem ve son tarih zorunludur.");
    void save.run(async () => {
      const item = await saveLegalRecord(
        "deadlines",
        caseId,
        record?.id ?? null,
        {
          title: title.trim(),
          dueDate,
          isCompleted,
          note: nullable(note),
        },
        isPrivate,
      );
      onSaved(item, record ? "Son tarih güncellendi." : "Son tarih eklendi.");
    });
  }

  return (
    <RecordModal
      title={record ? "Son tarihi düzenle" : "Son tarih ekle"}
      subtitle="Yasal süre hesaplanmaz; avukatın bildirdiği son günü girin."
      editing={record !== null}
      save={save}
      onClose={onClose}
      onSubmit={submit}
    >
      <Field label="Yapılacak işlem" required className="sm:col-span-2" error={save.fieldErrors.title}>
        <input
          className={inputClass}
          value={title}
          maxLength={200}
          disabled={save.busy}
          placeholder="Örn. İstinaf dilekçesi"
          onChange={(e) => setTitle(e.target.value)}
        />
      </Field>
      <Field label="Son tarih" required error={save.fieldErrors.dueDate}>
        <input
          type="date"
          className={inputClass}
          value={dueDate}
          disabled={save.busy}
          onChange={(e) => setDueDate(e.target.value)}
        />
      </Field>
      <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={isCompleted}
          disabled={save.busy}
          onChange={(e) => setIsCompleted(e.target.checked)}
        />
        Tamamlandı
      </label>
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

function ExpenseForm({ caseId, isPrivate, record, onClose, onSaved }: FormProps<LegalExpense>) {
  const save = useSave();
  const [type, setType] = useState<LegalExpenseType>(record?.type ?? "FEE");
  const [date, setDate] = useState(record?.date ?? todayString());
  const [amount, setAmount] = useState(moneyInput(record?.amount ?? null));
  const [isPaid, setIsPaid] = useState(record?.isPaid ?? false);
  const [note, setNote] = useState(record?.note ?? "");

  function submit() {
    const value = parseMoney(amount);
    if (!date || !value) return save.setError("Tarih ve tutar zorunludur. Tutar örneği: 4.250,75");
    void save.run(async () => {
      const item = await saveLegalRecord(
        "expenses",
        caseId,
        record?.id ?? null,
        {
          type,
          date,
          amount: value,
          isPaid,
          note: nullable(note),
        },
        isPrivate,
      );
      onSaved(item, record ? "Masraf güncellendi." : "Masraf eklendi.");
    });
  }

  return (
    <RecordModal
      title={record ? "Masrafı düzenle" : "Masraf ekle"}
      editing={record !== null}
      save={save}
      onClose={onClose}
      onSubmit={submit}
    >
      <Field label="Tür" required>
        <select
          className={inputClass}
          value={type}
          disabled={save.busy}
          onChange={(e) => setType(e.target.value as LegalExpenseType)}
        >
          <LabelOptions labels={EXPENSE_TYPE_LABELS} />
        </select>
      </Field>
      <Field label="Tarih" required error={save.fieldErrors.date}>
        <input type="date" className={inputClass} value={date} disabled={save.busy} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Field label="Tutar (TL)" required error={save.fieldErrors.amount}>
        <input
          className={inputClass}
          inputMode="decimal"
          value={amount}
          disabled={save.busy}
          placeholder="4.250,75"
          onChange={(e) => setAmount(e.target.value)}
        />
      </Field>
      <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium">
        <input type="checkbox" checked={isPaid} disabled={save.busy} onChange={(e) => setIsPaid(e.target.checked)} />
        Ödendi
      </label>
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
