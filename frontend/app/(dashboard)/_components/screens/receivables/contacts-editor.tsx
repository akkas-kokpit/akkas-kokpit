"use client";

import { useState } from "react";
import { Clock, Pencil, Plus, Star, Trash2, UserPlus } from "lucide-react";

import { ConfirmDialog } from "../../confirm-dialog";
import { Button } from "@/components/ui/button";
import { formatMobile, type FirmContact, type ReceivableFirmDetail } from "@/lib/receivables";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";

import { isMobileNumber } from "@/lib/phone";

import { isValidMobile, isValidPhone, MobileInput } from "./mobile-input";

/**
 * Firmanın iletişim kişileri: ad + cep (+ not). Mesaj "öncelikli" kişinin numarasına gider;
 * öncelikli kişi yoksa Excel'deki numaraya. İkinci kişi eklenirken öncelik seçmek zorunlu.
 */
export function ContactsEditor({
  firm,
  excelPhone,
  canEdit,
  busy,
  onAdd,
  onUpdate,
  onDelete,
  onUseExcel,
  onRequestDelete,
}: {
  firm: ReceivableFirmDetail;
  /** Excel'deki telefon yazısı (bilgi için) */
  excelPhone: string | null;
  canEdit: boolean;
  busy: boolean;
  onAdd: (input: { name: string; mobile: string; email?: string; note?: string; isPrimary?: boolean }) => Promise<boolean>;
  onUpdate: (
    id: number,
    input: { name?: string; mobile?: string; email?: string | null; note?: string | null; isPrimary?: boolean },
  ) => Promise<boolean>;
  onDelete: (id: number) => Promise<boolean>;
  onUseExcel: () => Promise<boolean>;
  /** Firma kaydındaki kişiyi silme talebi; başarılıysa onaylayacak kişi sayısı */
  onRequestDelete?: (contactId: number, reason: string) => Promise<{ approverCount: number } | null>;
}) {
  const contacts = firm.contacts ?? [];
  const primary = contacts.find((c) => c.isPrimary) ?? null;
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);

  return (
    <section className="flex flex-col gap-2 rounded-lg border border-border px-3 py-2 text-xs" aria-labelledby="contacts-title">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="contacts-title" className="font-semibold">
          İletişim kişileri
        </h3>
        <span className="text-muted-foreground">
          Mesaj gider:{" "}
          <strong className="font-medium text-foreground">
            {firm.mobile ? formatMobile(firm.mobile) : "numara yok"}
            {primary ? ` · ${primary.name || "isimsiz"}` : firm.mobile ? " · Excel'deki numara" : ""}
          </strong>
        </span>
        {canEdit && !adding && (
          <Button
            variant="outline"
            className="ml-auto h-7 px-2 text-xs"
            disabled={busy}
            onClick={() => {
              setAdding(true);
              setEditing(null);
            }}
          >
            <Plus aria-hidden />
            Kişi ekle
          </Button>
        )}
      </div>

      {(contacts.length > 0 || excelPhone) && (
        <fieldset className="flex flex-col divide-y divide-border rounded-md border border-border">
          <legend className="sr-only">Mesaj hangi numaraya gitsin?</legend>
          {contacts.map((c) =>
            editing === c.id ? (
              <ContactForm
                key={c.id}
                initial={c}
                busy={busy}
                askPrimary={false}
                submitLabel="Kaydet"
                onCancel={() => setEditing(null)}
                onSubmit={async (input) => {
                  const ok = await onUpdate(c.id, {
                    name: input.name,
                    mobile: input.mobile,
                    email: input.email ?? null,
                    note: input.note ?? null,
                  });
                  if (ok) setEditing(null);
                  return ok;
                }}
              />
            ) : (
              <ContactRow
                key={c.id}
                contact={c}
                canEdit={canEdit}
                busy={busy}
                onPrimary={() => void onUpdate(c.id, { isPrimary: true })}
                onEdit={() => {
                  setEditing(c.id);
                  setAdding(false);
                }}
                onDelete={() => void onDelete(c.id)}
              />
            ),
          )}
          <label
            className={cn(
              "flex items-center gap-2 px-2.5 py-1.5",
              !primary && "bg-primary/5",
              canEdit && primary && "cursor-pointer hover:bg-muted/40",
            )}
          >
            <input
              type="radio"
              name="contact-primary"
              checked={!primary}
              disabled={!canEdit || busy || !primary}
              onChange={() => void onUseExcel()}
              className="accent-primary"
            />
            <span className="text-muted-foreground">Excel&apos;deki numara</span>
            <span className="truncate">{excelPhone ? formatPhone(excelPhone) : "yok"}</span>
            {!primary && <span className="ml-auto text-[10px] font-medium text-primary">mesaj buna gider</span>}
          </label>
        </fieldset>
      )}

      {contacts.length === 0 && !adding && (
        <p className="text-muted-foreground">
          Kişi eklenmemiş. Eklediğiniz ilk kişi öncelikli olur; mesaj onun numarasına gider.
        </p>
      )}

      {adding && (
        <ContactForm
          busy={busy}
          askPrimary={contacts.length > 0 || !!excelPhone}
          submitLabel="Ekle"
          onCancel={() => setAdding(false)}
          onSubmit={async (input) => {
            const ok = await onAdd(input);
            if (ok) setAdding(false);
            return ok;
          }}
        />
      )}

      <RegistryContacts
        contacts={firm.registryContacts ?? []}
        saved={contacts}
        // Başka bir numara varsa (kişi ya da Excel) mesajın gittiği yer değişmesin; hiç numara yoksa ilk kişi öncelikli olur
        keepCurrentTarget={contacts.some((c) => isMobileNumber(c.mobile)) || !!excelPhone}
        canEdit={canEdit}
        busy={busy}
        onAdd={onAdd}
        onRequestDelete={onRequestDelete}
      />
    </section>
  );
}

