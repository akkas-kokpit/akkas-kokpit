"use client";

import { useMemo, useState } from "react";
import { Check, Loader2, Pencil, X } from "lucide-react";

import { getFieldErrors } from "@/lib/api";
import {
  CALIBRATION_RESULT_LABELS,
  MAINTENANCE_TYPE_LABELS,
  addMonths,
  createIsgCalibration,
  createIsgInsurance,
  createIsgMachine,
  createIsgMaintenance,
  createIsgPeriodicControl,
  createIsgTraining,
  createIsgTrainingType,
  monthsLabel,
  suggestedNextMaintenance,
  todayString,
  updateIsgCalibration,
  updateIsgInsurance,
  updateIsgMachine,
  updateIsgMaintenance,
  updateIsgPeriodicControl,
  updateIsgTraining,
  updateIsgTrainingType,
  uploadIsgFile,
  type IsgCalibration,
  type IsgInsurancePolicy,
  type IsgPeriodicControl,
  type IsgCalibrationResult,
  type IsgMachine,
  type IsgMaintenance,
  type IsgMaintenanceType,
  type IsgPerson,
  type IsgTraining,
  type IsgTrainingType,
} from "@/lib/isg-tracking";

import {
  FormError,
  Modal,
  buttonClass,
  inputClass,
  primaryButtonClass,
  textAreaClass,
} from "@/app/(dashboard)/_components/assets/asset-ui";

import { Field, FilePicker, dateLabel, fileProblem, nullable, readableError } from "./isg-tracking-ui";

/*
 * İSG Takip pencereleri. Dosya seçildiyse kayıt kaydedildikten sonra yüklenir;
 * yükleme başarısız olursa kayıt kalır, dosya tablodan yeniden yüklenebilir.
 */

/** uploadFailed: kayıt kaydedildi ama dosya yüklenemedi (mesaj hata olarak gösterilir) */
export type SavedFn = (message: string, uploadFailed: boolean) => void;

/** Kayıt kaydedildikten sonra seçilen dosyayı yükler; sonucu onSaved'e verir */
async function uploadAfterSave(
  upload: () => Promise<void>,
  file: File | null,
  okMessage: string,
  onSaved: SavedFn,
): Promise<void> {
  if (!file) {
    onSaved(okMessage, false);
    return;
  }
  try {
    await upload();
    onSaved(okMessage, false);
  } catch (error) {
    onSaved(
      `${okMessage} Ancak dosya yüklenemedi: ${readableError(error)} Tablodan yeniden yükleyebilirsiniz.`,
      true,
    );
  }
}

