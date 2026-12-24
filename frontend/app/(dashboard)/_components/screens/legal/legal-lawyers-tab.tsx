"use client";

import { useEffect, useMemo, useState } from "react";
import { Pencil, Plus, UserMinus, UserPlus } from "lucide-react";

import { getFieldErrors } from "@/lib/api";
import {
  createLegalLawyer,
  fetchLegalCandidates,
  updateLegalLawyer,
  type LegalCandidate,
  type LegalCompany,
  type LegalLawyer,
} from "@/lib/legal";
import { dueStatus } from "@/lib/isg-tracking";
import { cn } from "@/lib/utils";

import { FormError, Modal, inputClass, primaryButtonClass } from "@/app/(dashboard)/_components/assets/asset-ui";
import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";

import {
  DueDate,
  EmptyRow,
  Field,
  StatusBadge,
  SubmitButtons,
  companyTree,
  iconButtonClass,
  nullable,
  readableError,
  tdClass,
  thClass,
  type NotifyFn,
} from "./legal-ui";

/** Avukatlar: unvanında "Avukat" geçenler kendiliğinden gelir; baktığı firmalar buradan düzenlenir */
export function LegalLawyersTab({
  lawyers,
  companies,
  canManage,
  notify,
  reload,
}: {
  lawyers: LegalLawyer[];
  companies: LegalCompany[];
  canManage: boolean;
  notify: NotifyFn;
  reload: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<LegalLawyer | "new" | null>(null);
  const [toggling, setToggling] = useState<LegalLawyer | null>(null);
  const [busy, setBusy] = useState(false);
  const [showHidden, setShowHidden] = useState(false);

  const names = useMemo(() => new Map(companies.map((c) => [c.id, c.name])), [companies]);
  const hiddenCount = lawyers.filter((l) => !l.selectable).length;
  const rows = showHidden ? lawyers : lawyers.filter((l) => l.selectable);

  async function confirmToggle() {
    if (!toggling) return;
    setBusy(true);
    try {
      if (toggling.isActive) await updateLegalLawyer(toggling.id, { isActive: false });
      else await updateLegalLawyer(toggling.id, { isActive: true });
      notify("success", toggling.isActive ? `${toggling.name} listeden çıkarıldı.` : `${toggling.name} listeye alındı.`);
      setToggling(null);
      await reload();
    } catch (error) {
      setToggling(null);
      notify("error", readableError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Kişi kartında unvanı &quot;Avukat&quot; olanlar kendiliğinden gelir. Baktığı firma seçilmemiş avukat bütün
          firmalarda çıkar; üst firma seçilirse alt firmalarını da kapsar.
        </p>
        <div className="flex items-center gap-3">
          {hiddenCount > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} />
              Listede olmayanlar ({hiddenCount})
            </label>
          )}
          {canManage && (
            <button type="button" className={primaryButtonClass} onClick={() => setEditing("new")}>
              <Plus className="size-4" aria-hidden />
              Elle ekle
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="border-b border-border bg-secondary/40">
            <tr>
              <th className={thClass}>Avukat / büro</th>
              <th className={thClass}>İletişim</th>
              <th className={thClass}>Baktığı firmalar</th>
              <th className={thClass}>Vekâletname bitişi</th>
              <th className={cn(thClass, "text-right")}>Dosya</th>
              {canManage && (
                <th className={thClass}>
                  <span className="sr-only">İşlemler</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.length === 0 ? (
              <EmptyRow colSpan={canManage ? 6 : 5}>
                Listede avukat yok. Kişi kartında unvanı &quot;Avukat&quot; olanlar burada görünür.
              </EmptyRow>
            ) : (
              rows.map((lawyer) => (
                <tr key={lawyer.id} className={cn(!lawyer.selectable && "opacity-70")}>
                  <td className={tdClass}>
                    <p className="font-medium">{lawyer.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {[
                        lawyer.title ?? (lawyer.userId ? "Unvan girilmemiş" : "Dışarıdan"),
                        lawyer.barNo ? `Baro sicil ${lawyer.barNo}` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {!lawyer.selectable && (
                      <div className="mt-1">
                        <StatusBadge status="NONE">
                          {lawyer.isActive ? "Hesabı pasif ya da unvanı değişti" : "Listeden çıkarıldı"}
                        </StatusBadge>
                      </div>
                    )}
                  </td>
                  <td className={cn(tdClass, "text-muted-foreground")}>
                    <p>{lawyer.phone ?? "—"}</p>
                    {lawyer.email && <p className="text-xs">{lawyer.email}</p>}
                  </td>
                  <td className={cn(tdClass, "max-w-80")}>
                    {lawyer.companyIds.length === 0 ? (
                      <span className="text-muted-foreground">Bütün firmalar</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {lawyer.companyIds.map((id) => (
                          <span key={id} className="rounded-full bg-secondary px-2 py-0.5 text-xs">
                            {names.get(id) ?? "Pasif firma"}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className={tdClass}>
                    <DueDate value={lawyer.powerOfAttorneyEnd} status={dueStatus(lawyer.powerOfAttorneyEnd)} />
                  </td>
                  <td className={cn(tdClass, "text-right tabular-nums")}>{lawyer.caseCount}</td>
                  {canManage && (
                    <td className={cn(tdClass, "whitespace-nowrap text-right")}>
                      <button
                        type="button"
                        className={iconButtonClass}
                        aria-label={`${lawyer.name} düzenle`}
                        title="Baktığı firmaları düzenle"
                        onClick={() => setEditing(lawyer)}
                      >
                        <Pencil className="size-4" />
                      </button>
                      {(lawyer.selectable || !lawyer.isActive) && (
                        <button
                          type="button"
                          className={iconButtonClass}
                          aria-label={lawyer.isActive ? `${lawyer.name} listeden çıkar` : `${lawyer.name} listeye al`}
                          title={lawyer.isActive ? "Listeden çıkar" : "Listeye al"}
                          onClick={() => setToggling(lawyer)}
                        >
                          {lawyer.isActive ? <UserMinus className="size-4" /> : <UserPlus className="size-4" />}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <LawyerDialog
          lawyer={editing === "new" ? null : editing}
          companies={companies}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            notify("success", message);
            void reload();
          }}
        />
      )}

      <ConfirmDialog
        open={toggling !== null}
        title={toggling?.isActive ? "Avukat listeden çıkarılsın mı?" : "Avukat listeye alınsın mı?"}
        confirmLabel={toggling?.isActive ? "Listeden çıkar" : "Listeye al"}
        isBusy={busy}
        tone="default"
        onConfirm={() => void confirmToggle()}
        onCancel={() => setToggling(null)}
      >
        {toggling?.isActive
          ? `${toggling.name} yeni dosyalarda seçilemez. Mevcut dosyalarında adı kalır; hesabı varsa kendi dosyalarını görmeye devam eder.`
          : `${toggling?.name ?? ""} yeni dosyalarda yeniden seçilebilir.`}
      </ConfirmDialog>
    </section>
  );
}

function LawyerDialog({
  lawyer,
  companies,
  onClose,
  onSaved,
}: {
  /** Doluysa düzenleme */
  lawyer: LegalLawyer | null;
  companies: LegalCompany[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [source, setSource] = useState<"person" | "external">("person");
  const external = lawyer ? lawyer.userId === null : source === "external";
  const [people, setPeople] = useState<LegalCandidate[] | null>(null);
  const [userId, setUserId] = useState("");
  const [name, setName] = useState(lawyer?.name ?? "");
  const [phone, setPhone] = useState(lawyer?.phone ?? "");
  const [email, setEmail] = useState(lawyer?.email ?? "");
  const [barNo, setBarNo] = useState(lawyer?.barNo ?? "");
  const [poaEnd, setPoaEnd] = useState(lawyer?.powerOfAttorneyEnd ?? "");
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set(lawyer?.companyIds));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const tree = useMemo(() => companyTree(companies), [companies]);

  useEffect(() => {
    if (lawyer) return;
    let cancelled = false;
    fetchLegalCandidates()
      .then((list) => !cancelled && setPeople(list))
      .catch((e) => !cancelled && setError(readableError(e)));
    return () => {
      cancelled = true;
    };
  }, [lawyer]);

  function toggle(id: number) {
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  async function submit() {
    if (external ? !name.trim() : !lawyer && !userId) {
      setError(external ? "Avukat ya da büro adı zorunludur." : "Bir kişi seçin.");
      return;
    }
    // Üst firma seçiliyse alt firmaları ayrıca kaydedilmez, zaten kapsanır
    const active = companies.filter(
      (c) => selected.has(c.id) && !(c.parentId !== null && selected.has(c.parentId)),
    );
    const input = {
      companyIds: active.map((c) => c.id),
      barNo: nullable(barNo),
      powerOfAttorneyEnd: poaEnd || null,
      ...(external && { name: name.trim(), phone: nullable(phone), email: nullable(email) }),
    };

    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      if (lawyer) await updateLegalLawyer(lawyer.id, input);
      else await createLegalLawyer({ ...input, ...(!external && { userId: Number(userId) }) });
      onSaved(lawyer ? `${lawyer.name} güncellendi.` : "Avukat eklendi.");
    } catch (e) {
      setError(readableError(e));
      setFieldErrors(getFieldErrors(e));
      setBusy(false);
    }
  }

  return (
    <Modal
      title={lawyer ? lawyer.name : "Avukat ekle"}
      subtitle={
        lawyer
          ? external
            ? "Dışarıdan avukat / hukuk bürosu"
            : "Ad, telefon ve e-posta kişi kartından gelir."
          : "Unvanı \"Avukat\" olanlar listeye kendiliğinden gelir; burası diğerleri için."
      }
      busy={busy}
      onClose={onClose}
      onSubmit={submit}
      footer={<SubmitButtons busy={busy} label={lawyer ? "Kaydet" : "Ekle"} onClose={onClose} />}
    >
      <FormError message={error} />
      {!lawyer && (
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="radio" name="source" checked={!external} disabled={busy} onChange={() => setSource("person")} />
            Kokpit&apos;teki bir kişi
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="source" checked={external} disabled={busy} onChange={() => setSource("external")} />
            Dışarıdan avukat / büro
          </label>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {!lawyer && !external && (
          <Field label="Kişi" required className="sm:col-span-2">
            <select className={inputClass} value={userId} disabled={busy || !people} onChange={(e) => setUserId(e.target.value)}>
              <option value="">{people ? "Seçin" : "Yükleniyor…"}</option>
              {people?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullName}
                  {p.title ? ` – ${p.title}` : ""}
                </option>
              ))}
            </select>
          </Field>
        )}
        {external && (
          <>
            <Field label="Avukat / büro adı" required className="sm:col-span-2" error={fieldErrors.name}>
              <input className={inputClass} value={name} maxLength={200} disabled={busy} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Telefon" error={fieldErrors.phone}>
              <input className={inputClass} value={phone} maxLength={50} disabled={busy} onChange={(e) => setPhone(e.target.value)} />
            </Field>
            <Field label="E-posta" error={fieldErrors.email}>
              <input
                type="email"
                className={inputClass}
                value={email}
                maxLength={200}
                disabled={busy}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
          </>
        )}
        <Field label="Baro sicil no" error={fieldErrors.barNo}>
          <input className={inputClass} value={barNo} maxLength={50} disabled={busy} onChange={(e) => setBarNo(e.target.value)} />
        </Field>
        <Field label="Vekâletname bitişi" error={fieldErrors.powerOfAttorneyEnd} hint="Boş bırakılırsa süresiz.">
          <input type="date" className={inputClass} value={poaEnd} disabled={busy} onChange={(e) => setPoaEnd(e.target.value)} />
        </Field>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium">Baktığı firmalar</legend>
        <p className="text-xs text-muted-foreground">
          Hiçbiri seçilmezse avukat bütün firmalarda çıkar. Üst firma seçilince alt firmaları da kapsanır.
        </p>
        <div className="max-h-64 overflow-y-auto rounded-lg border border-border p-3">
          {tree.length === 0 && <p className="text-sm text-muted-foreground">Henüz firma yok.</p>}
          {tree.map(({ company, children }) => (
            <div key={company.id}>
              <label className="flex items-center gap-2 py-1 text-sm">
                <input
                  type="checkbox"
                  checked={selected.has(company.id)}
                  disabled={busy}
                  onChange={() => toggle(company.id)}
                />
                {company.name}
              </label>
              {children.map((child) => (
                <label key={child.id} className="flex items-center gap-2 py-1 pl-6 text-sm">
                  <input
                    type="checkbox"
                    checked={selected.has(company.id) || selected.has(child.id)}
                    disabled={busy || selected.has(company.id)}
                    onChange={() => toggle(child.id)}
                  />
                  {child.name}
                </label>
              ))}
            </div>
          ))}
        </div>
      </fieldset>
    </Modal>
  );
}