const SOURCE_LABEL = { VISIT: "Ziyaret", CHECKUP: "Check-Up", MANUAL: "Elle", CARI: "DİA cari kartı" } as const;

type RegistryContact = NonNullable<ReceivableFirmDetail["registryContacts"]>[number];

/** Son 10 hane: aynı numara farklı yazılmış olsa da eşleşsin (0532…, 90532…, 532…) */
const phoneKey = (value: string) => value.replace(/\D/g, "").slice(-10);

/**
 * Kayıttaki telefon alanından kişi olarak eklenecek numara: birden çok yazılmışsa ("0532… / 0212…")
 * önce cep (WhatsApp gider), yoksa geçerli ilk sabit hat; hiçbiri geçerli değilse null.
 */
function usablePhone(raw: string | null): string | null {
  if (!raw) return null;
  const parts = raw.split(/[/,;|]| - /).map((p) => p.trim()).filter(Boolean);
  return parts.find((p) => isValidMobile(p)) ?? parts.find((p) => isValidPhone(p)) ?? null;
}

/**
 * Firma kaydındaki kişiler (müşteri ziyareti, Check-Up, DİA cari kartı).
 * "İletişim kişisi yap" ile tek tıkla yukarıdaki listeye eklenir (ve burada artık gösterilmez);
 * mesajın gittiği numara değişmez.
 */