function SubmitButtons({ busy, label, onClose }: { busy: boolean; label: string; onClose: () => void }) {
  return (
    <>
      <button type="button" className={buttonClass} disabled={busy} onClick={onClose}>
        Vazgeç
      </button>
      <button type="submit" className={primaryButtonClass} disabled={busy}>
        {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
        {label}
      </button>
    </>
  );
}

/* ================================ Eğitim ================================ */

export function TrainingDialog({
  training,
  people,
  trainingTypes,
  onClose,
  onSaved,
}: {
  /** Doluysa düzenleme */
  training: IsgTraining | null;
  people: IsgPerson[];
  trainingTypes: IsgTrainingType[];
  onClose: () => void;
  onSaved: SavedFn;
}) {
  const [userId, setUserId] = useState(training ? String(training.person.id) : "");
  const [typeId, setTypeId] = useState(training ? String(training.trainingType.id) : "");
  const [trainingDate, setTrainingDate] = useState(training?.trainingDate ?? todayString());
  const [validUntil, setValidUntil] = useState(training?.validUntil ?? "");
  /** Bitiş elle değiştirildiyse tarih / tür değişince yeniden hesaplanmaz */
  const [validTouched, setValidTouched] = useState(Boolean(training));
  const [provider, setProvider] = useState(training?.provider ?? "");
  const [note, setNote] = useState(training?.note ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Seçilebilenler: aktifler + kayıttaki (pasif olsa bile)
  const personOptions = useMemo(
    () => people.filter((p) => p.isActive || p.id === training?.person.id),
    [people, training],
  );
  const typeOptions = useMemo(
    () => trainingTypes.filter((t) => t.isActive || t.id === training?.trainingType.id),
    [trainingTypes, training],
  );
  const selectedType = trainingTypes.find((t) => String(t.id) === typeId) ?? null;

  function recompute(nextTypeId: string, nextDate: string) {
    if (validTouched) return;
    const type = trainingTypes.find((t) => String(t.id) === nextTypeId);
    setValidUntil(type?.validityMonths && nextDate ? addMonths(nextDate, type.validityMonths) : "");
  }

  async function submit() {
    if (!userId || !typeId || !trainingDate) {
      setError("Personel, eğitim ve eğitim tarihi zorunludur.");
      return;
    }
    if (validUntil && validUntil < trainingDate) {
      setError("Geçerlilik bitişi eğitim tarihinden önce olamaz.");
      return;
    }
    const problem = file ? fileProblem(file) : null;
    if (problem) {
      setError(problem);
      return;
    }

    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const input = {
        userId: Number(userId),
        trainingTypeId: Number(typeId),
        trainingDate,
        validUntil: validUntil || null,
        provider: nullable(provider),
        note: nullable(note),
      };
      const saved = training ? await updateIsgTraining(training.id, input) : await createIsgTraining(input);
      await uploadAfterSave(
        () => uploadIsgFile("trainings", saved.id, file!),
        file,
        training ? "Eğitim kaydı güncellendi." : "Eğitim kaydı eklendi.",
        onSaved,
      );
    } catch (e) {
      setError(readableError(e));
      setFieldErrors(getFieldErrors(e));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={training ? "Eğitim kaydını düzenle" : "Eğitim kaydı ekle"}
      subtitle={training ? training.person.fullName : "Personelin aldığı eğitim ve sertifikası"}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={<SubmitButtons busy={busy} label={training ? "Kaydet" : "Ekle"} onClose={onClose} />}
    >
      <FormError message={error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Personel" required error={fieldErrors.userId}>
          <select className={inputClass} value={userId} disabled={busy} onChange={(e) => setUserId(e.target.value)}>
            <option value="">Seçin</option>
            {personOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName}
                {p.isActive ? "" : " (pasif)"}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Eğitim" required error={fieldErrors.trainingTypeId}>
          <select
            className={inputClass}
            value={typeId}
            disabled={busy}
            onChange={(e) => {
              setTypeId(e.target.value);
              recompute(e.target.value, trainingDate);
            }}
          >
            <option value="">Seçin</option>
            {typeOptions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Eğitim tarihi" required error={fieldErrors.trainingDate}>
          <input
            type="date"
            className={inputClass}
            value={trainingDate}
            disabled={busy}
            onChange={(e) => {
              setTrainingDate(e.target.value);
              recompute(typeId, e.target.value);
            }}
          />
        </Field>
        <Field
          label="Geçerlilik bitişi"
          error={fieldErrors.validUntil}
          hint={
            selectedType?.validityMonths
              ? validTouched
                ? `Eğitimin süresi ${monthsLabel(selectedType.validityMonths)}. Boş bırakılırsa süresiz.`
                : `Eğitimin süresine göre hesaplandı (${monthsLabel(selectedType.validityMonths)}).`
              : "Boş bırakılırsa süresiz."
          }
        >
          <input
            type="date"
            className={inputClass}
            value={validUntil}
            min={trainingDate || undefined}
            disabled={busy}
            onChange={(e) => {
              setValidUntil(e.target.value);
              setValidTouched(true);
            }}
          />
        </Field>
        <Field label="Eğitimi veren kurum / eğitmen" className="sm:col-span-2" error={fieldErrors.provider}>
          <input
            className={inputClass}
            value={provider}
            maxLength={200}
            disabled={busy}
            onChange={(e) => setProvider(e.target.value)}
          />
        </Field>
        <Field label="Not" className="sm:col-span-2" error={fieldErrors.note}>
          <textarea
            className={textAreaClass}
            value={note}
            maxLength={2000}
            disabled={busy}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      </div>
      <FilePicker
        label="Sertifika"
        file={file}
        existing={training?.certificate}
        disabled={busy}
        onChange={setFile}
      />
    </Modal>
  );
}

/* ============================ Eğitim türleri ============================ */

/** Süre girişi: sayı + birim (yıl / ay); ay olarak döner, boşsa null */
function DurationInput({
  amount,
  unit,
  disabled,
  onChange,
}: {
  amount: string;
  unit: "year" | "month";
  disabled?: boolean;
  onChange: (amount: string, unit: "year" | "month") => void;
}) {
  return (
    <div className="flex gap-2">
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={unit === "year" ? 50 : 600}
        className={`${inputClass} w-24`}
        value={amount}
        placeholder="—"
        disabled={disabled}
        onChange={(e) => onChange(e.target.value, unit)}
      />
      <select
        className={`${inputClass} w-24`}
        value={unit}
        disabled={disabled}
        onChange={(e) => onChange(amount, e.target.value as "year" | "month")}
      >
        <option value="year">Yıl</option>
        <option value="month">Ay</option>
      </select>
    </div>
  );
}

function toMonths(amount: string, unit: "year" | "month"): number | null {
  const value = Number(amount);
  if (!amount.trim() || !Number.isInteger(value) || value <= 0) return null;
  return unit === "year" ? value * 12 : value;
}

/** Kayıttaki ay değerini forma çevirir: 24 → 2 yıl, 18 → 18 ay */
function fromMonths(months: number | null): { amount: string; unit: "year" | "month" } {
  if (!months) return { amount: "", unit: "year" };
  return months % 12 === 0 ? { amount: String(months / 12), unit: "year" } : { amount: String(months), unit: "month" };
}

function TrainingTypeRow({
  type,
  onChanged,
}: {
  type: IsgTrainingType;
  onChanged: (message: string | null, error?: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(type.name);
  const initial = fromMonths(type.validityMonths);
  const [amount, setAmount] = useState(initial.amount);
  const [unit, setUnit] = useState(initial.unit);
  const [busy, setBusy] = useState(false);

  async function save(input: Parameters<typeof updateIsgTrainingType>[1], message: string) {
    setBusy(true);
    try {
      await updateIsgTrainingType(type.id, input);
      setEditing(false);
      onChanged(message);
    } catch (e) {
      onChanged(null, readableError(e));
    } finally {
      setBusy(false);
    }
  }

  if (editing) {
    return (
      <li className="flex flex-wrap items-center gap-2 py-2">
        <input
          className={`${inputClass} min-w-40 flex-1`}
          value={name}
          maxLength={150}
          disabled={busy}
          aria-label="Eğitim adı"
          onChange={(e) => setName(e.target.value)}
        />
        <DurationInput
          amount={amount}
          unit={unit}
          disabled={busy}
          onChange={(a, u) => {
            setAmount(a);
            setUnit(u);
          }}
        />
        <button
          type="button"
          aria-label="Kaydet"
          disabled={busy || !name.trim()}
          className={buttonClass}
          onClick={() =>
            save({ name: name.trim(), validityMonths: toMonths(amount, unit) }, "Eğitim türü güncellendi.")
          }
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
        </button>
        <button type="button" aria-label="Vazgeç" disabled={busy} className={buttonClass} onClick={() => setEditing(false)}>
          <X className="size-4" />
        </button>
      </li>
    );
  }

  return (
    <li className="flex items-center gap-3 py-2">
      <div className="min-w-0 flex-1">
        <p className={`truncate text-sm font-medium ${type.isActive ? "" : "text-muted-foreground line-through"}`}>
          {type.name}
        </p>
        <p className="text-xs text-muted-foreground">
          Geçerlilik: {monthsLabel(type.validityMonths)} · {type.recordCount} kayıt
        </p>
      </div>
      <button type="button" aria-label={`${type.name} düzenle`} className={buttonClass} onClick={() => setEditing(true)}>
        <Pencil className="size-3.5" />
      </button>
      <button
        type="button"
        disabled={busy}
        className={buttonClass}
        onClick={() =>
          save(
            { isActive: !type.isActive },
            type.isActive ? `${type.name} pasife alındı.` : `${type.name} aktif yapıldı.`,
          )
        }
      >
        {type.isActive ? "Pasife al" : "Aktif yap"}
      </button>
    </li>
  );
}

export function TrainingTypesDialog({
  trainingTypes,
  onClose,
  onChanged,
}: {
  trainingTypes: IsgTrainingType[];
  onClose: () => void;
  /** Liste yenilensin; mesaj varsa gösterilir */
  onChanged: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [unit, setUnit] = useState<"year" | "month">("year");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function add() {
    if (!name.trim()) {
      setError("Eğitim adı zorunludur.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createIsgTrainingType({ name: name.trim(), validityMonths: toMonths(amount, unit) });
      setName("");
      setAmount("");
      setMessage("Eğitim türü eklendi.");
      await onChanged();
    } catch (e) {
      setError(readableError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Eğitim türleri"
      subtitle="Geçerlilik süresi, kayıt eklerken bitiş tarihini hesaplamak için kullanılır."
      busy={busy}
      onClose={onClose}
      onSubmit={add}
      footer={
        <button type="button" className={buttonClass} disabled={busy} onClick={onClose}>
          Kapat
        </button>
      }
    >
      <FormError message={error} />
      {message && <p className="text-sm text-emerald-700 dark:text-emerald-400">{message}</p>}
      <div className="flex flex-wrap items-end gap-2 rounded-lg border border-border p-3">
        <Field label="Yeni eğitim" className="min-w-40 flex-1">
          <input
            className={inputClass}
            value={name}
            maxLength={150}
            disabled={busy}
            placeholder="Örn. Hijyen Eğitimi"
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <div className="flex flex-col gap-1.5 text-sm font-medium">
          <span>Geçerlilik</span>
          <DurationInput
            amount={amount}
            unit={unit}
            disabled={busy}
            onChange={(a, u) => {
              setAmount(a);
              setUnit(u);
            }}
          />
        </div>
        <button type="submit" className={primaryButtonClass} disabled={busy}>
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
          Ekle
        </button>
      </div>
      <p className="text-xs text-muted-foreground">Süre boş bırakılırsa eğitim süresiz sayılır.</p>
      <ul className="max-h-80 divide-y divide-border overflow-y-auto">
        {trainingTypes.map((type) => (
          <TrainingTypeRow
            key={`${type.id}-${type.name}-${type.validityMonths}-${type.isActive}`}
            type={type}
            onChanged={(ok, fail) => {
              setError(fail ?? null);
              setMessage(ok);
              if (ok) void onChanged();
            }}
          />
        ))}
      </ul>
    </Modal>
  );
}

/* ================================ Makine ================================ */

export function MachineDialog({
  machine,
  onClose,
  onSaved,
}: {
  machine: IsgMachine | null;
  onClose: () => void;
  onSaved: SavedFn;
}) {
  const warranty = fromMonths(machine?.warrantyMonths ?? null);
  const [name, setName] = useState(machine?.name ?? "");
  const [brand, setBrand] = useState(machine?.brand ?? "");
  const [model, setModel] = useState(machine?.model ?? "");
  const [serialNumber, setSerialNumber] = useState(machine?.serialNumber ?? "");
  const [location, setLocation] = useState(machine?.location ?? "");
  const [supplier, setSupplier] = useState(machine?.supplier ?? "");
  const [purchaseDate, setPurchaseDate] = useState(machine?.purchaseDate ?? "");
  const [warrantyAmount, setWarrantyAmount] = useState(warranty.amount);
  const [warrantyUnit, setWarrantyUnit] = useState(warranty.unit);
  const [requiresCalibration, setRequiresCalibration] = useState(machine?.requiresCalibration ?? false);
  const [requiresPeriodicControl, setRequiresPeriodicControl] = useState(
    machine?.requiresPeriodicControl ?? false,
  );
  const [note, setNote] = useState(machine?.note ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const warrantyMonths = toMonths(warrantyAmount, warrantyUnit);
  // Ekranda gösterilen bitiş; kaydedilen değeri backend aynı kuralla hesaplar
  const warrantyEnd = purchaseDate && warrantyMonths ? addMonths(purchaseDate, warrantyMonths) : null;

  async function submit() {
    if (!name.trim()) {
      setError("Makine adı zorunludur.");
      return;
    }
    if (warrantyAmount.trim() && !warrantyMonths) {
      setError("Garanti süresi pozitif bir tam sayı olmalıdır.");
      return;
    }
    const problem = file ? fileProblem(file) : null;
    if (problem) {
      setError(problem);
      return;
    }

    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const input = {
        name: name.trim(),
        brand: nullable(brand),
        model: nullable(model),
        serialNumber: nullable(serialNumber),
        location: nullable(location),
        supplier: nullable(supplier),
        purchaseDate: purchaseDate || null,
        warrantyMonths,
        requiresCalibration,
        requiresPeriodicControl,
        note: nullable(note),
      };
      const saved = machine ? await updateIsgMachine(machine.id, input) : await createIsgMachine(input);
      await uploadAfterSave(
        () => uploadIsgFile("machines", saved.id, file!),
        file,
        machine ? "Makine güncellendi." : "Makine eklendi.",
        onSaved,
      );
    } catch (e) {
      setError(readableError(e));
      setFieldErrors(getFieldErrors(e));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={machine ? "Makineyi düzenle" : "Makine ekle"}
      subtitle={machine?.name}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={<SubmitButtons busy={busy} label={machine ? "Kaydet" : "Ekle"} onClose={onClose} />}
    >
      <FormError message={error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Makine adı" required className="sm:col-span-2" error={fieldErrors.name}>
          <input className={inputClass} value={name} maxLength={150} disabled={busy} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Marka" error={fieldErrors.brand}>
          <input className={inputClass} value={brand} maxLength={100} disabled={busy} onChange={(e) => setBrand(e.target.value)} />
        </Field>
        <Field label="Model" error={fieldErrors.model}>
          <input className={inputClass} value={model} maxLength={150} disabled={busy} onChange={(e) => setModel(e.target.value)} />
        </Field>
        <Field label="Seri no" error={fieldErrors.serialNumber}>
          <input
            className={inputClass}
            value={serialNumber}
            maxLength={100}
            disabled={busy}
            onChange={(e) => setSerialNumber(e.target.value)}
          />
        </Field>
        <Field label="Konum" error={fieldErrors.location}>
          <input
            className={inputClass}
            value={location}
            maxLength={200}
            disabled={busy}
            placeholder="Örn. Üretim holü"
            onChange={(e) => setLocation(e.target.value)}
          />
        </Field>
        <Field label="Tedarikçi" className="sm:col-span-2" error={fieldErrors.supplier}>
          <input
            className={inputClass}
            value={supplier}
            maxLength={200}
            disabled={busy}
            onChange={(e) => setSupplier(e.target.value)}
          />
        </Field>
        <Field label="Satın alma tarihi" error={fieldErrors.purchaseDate}>
          <input
            type="date"
            className={inputClass}
            value={purchaseDate}
            disabled={busy}
            onChange={(e) => setPurchaseDate(e.target.value)}
          />
        </Field>
        <div className="flex flex-col gap-1.5 text-sm font-medium">
          <span>Garanti süresi</span>
          <DurationInput
            amount={warrantyAmount}
            unit={warrantyUnit}
            disabled={busy}
            onChange={(a, u) => {
              setWarrantyAmount(a);
              setWarrantyUnit(u);
            }}
          />
          <span className="text-xs font-normal text-muted-foreground">
            {warrantyEnd
              ? `Garanti bitişi: ${dateLabel(warrantyEnd)}`
              : warrantyMonths
                ? "Bitiş için satın alma tarihini girin."
                : "Satın alma tarihi + süre ile hesaplanır."}
          </span>
        </div>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            className="mt-0.5 size-4"
            checked={requiresCalibration}
            disabled={busy}
            onChange={(e) => setRequiresCalibration(e.target.checked)}
          />
          <span>
            <span className="font-medium">Kalibrasyon gerektirir</span>
            <span className="block text-xs text-muted-foreground">
              İşaretliyse kalibrasyon kaydı olmadığında &quot;Yapılmadı&quot; uyarısı görünür.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            className="mt-0.5 size-4"
            checked={requiresPeriodicControl}
            disabled={busy}
            onChange={(e) => setRequiresPeriodicControl(e.target.checked)}
          />
          <span>
            <span className="font-medium">Periyodik kontrol gerektirir</span>
            <span className="block text-xs text-muted-foreground">
              Forklift, vinç, basınçlı kap gibi yasal muayeneye tabi makineler. İşaretliyse kontrol kaydı
              olmadığında &quot;Yapılmadı&quot; uyarısı görünür.
            </span>
          </span>
        </label>
        <Field label="Not" className="sm:col-span-2" error={fieldErrors.note}>
          <textarea className={textAreaClass} value={note} maxLength={2000} disabled={busy} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      <FilePicker
        label="Satın alma sözleşmesi"
        file={file}
        existing={machine?.contract}
        disabled={busy}
        onChange={setFile}
      />
    </Modal>
  );
}

/* ================================= Bakım ================================= */

/** Periyodik kontrol bakım tipi değil; ayrı penceresi var (PeriodicControlDialog) */
const MAINTENANCE_TYPES: IsgMaintenanceType[] = ["MONTHLY", "ANNUAL", "BREAKDOWN"];

export function MaintenanceDialog({
  machine,
  maintenance,
  onClose,
  onSaved,
}: {
  machine: IsgMachine;
  maintenance: IsgMaintenance | null;
  onClose: () => void;
  onSaved: SavedFn;
}) {
  const [type, setType] = useState<IsgMaintenanceType>(maintenance?.type ?? "MONTHLY");
  const [date, setDate] = useState(maintenance?.maintenanceDate ?? todayString());
  const [nextDate, setNextDate] = useState(
    maintenance ? (maintenance.nextDate ?? "") : (suggestedNextMaintenance("MONTHLY", todayString()) ?? ""),
  );
  /** Sonraki tarih elle değiştirildiyse tip / tarih değişince yeniden önerilmez */
  const [nextTouched, setNextTouched] = useState(Boolean(maintenance));
  const [performedBy, setPerformedBy] = useState(maintenance?.performedBy ?? "");
  const [note, setNote] = useState(maintenance?.note ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function suggest(nextType: IsgMaintenanceType, nextDateValue: string) {
    if (nextTouched) return;
    setNextDate(suggestedNextMaintenance(nextType, nextDateValue) ?? "");
  }

  async function submit() {
    if (!date) {
      setError("Bakım tarihi zorunludur.");
      return;
    }
    if (nextDate && nextDate < date) {
      setError("Sonraki bakım tarihi bakım tarihinden önce olamaz.");
      return;
    }
    const problem = file ? fileProblem(file) : null;
    if (problem) {
      setError(problem);
      return;
    }

    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const input = {
        type,
        maintenanceDate: date,
        nextDate: nextDate || null,
        performedBy: nullable(performedBy),
        note: nullable(note),
      };
      const saved = maintenance
        ? await updateIsgMaintenance(maintenance.id, input)
        : await createIsgMaintenance(machine.id, input);
      await uploadAfterSave(
        () => uploadIsgFile("maintenances", saved.id, file!),
        file,
        maintenance ? "Bakım kaydı güncellendi." : "Bakım kaydı eklendi.",
        onSaved,
      );
    } catch (e) {
      setError(readableError(e));
      setFieldErrors(getFieldErrors(e));
      setBusy(false);
    }
  }

  const autoHint =
    type === "MONTHLY" || type === "ANNUAL"
      ? nextTouched
        ? "Elle girildi. Boş bırakılırsa sonraki bakım takip edilmez."
        : `${MAINTENANCE_TYPE_LABELS[type]} için önerildi; değiştirebilirsiniz.`
      : "Varsa girin; boş bırakılırsa takip edilmez.";

  return (
    <Modal
      title={maintenance ? "Bakım kaydını düzenle" : "Bakım ekle"}
      subtitle={machine.name}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={<SubmitButtons busy={busy} label={maintenance ? "Kaydet" : "Ekle"} onClose={onClose} />}
    >
      <FormError message={error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Bakım tipi" required className="sm:col-span-2" error={fieldErrors.type}>
          <select
            className={inputClass}
            value={type}
            disabled={busy}
            onChange={(e) => {
              const value = e.target.value as IsgMaintenanceType;
              setType(value);
              suggest(value, date);
            }}
          >
            {MAINTENANCE_TYPES.map((t) => (
              <option key={t} value={t}>
                {MAINTENANCE_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Bakım tarihi" required error={fieldErrors.maintenanceDate}>
          <input
            type="date"
            className={inputClass}
            value={date}
            disabled={busy}
            onChange={(e) => {
              setDate(e.target.value);
              suggest(type, e.target.value);
            }}
          />
        </Field>
        <Field label="Sonraki bakım" hint={autoHint} error={fieldErrors.nextDate}>
          <input
            type="date"
            className={inputClass}
            value={nextDate}
            min={date || undefined}
            disabled={busy}
            onChange={(e) => {
              setNextDate(e.target.value);
              setNextTouched(true);
            }}
          />
        </Field>
        <Field label="Bakımı yapan firma / kişi" className="sm:col-span-2" error={fieldErrors.performedBy}>
          <input
            className={inputClass}
            value={performedBy}
            maxLength={200}
            disabled={busy}
            onChange={(e) => setPerformedBy(e.target.value)}
          />
        </Field>
        <Field label="Not" className="sm:col-span-2" error={fieldErrors.note}>
          <textarea className={textAreaClass} value={note} maxLength={2000} disabled={busy} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      <FilePicker
        label="Bakım formu / servis raporu"
        file={file}
        existing={maintenance?.file}
        disabled={busy}
        onChange={setFile}
      />
    </Modal>
  );
}

/* ============================== Kalibrasyon ============================== */

/** Kalibrasyonda önerilen sonraki tarih: 1 yıl sonra (değiştirilebilir) */
const CALIBRATION_SUGGESTED_MONTHS = 12;

export function CalibrationDialog({
  machine,
  calibration,
  onClose,
  onSaved,
}: {
  machine: IsgMachine;
  calibration: IsgCalibration | null;
  onClose: () => void;
  onSaved: SavedFn;
}) {
  const [date, setDate] = useState(calibration?.calibrationDate ?? todayString());
  const [result, setResult] = useState<IsgCalibrationResult>(calibration?.result ?? "PASSED");
  const [nextDate, setNextDate] = useState(
    calibration ? (calibration.nextDate ?? "") : addMonths(todayString(), CALIBRATION_SUGGESTED_MONTHS),
  );
  const [nextTouched, setNextTouched] = useState(Boolean(calibration));
  const [performedBy, setPerformedBy] = useState(calibration?.performedBy ?? "");
  const [certificateNo, setCertificateNo] = useState(calibration?.certificateNo ?? "");
  const [note, setNote] = useState(calibration?.note ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function submit() {
    if (!date) {
      setError("Kalibrasyon tarihi zorunludur.");
      return;
    }
    if (nextDate && nextDate < date) {
      setError("Sonraki kalibrasyon tarihi kalibrasyon tarihinden önce olamaz.");
      return;
    }
    const problem = file ? fileProblem(file) : null;
    if (problem) {
      setError(problem);
      return;
    }

    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const input = {
        calibrationDate: date,
        result,
        nextDate: nextDate || null,
        performedBy: nullable(performedBy),
        certificateNo: nullable(certificateNo),
        note: nullable(note),
      };
      const saved = calibration
        ? await updateIsgCalibration(calibration.id, input)
        : await createIsgCalibration(machine.id, input);
      await uploadAfterSave(
        () => uploadIsgFile("calibrations", saved.id, file!),
        file,
        calibration ? "Kalibrasyon kaydı güncellendi." : "Kalibrasyon kaydı eklendi.",
        onSaved,
      );
    } catch (e) {
      setError(readableError(e));
      setFieldErrors(getFieldErrors(e));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={calibration ? "Kalibrasyon kaydını düzenle" : "Kalibrasyon ekle"}
      subtitle={machine.name}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={<SubmitButtons busy={busy} label={calibration ? "Kaydet" : "Ekle"} onClose={onClose} />}
    >
      <FormError message={error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Kalibrasyon tarihi" required error={fieldErrors.calibrationDate}>
          <input
            type="date"
            className={inputClass}
            value={date}
            disabled={busy}
            onChange={(e) => {
              setDate(e.target.value);
              if (!nextTouched && e.target.value) {
                setNextDate(addMonths(e.target.value, CALIBRATION_SUGGESTED_MONTHS));
              }
            }}
          />
        </Field>
        <Field label="Sonuç" required error={fieldErrors.result}>
          <select
            className={inputClass}
            value={result}
            disabled={busy}
            onChange={(e) => setResult(e.target.value as IsgCalibrationResult)}
          >
            {(Object.keys(CALIBRATION_RESULT_LABELS) as IsgCalibrationResult[]).map((r) => (
              <option key={r} value={r}>
                {CALIBRATION_RESULT_LABELS[r]}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Sonraki kalibrasyon"
          hint={nextTouched ? "Boş bırakılırsa takip edilmez." : "1 yıl sonrası önerildi; değiştirebilirsiniz."}
          error={fieldErrors.nextDate}
        >
          <input
            type="date"
            className={inputClass}
            value={nextDate}
            min={date || undefined}
            disabled={busy}
            onChange={(e) => {
              setNextDate(e.target.value);
              setNextTouched(true);
            }}
          />
        </Field>
        <Field label="Sertifika no" error={fieldErrors.certificateNo}>
          <input
            className={inputClass}
            value={certificateNo}
            maxLength={100}
            disabled={busy}
            onChange={(e) => setCertificateNo(e.target.value)}
          />
        </Field>
        <Field label="Kalibrasyonu yapan firma" className="sm:col-span-2" error={fieldErrors.performedBy}>
          <input
            className={inputClass}
            value={performedBy}
            maxLength={200}
            disabled={busy}
            onChange={(e) => setPerformedBy(e.target.value)}
          />
        </Field>
        <Field label="Not" className="sm:col-span-2" error={fieldErrors.note}>
          <textarea className={textAreaClass} value={note} maxLength={2000} disabled={busy} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      <FilePicker
        label="Kalibrasyon sertifikası"
        file={file}
        existing={calibration?.file}
        disabled={busy}
        onChange={setFile}
      />
    </Modal>
  );
}

/* =========================== Periyodik kontrol =========================== */

/** Periyodik kontrolde önerilen sonraki tarih: 1 yıl sonra (değiştirilebilir) */
const PERIODIC_SUGGESTED_MONTHS = 12;

export function PeriodicControlDialog({
  machine,
  periodicControl,
  onClose,
  onSaved,
}: {
  machine: IsgMachine;
  periodicControl: IsgPeriodicControl | null;
  onClose: () => void;
  onSaved: SavedFn;
}) {
  const [date, setDate] = useState(periodicControl?.controlDate ?? todayString());
  const [result, setResult] = useState<IsgCalibrationResult>(periodicControl?.result ?? "PASSED");
  const [nextDate, setNextDate] = useState(
    periodicControl ? (periodicControl.nextDate ?? "") : addMonths(todayString(), PERIODIC_SUGGESTED_MONTHS),
  );
  const [nextTouched, setNextTouched] = useState(Boolean(periodicControl));
  const [performedBy, setPerformedBy] = useState(periodicControl?.performedBy ?? "");
  const [reportNo, setReportNo] = useState(periodicControl?.reportNo ?? "");
  const [note, setNote] = useState(periodicControl?.note ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function submit() {
    if (!date) {
      setError("Kontrol tarihi zorunludur.");
      return;
    }
    if (nextDate && nextDate < date) {
      setError("Sonraki kontrol tarihi kontrol tarihinden önce olamaz.");
      return;
    }
    const problem = file ? fileProblem(file) : null;
    if (problem) {
      setError(problem);
      return;
    }

    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const input = {
        controlDate: date,
        result,
        nextDate: nextDate || null,
        performedBy: nullable(performedBy),
        reportNo: nullable(reportNo),
        note: nullable(note),
      };
      const saved = periodicControl
        ? await updateIsgPeriodicControl(periodicControl.id, input)
        : await createIsgPeriodicControl(machine.id, input);
      await uploadAfterSave(
        () => uploadIsgFile("periodic-controls", saved.id, file!),
        file,
        periodicControl ? "Periyodik kontrol kaydı güncellendi." : "Periyodik kontrol kaydı eklendi.",
        onSaved,
      );
    } catch (e) {
      setError(readableError(e));
      setFieldErrors(getFieldErrors(e));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={periodicControl ? "Periyodik kontrol kaydını düzenle" : "Periyodik kontrol ekle"}
      subtitle={machine.name}
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={<SubmitButtons busy={busy} label={periodicControl ? "Kaydet" : "Ekle"} onClose={onClose} />}
    >
      <FormError message={error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Kontrol tarihi" required error={fieldErrors.controlDate}>
          <input
            type="date"
            className={inputClass}
            value={date}
            disabled={busy}
            onChange={(e) => {
              setDate(e.target.value);
              if (!nextTouched && e.target.value) {
                setNextDate(addMonths(e.target.value, PERIODIC_SUGGESTED_MONTHS));
              }
            }}
          />
        </Field>
        <Field label="Sonuç" required error={fieldErrors.result}>
          <select
            className={inputClass}
            value={result}
            disabled={busy}
            onChange={(e) => setResult(e.target.value as IsgCalibrationResult)}
          >
            {(Object.keys(CALIBRATION_RESULT_LABELS) as IsgCalibrationResult[]).map((r) => (
              <option key={r} value={r}>
                {CALIBRATION_RESULT_LABELS[r]}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Sonraki kontrol"
          hint={nextTouched ? "Boş bırakılırsa takip edilmez." : "1 yıl sonrası önerildi; değiştirebilirsiniz."}
          error={fieldErrors.nextDate}
        >
          <input
            type="date"
            className={inputClass}
            value={nextDate}
            min={date || undefined}
            disabled={busy}
            onChange={(e) => {
              setNextDate(e.target.value);
              setNextTouched(true);
            }}
          />
        </Field>
        <Field label="Rapor no" error={fieldErrors.reportNo}>
          <input
            className={inputClass}
            value={reportNo}
            maxLength={100}
            disabled={busy}
            onChange={(e) => setReportNo(e.target.value)}
          />
        </Field>
        <Field label="Kontrolü yapan kişi / kuruluş" className="sm:col-span-2" error={fieldErrors.performedBy}>
          <input
            className={inputClass}
            value={performedBy}
            maxLength={200}
            disabled={busy}
            placeholder="Örn. akredite muayene kuruluşu, makine mühendisi"
            onChange={(e) => setPerformedBy(e.target.value)}
          />
        </Field>
        <Field label="Not" className="sm:col-span-2" error={fieldErrors.note}>
          <textarea className={textAreaClass} value={note} maxLength={2000} disabled={busy} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      <FilePicker
        label="Periyodik kontrol raporu"
        file={file}
        existing={periodicControl?.file}
        disabled={busy}
        onChange={setFile}
      />
    </Modal>
  );
}

/* ================================ Sigorta ================================ */

/** Poliçede önerilen süre: 1 yıl (değiştirilebilir) */
const INSURANCE_SUGGESTED_MONTHS = 12;

/** Önerilen bitiş: başlangıç + 1 yıl */
function suggestedPolicyEnd(start: string): string {
  return start ? addMonths(start, INSURANCE_SUGGESTED_MONTHS) : "";
}

export function InsuranceDialog({
  machine,
  insurance,
  onClose,
  onSaved,
}: {
  machine: IsgMachine;
  /** Doluysa düzenleme; boşsa yeni poliçe (yenileme) */
  insurance: IsgInsurancePolicy | null;
  onClose: () => void;
  onSaved: SavedFn;
}) {
  // Yenilemede bilgiler son poliçeden gelir; başlangıç son poliçenin bitişi olur
  const previous = insurance ? null : (machine.insurancePolicies[0] ?? null);
  const initialStart = insurance?.startDate ?? previous?.endDate ?? todayString();

  const [insurer, setInsurer] = useState(insurance?.insurer ?? previous?.insurer ?? "");
  const [policyNo, setPolicyNo] = useState(insurance?.policyNo ?? "");
  const [startDate, setStartDate] = useState(initialStart);
  const [endDate, setEndDate] = useState(insurance?.endDate ?? suggestedPolicyEnd(initialStart));
  const [endTouched, setEndTouched] = useState(Boolean(insurance));
  const [note, setNote] = useState(insurance?.note ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function submit() {
    if (!insurer.trim() || !startDate || !endDate) {
      setError("Sigorta şirketi, başlangıç ve bitiş tarihi zorunludur.");
      return;
    }
    if (endDate < startDate) {
      setError("Poliçe bitişi başlangıçtan önce olamaz.");
      return;
    }
    const problem = file ? fileProblem(file) : null;
    if (problem) {
      setError(problem);
      return;
    }

    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      const input = {
        insurer: insurer.trim(),
        policyNo: nullable(policyNo),
        startDate,
        endDate,
        note: nullable(note),
      };
      const saved = insurance
        ? await updateIsgInsurance(insurance.id, input)
        : await createIsgInsurance(machine.id, input);
      await uploadAfterSave(
        () => uploadIsgFile("insurances", saved.id, file!),
        file,
        insurance ? "Sigorta poliçesi güncellendi." : "Sigorta poliçesi eklendi.",
        onSaved,
      );
    } catch (e) {
      setError(readableError(e));
      setFieldErrors(getFieldErrors(e));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={insurance ? "Sigorta poliçesini düzenle" : previous ? "Sigortayı yenile" : "Sigorta ekle"}
      subtitle={
        previous
          ? `${machine.name} · önceki poliçe ${dateLabel(previous.endDate)} tarihinde bitiyor`
          : machine.name
      }
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={<SubmitButtons busy={busy} label={insurance ? "Kaydet" : "Ekle"} onClose={onClose} />}
    >
      <FormError message={error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Sigorta şirketi" required error={fieldErrors.insurer}>
          <input
            className={inputClass}
            value={insurer}
            maxLength={200}
            disabled={busy}
            onChange={(e) => setInsurer(e.target.value)}
          />
        </Field>
        <Field label="Poliçe no" error={fieldErrors.policyNo}>
          <input
            className={inputClass}
            value={policyNo}
            maxLength={100}
            disabled={busy}
            onChange={(e) => setPolicyNo(e.target.value)}
          />
        </Field>
        <Field label="Başlangıç" required error={fieldErrors.startDate}>
          <input
            type="date"
            className={inputClass}
            value={startDate}
            disabled={busy}
            onChange={(e) => {
              setStartDate(e.target.value);
              if (!endTouched) setEndDate(suggestedPolicyEnd(e.target.value));
            }}
          />
        </Field>
        <Field
          label="Bitiş"
          required
          hint={endTouched ? undefined : "1 yıl sonrası önerildi; değiştirebilirsiniz."}
          error={fieldErrors.endDate}
        >
          <input
            type="date"
            className={inputClass}
            value={endDate}
            min={startDate || undefined}
            disabled={busy}
            onChange={(e) => {
              setEndDate(e.target.value);
              setEndTouched(true);
            }}
          />
        </Field>
        <Field label="Not" className="sm:col-span-2" error={fieldErrors.note}>
          <textarea className={textAreaClass} value={note} maxLength={2000} disabled={busy} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
      <FilePicker label="Poliçe" file={file} existing={insurance?.file} disabled={busy} onChange={setFile} />
    </Modal>
  );
}