function RegistryContacts({
  contacts,
  saved,
  keepCurrentTarget,
  canEdit,
  busy,
  onAdd,
  onRequestDelete,
}: {
  contacts: RegistryContact[];
  /** Zaten eklenmiş iletişim kişileri (aynı numara iki kez eklenmesin) */
  saved: FirmContact[];
  /** true: eklenen kişi öncelikli yapılmaz, mesaj şimdiki numaraya gitmeye devam eder */
  keepCurrentTarget: boolean;
  canEdit: boolean;
  busy: boolean;
  onAdd: (input: { name: string; mobile: string; email?: string; note?: string; isPrimary?: boolean }) => Promise<boolean>;
  onRequestDelete?: (contactId: number, reason: string) => Promise<{ approverCount: number } | null>;
}) {
  const [open, setOpen] = useState(false);
  const [addingId, setAddingId] = useState<number | null>(null);
  /** Silme talebi penceresi: hangi kişi, neden */
  const [deleting, setDeleting] = useState<RegistryContact | null>(null);
  const [reason, setReason] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  // Yukarıya (iletişim kişilerine) alınmış numaralar burada tekrar gösterilmez
  const savedKeys = new Set(saved.map((c) => phoneKey(c.mobile)));
  const remaining = contacts.filter((c) => {
    const phone = usablePhone(c.phone);
    return phone === null || !savedKeys.has(phoneKey(phone));
  });
  if (!remaining.length) return null;
  const shown = open ? remaining : remaining.slice(0, 5);

  async function add(c: RegistryContact, phone: string) {
    setAddingId(c.id);
    // "İsimsiz" kayıtlarda görevi ad yerine kullanılır; görev adda zaten geçiyorsa tekrar yazılmaz
    const lower = (v: string) => v.toLocaleLowerCase("tr");
    const unnamed = lower(c.name.trim()).startsWith("isimsiz");
    const role = c.role?.trim() || null;
    const name = unnamed ? (role ?? `İsimsiz (${SOURCE_LABEL[c.source]})`) : c.name.trim();
    await onAdd({
      name: (role && !lower(name).includes(lower(role)) ? `${name} (${role})` : name).slice(0, 120),
      mobile: phone,
      email: c.email?.split(/[,\s]+/)[0] || undefined,
      note: `${SOURCE_LABEL[c.source]} kaydından eklendi`,
      // Sabit hat hiçbir zaman öncelikli olamaz; cep ise yalnız başka numara yoksa öncelikli olur
      ...(isValidMobile(phone) ? { isPrimary: !keepCurrentTarget } : { isPrimary: false }),
    });
    setAddingId(null);
  }

  return (
    <div className="flex flex-col gap-1 border-t border-border pt-2">
      <h4 className="font-semibold text-muted-foreground">
        Firma kaydındaki kişiler ({remaining.length}) · ziyaret, Check-Up ve DİA cari kartı
      </h4>
      <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
        {shown.map((c) => {
          const phone = usablePhone(c.phone);
          return (
            <li key={c.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1.5">
              <span className="font-medium text-foreground">{c.name}</span>
              {c.role && <span className="text-muted-foreground">{c.role}</span>}
              {c.phone && <span className="tabular-nums">{c.phone}</span>}
              {c.email && (
                <a href={`mailto:${c.email.split(/[,\s]+/)[0]}`} className="text-sky-700 hover:underline">
                  {c.email}
                </a>
              )}
              <span className="ml-auto flex items-center gap-2">
                <span className="text-[10px] text-muted-foreground">
                  {SOURCE_LABEL[c.source]}
                  {c.seenAt ? ` · ${new Date(c.seenAt).toLocaleDateString("tr-TR")}` : ""}
                </span>
                {c.deleteRequest && (
                  <span
                    className="flex items-center gap-0.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800"
                    title={`${c.deleteRequest.requestedBy ?? "Bir kullanıcı"} silinmesini istedi${c.deleteRequest.reason ? `: ${c.deleteRequest.reason}` : ""}. Onaylanınca silinir.`}
                  >
                    <Clock className="size-3" aria-hidden />
                    Silme onayı bekliyor
                  </span>
                )}
                {canEdit &&
                  (phone ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="h-6 gap-1 px-2 text-[11px]"
                      disabled={busy}
                      title={
                        isValidMobile(phone)
                          ? keepCurrentTarget
                            ? `${phone} iletişim kişilerine eklenir. Mesaj şimdiki numaraya gitmeye devam eder.`
                            : `${phone} iletişim kişilerine eklenir ve mesaj bu numaraya gider (başka numara yok).`
                          : `${phone} sabit hat: iletişim kişilerine eklenir, WhatsApp gitmez.`
                      }
                      aria-label={`${c.name} kişisini iletişim kişilerine ekle`}
                      onClick={() => void add(c, phone)}
                    >
                      <UserPlus className="size-3" aria-hidden />
                      {addingId === c.id ? "Ekleniyor…" : "İletişim kişisi yap"}
                    </Button>
                  ) : (
                    <span className="text-[10px] italic text-muted-foreground" title="Geçerli telefon numarası yok; Kişi ekle ile elle girin.">
                      telefon yok
                    </span>
                  ))}
                {canEdit && onRequestDelete && !c.deleteRequest && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setDeleting(c);
                      setReason("");
                      setSent(null);
                    }}
                    aria-label={`${c.name} kişisini firma kaydından silme talebi`}
                    title="Firma kaydından sil (onaya gider)"
                    className="rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {remaining.length > 5 && (
        <button type="button" className="self-start text-[11px] text-sky-700 hover:underline" onClick={() => setOpen((v) => !v)}>
          {open ? "Daha az göster" : `Hepsini göster (${remaining.length})`}
        </button>
      )}
      <p className="text-[11px] text-muted-foreground">
        {canEdit ? (
          <>
            Bir kişiyi aranacak / mesaj atılacak kişilere almak için satırındaki <strong>İletişim kişisi yap</strong>&apos;a basın.
            {keepCurrentTarget
              ? " Mesaj şimdiki numaraya gitmeye devam eder; bu kişiye gitsin isterseniz yukarıdaki listede yuvarlağını seçin."
              : " Firmada başka numara olmadığı için mesaj eklediğiniz cep numarasına gider."}
          </>
        ) : (
          "Bu kişiler müşteri ziyareti, Check-Up ve teklif formlarında da önerilir."
        )}
        {canEdit && onRequestDelete && " Kişiyi firma kaydından tamamen silmek için çöp kutusuna basın; silme onaylanınca yapılır."}
      </p>
      {sent && <p className="rounded-md bg-emerald-50 px-2 py-1 text-[11px] text-emerald-800">{sent}</p>}
      <ConfirmDialog
        open={deleting !== null}
        title={deleting ? `${deleting.name} firma kaydından silinsin mi?` : ""}
        confirmLabel="Silme talebi gönder"
        busyLabel="Gönderiliyor…"
        isBusy={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting || !onRequestDelete || !reason.trim()) return;
          const result = await onRequestDelete(deleting.id, reason.trim());
          if (!result) return;
          setSent(
            result.approverCount > 0
              ? `${deleting.name} için silme talebi gönderildi. Onaylanınca silinecek; o zamana kadar listede "Silme onayı bekliyor" yazar.`
              : `${deleting.name} için silme talebi açıldı ama "firma kişisi silme onayı" yetkisi olan kimse yok; yetki verilene kadar bekleyecek.`,
          );
          setDeleting(null);
        }}
      >
        <div className="flex flex-col gap-2 text-sm">
          <p>
            Kişi hemen silinmez: <strong>silme onayı yetkilisine</strong> bildirim gider, o onaylarsa silinir. Onaylanınca kişi
            müşteri ziyareti, Check-Up ve teklif formlarındaki önerilerden de kalkar.
          </p>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium">Neden silinsin? (zorunlu)</span>
            <input
              autoFocus
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="ör. firmadan ayrıldı, numara yanlış"
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            />
          </label>
          {!reason.trim() && <span className="text-xs text-muted-foreground">Nedeni yazınca gönderebilirsiniz.</span>}
        </div>
      </ConfirmDialog>
    </div>
  );
}

function ContactRow({
  contact,
  canEdit,
  busy,
  onPrimary,
  onEdit,
  onDelete,
}: {
  contact: FirmContact;
  canEdit: boolean;
  busy: boolean;
  onPrimary: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const cell = isMobileNumber(contact.mobile);
  return (
    <div className={cn("flex flex-wrap items-center gap-2 px-2.5 py-1.5", contact.isPrimary && "bg-primary/5")}>
      <input
        type="radio"
        name="contact-primary"
        aria-label={`Mesaj ${contact.name || "bu kişiye"} gitsin`}
        checked={contact.isPrimary}
        disabled={!canEdit || busy || !cell}
        title={cell ? undefined : "Sabit hatta WhatsApp gitmez"}
        onChange={onPrimary}
        className="accent-primary"
      />
      <span className="flex min-w-0 flex-col">
        <span className="flex items-center gap-1 font-medium">
          {contact.isPrimary && <Star className="size-3 fill-amber-400 text-amber-500" aria-hidden />}
          {contact.name || <span className="italic text-muted-foreground">isim girilmemiş</span>}
        </span>
        {contact.email && (
          <a href={`mailto:${contact.email}`} className="text-[11px] text-primary hover:underline">
            {contact.email}
          </a>
        )}
        {contact.note && <span className="text-[11px] text-muted-foreground">{contact.note}</span>}
      </span>
      <span className="tabular-nums">{formatMobile(contact.mobile)}</span>
      {!cell && (
        <span className="rounded bg-amber-50 px-1 text-[10px] font-medium text-amber-800">sabit hat · WhatsApp gitmez</span>
      )}
      {contact.isPrimary && <span className="text-[10px] font-medium text-primary">mesaj buna gider</span>}
      {canEdit && (
        <span className="ml-auto flex gap-1">
          <button
            type="button"
            onClick={onEdit}
            disabled={busy}
            aria-label={`${contact.name || "Kişiyi"} düzenle`}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Pencil className="size-3.5" aria-hidden />
          </button>
          <button
            type="button"
            onClick={onDelete}
            disabled={busy}
            aria-label={`${contact.name || "Kişiyi"} sil`}
            title={contact.isPrimary ? "Önce başka bir kişiyi öncelikli yapın" : "Sil"}
            className="rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-red-700"
          >
            <Trash2 className="size-3.5" aria-hidden />
          </button>
        </span>
      )}
    </div>
  );
}

function ContactForm({
  initial,
  busy,
  askPrimary,
  submitLabel,
  onCancel,
  onSubmit,
}: {
  initial?: FirmContact;
  busy: boolean;
  /** Başka numara varken yeni kişi: mesaj kime gitsin, seçmek zorunlu */
  askPrimary: boolean;
  submitLabel: string;
  onCancel: () => void;
  onSubmit: (input: { name: string; mobile: string; email?: string; note?: string; isPrimary?: boolean }) => Promise<boolean>;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [mobile, setMobile] = useState(initial ? formatMobile(initial.mobile) : "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  const [primary, setPrimary] = useState<"yes" | "no" | null>(null);
  const [missingChoice, setMissingChoice] = useState(false);
  const idBase = initial ? `contact-${initial.id}` : "contact-new";

  return (
    <form
      className="flex flex-col gap-2 rounded-md border border-primary/30 bg-primary/5 p-2.5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!isValidPhone(mobile)) return;
        // Sabit hat öncelikli olamaz: soru sorulmaz
        const isCell = isValidMobile(mobile);
        if (askPrimary && isCell && !primary) {
          setMissingChoice(true);
          return;
        }
        await onSubmit({
          name: name.trim(),
          mobile,
          email: email.trim() || undefined,
          note: note.trim() || undefined,
          ...(!isCell ? { isPrimary: false } : askPrimary ? { isPrimary: primary === "yes" } : {}),
        });
      }}
    >
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_12rem]">
        <label className="flex flex-col gap-0.5" htmlFor={`${idBase}-name`}>
          <span className="text-[11px] text-muted-foreground">Ad soyad / görevi</span>
          <input
            id={`${idBase}-name`}
            required
            autoFocus
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="ör. Ayşe Yılmaz (muhasebe)"
            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
          />
        </label>
        <label className="flex flex-col gap-0.5" htmlFor={`${idBase}-mobile`}>
          <span className="text-[11px] text-muted-foreground">Telefon (cep ya da sabit hat)</span>
          <MobileInput id={`${idBase}-mobile`} value={mobile} onChange={setMobile} allowLandline />
        </label>
      </div>
      <label className="flex flex-col gap-0.5" htmlFor={`${idBase}-email`}>
        <span className="text-[11px] text-muted-foreground">E-posta (isteğe bağlı)</span>
        <input
          id={`${idBase}-email`}
          type="email"
          maxLength={200}
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="ör. muhasebe@firma.com"
          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
        />
      </label>
      <label className="flex flex-col gap-0.5" htmlFor={`${idBase}-note`}>
        <span className="text-[11px] text-muted-foreground">Not (isteğe bağlı)</span>
        <input
          id={`${idBase}-note`}
          maxLength={300}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="ör. öğleden sonra aranmalı"
          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
        />
      </label>
      {askPrimary && isValidMobile(mobile) && (
        <fieldset
          className={cn(
            "flex flex-col gap-1 rounded-md border px-2 py-1.5",
            missingChoice && !primary ? "border-red-300 bg-red-50" : "border-border bg-card",
          )}
        >
          <legend className="px-1 text-[11px] font-medium">WhatsApp mesajı bu kişiye mi gitsin?</legend>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name={`${idBase}-primary`}
              checked={primary === "yes"}
              onChange={() => setPrimary("yes")}
              className="accent-primary"
            />
            Evet, mesaj bu kişiye gitsin (öncelikli)
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name={`${idBase}-primary`}
              checked={primary === "no"}
              onChange={() => setPrimary("no")}
              className="accent-primary"
            />
            Hayır, şimdiki numaraya gitmeye devam etsin
          </label>
          {missingChoice && !primary && <span className="text-[11px] text-red-700">Mesajın kime gideceğini seçin.</span>}
        </fieldset>
      )}
      <div className="flex gap-1.5">
        <Button type="submit" className="h-7 px-3 text-xs" disabled={busy}>
          {submitLabel}
        </Button>
        <Button type="button" variant="outline" className="h-7 px-3 text-xs" onClick={onCancel}>
          Vazgeç
        </Button>
      </div>
    </form>
  );
}
