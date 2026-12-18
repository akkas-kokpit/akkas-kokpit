"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { CircleAlert, Landmark, Trash2 } from "lucide-react";

import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
    createIncoming,
    createMyOutgoing,
    createOutgoing,
    deleteShipment,
    personName,
    updateShipment,
    type Shipment,
    type ShipmentDirection,
    type ShipmentEmployee,
    type ShipmentOptions,
} from "@/lib/shipments";

/** Gelen kargoda "Belli değil" seçilirse kayıt bu kişiye düşer (ad soyad, büyük/küçük harf fark etmez) */
const FALLBACK_RECIPIENT_NAME = "Onur Başkurt";
/** Alıcı listesindeki "Belli değil" seçeneğinin değeri */
const UNKNOWN_RECIPIENT = "unknown";

function normalizeName(value: string): string {
    return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr-TR");
}

/**
 * Kargo formu (resepsiyon). Yeni kayıtta "Gelen" ya da "Giden" seçilir;
 * düzenlemede yön değişmez. Panelin içinde (SidePanel) gösterilir.
 * - Gelen: alıcı çalışan, gönderen, kargo firması, takip no, paket türü
 * - Giden: alıcı (ad, firma, adres, telefon), kimin adına, kargo firması, takip no
 */
export function ShipmentForm({
    options,
    employees,
    initialDirection = "INCOMING",
    editing = null,
    defaultLocationId,
    self = false,
    onCancel,
    onSaved,
    onDeleted,
}: {
    options: ShipmentOptions;
    employees: ShipmentEmployee[];
    initialDirection?: ShipmentDirection;
    editing?: Shipment | null;
    defaultLocationId?: number;
    self?: boolean;
    onCancel: () => void;
    onSaved: (shipment: Shipment, kind: "created" | "updated") => void;
    /** Verilirse düzenlemede "Kaydı sil" görünür (yanlış girilen kayıt için) */
    onDeleted?: (shipment: Shipment) => void;
}) {
    const [direction, setDirection] = useState<ShipmentDirection>(
        self ? "OUTGOING" : (editing?.direction ?? initialDirection),
    );
    const isIncoming = direction === "INCOMING";

    const [employeeId, setEmployeeId] = useState<number | "" | typeof UNKNOWN_RECIPIENT>(
        editing?.employee?.id ?? "",
    );
    const [senderName, setSenderName] = useState(editing?.senderName ?? "");
    const [recipientName, setRecipientName] = useState(editing?.recipientName ?? "");
    const [recipientCompany, setRecipientCompany] = useState(editing?.recipientCompany ?? "");
    const [recipientAddress, setRecipientAddress] = useState(editing?.recipientAddress ?? "");
    const [recipientPhone, setRecipientPhone] = useState(editing?.recipientPhone ?? "");
    const [carrierId, setCarrierId] = useState<number | "">(editing?.carrier?.id ?? "");
    const [trackingNo, setTrackingNo] = useState(editing?.trackingNo ?? "");
    const [packageTypeId, setPackageTypeId] = useState<number | "">(
        editing?.packageType.id ?? options.packageTypes[0]?.id ?? "",
    );
    const [pieces, setPieces] = useState(String(editing?.pieces ?? 1));
    const [locationId, setLocationId] = useState<number | "">(
        editing ? (editing.location?.id ?? "") : (defaultLocationId ?? options.locations[0]?.id ?? ""),
    );
    const [note, setNote] = useState(editing?.note ?? "");

    const [triedSubmit, setTriedSubmit] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const canDelete = !!editing && !self && !!onDeleted;

    async function handleDelete() {
        if (!editing || !onDeleted || isDeleting) return;
        setIsDeleting(true);
        setError(null);
        try {
            await deleteShipment(editing.id);
            onDeleted(editing);
        } catch (err) {
            setConfirmDelete(false);
            setError(err instanceof Error ? err.message : "Kayıt silinemedi.");
            setIsDeleting(false);
        }
    }

    // Düzenlenen kayıttaki seçimler pasife alınmış olabilir: listede yine görünsün
    const carrierChoices =
        editing?.carrier && !options.carriers.some((c) => c.id === editing.carrier!.id)
            ? [...options.carriers, { ...editing.carrier, hasTracking: false }]
            : options.carriers;
    const packageChoices =
        editing && !options.packageTypes.some((p) => p.id === editing.packageType.id)
            ? [...options.packageTypes, editing.packageType]
            : options.packageTypes;
    const locationChoices =
        editing?.location && !options.locations.some((l) => l.id === editing.location!.id)
            ? [...options.locations, editing.location]
            : options.locations;

    const piecesNumber = Number(pieces);

    // "Belli değil" seçilirse gelen kargo bu kişiye yazılır; listede bulunamazsa seçenek görünmez
    const fallbackRecipient = employees.find(
        (person) =>
            normalizeName(`${person.firstName} ${person.lastName}`) === normalizeName(FALLBACK_RECIPIENT_NAME),
    );
    const incomingEmployeeId = employeeId === UNKNOWN_RECIPIENT ? (fallbackRecipient?.id ?? "") : employeeId;

    const errors = {
        employeeId: isIncoming && incomingEmployeeId === "" ? "Alıcı çalışanı seçin." : null,
        senderName: isIncoming && senderName.trim().length < 2 ? "Göndereni yazın." : null,
        recipientName: !isIncoming && recipientName.trim().length < 2 ? "Alıcının adını yazın." : null,
        packageTypeId: packageTypeId === "" ? "Paket türünü seçin." : null,
        pieces:
            !Number.isInteger(piecesNumber) || piecesNumber < 1 || piecesNumber > 999
                ? "Adet 1 ile 999 arasında olmalı."
                : null,
    };
    const isValid = Object.values(errors).every((value) => value === null);
    const show = (key: keyof typeof errors) => (triedSubmit ? errors[key] : null);

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setTriedSubmit(true);
        if (!isValid || isSaving || packageTypeId === "") return;

        const common = {
            carrierId: carrierId === "" ? null : carrierId,
            trackingNo: trackingNo.trim() || null,
            packageTypeId,
            pieces: piecesNumber,
            locationId: locationId === "" ? null : locationId,
            note: note.trim() || null,
        };

        setIsSaving(true);
        setError(null);
        try {
            let saved: Shipment;
            if (isIncoming) {
                const body = { ...common, employeeId: incomingEmployeeId as number, senderName: senderName.trim() };
                saved = editing ? await updateShipment(editing.id, body) : await createIncoming(body);
            } else {
                const body = {
                    ...common,
                    recipientName: recipientName.trim(),
                    recipientCompany: recipientCompany.trim() || null,
                    recipientAddress: recipientAddress.trim() || null,
                    recipientPhone: recipientPhone.trim() || null,
                    employeeId: employeeId === "" || employeeId === UNKNOWN_RECIPIENT ? null : employeeId,
                };
                if (self) {
                    const { employeeId: _ignored, ...own } = body;
                    void _ignored;
                    saved = await createMyOutgoing(own);
                } else {
                    saved = editing ? await updateShipment(editing.id, body) : await createOutgoing(body);
                }
            }
            onSaved(saved, editing ? "updated" : "created");
        } catch (err) {
            setError(err instanceof Error ? err.message : "Kayıt yapılamadı.");
            setIsSaving(false);
        }
    }

    const inputClass =
        "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm placeholder:text-subtle disabled:opacity-50";

    const title = self
        ? "Gönderi ekle"
        : editing
            ? (isIncoming ? "Gelen kargoyu düzenle" : "Giden kargoyu düzenle")
            : "Yeni kargo";
    const description = self
        ? "Gönderdiğin kargoyu kaydet. Kayıt resepsiyonun Giden listesine düşer; takip numarasını bilmiyorsan resepsiyon sonra ekler."
        : editing
            ? "Kargo kaydındaki bilgileri değiştir."
            : isIncoming
                ? "Kurye paketi bıraktığında kaydet. Alıcının menüsünde bildirim yanar, teslim alınca listeden kapatırsın."
                : "Paketi kuryeye verdiğinde kaydet. Takip numarasını şimdi ya da sonra girebilirsin.";

    const employeeSelect = (label: string, required: boolean, placeholder: string, showUnknown = false) => (
        <Field id="shipment-employee" label={label} required={required} error={show("employeeId")}>
            <select
                id="shipment-employee"
                className={cn(inputClass, show("employeeId") && "border-destructive")}
                value={employeeId}
                onChange={(e) => {
                    const value = e.target.value;
                    setEmployeeId(value === "" ? "" : value === UNKNOWN_RECIPIENT ? UNKNOWN_RECIPIENT : Number(value));
                }}
                aria-invalid={!!show("employeeId")}
            >
                <option value="">{placeholder}</option>
                {showUnknown && fallbackRecipient && (
                    <option value={UNKNOWN_RECIPIENT}>
                        {`Alıcı belli değil (${fallbackRecipient.firstName} ${fallbackRecipient.lastName}'a düşer)`}
                    </option>
                )}
                {employees.map((person) => (
                    <option key={person.id} value={person.id}>
                        {person.firstName} {person.lastName}
                        {person.team ? ` · ${person.team}` : ""}
                    </option>
                ))}
                {editing?.employee && !employees.some((p) => p.id === editing.employee!.id) && (
                    <option value={editing.employee.id}>
                        {editing.employee.firstName} {editing.employee.lastName}
                    </option>
                )}
            </select>
        </Field>
    );

    return (
        <form
            onSubmit={handleSubmit}
            noValidate
            className="flex min-h-full flex-col bg-card"
            aria-labelledby="shipment-form-title"
        >
            <div className="flex flex-col gap-1 border-b border-border px-5 py-4 pr-14">
                <h2 id="shipment-form-title" className="text-lg font-semibold">
                    {title}
                </h2>
                <p className="text-sm text-muted-foreground">{description}</p>
            </div>

            <div className="flex flex-1 flex-col gap-4 px-5 py-4">
                {!editing && !self && (
                    <div role="tablist" aria-label="Kargo yönü" className="grid grid-cols-2 gap-1 rounded-lg bg-secondary/60 p-1">
                        {(
                            [
                                { value: "INCOMING", label: "Gelen kargo" },
                                { value: "OUTGOING", label: "Giden kargo" },
                            ] as const
                        ).map((item) => (
                            <button
                                key={item.value}
                                type="button"
                                role="tab"
                                aria-selected={direction === item.value}
                                onClick={() => {
                                    setDirection(item.value);
                                    // "Belli değil" yalnızca gelen kargoda var
                                    if (employeeId === UNKNOWN_RECIPIENT) setEmployeeId("");
                                    setTriedSubmit(false);
                                }}
                                className={cn(
                                    "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                                    direction === item.value
                                        ? "bg-card text-foreground shadow-sm"
                                        : "text-muted-foreground hover:text-foreground",
                                )}
                            >
                                {item.label}
                            </button>
                        ))}
                    </div>
                )}

                {isIncoming ? (
                    <>
                        {employeeSelect("Alıcı (kime geldi)", true, "Çalışan seçin", true)}
                        <Field id="shipment-sender" label="Gönderen" required error={show("senderName")}>
                            <input
                                id="shipment-sender"
                                className={cn(inputClass, show("senderName") && "border-destructive")}
                                maxLength={150}
                                placeholder="Firma ya da kişi (örn. SGK Ankara İl Müdürlüğü)"
                                value={senderName}
                                onChange={(e) => setSenderName(e.target.value)}
                                aria-invalid={!!show("senderName")}
                            />
                        </Field>
                    </>
                ) : (
                    <>
                        <Field id="shipment-recipient" label="Alıcı" required error={show("recipientName")}>
                            <input
                                id="shipment-recipient"
                                className={cn(inputClass, show("recipientName") && "border-destructive")}
                                maxLength={150}
                                placeholder="Ad soyad"
                                value={recipientName}
                                onChange={(e) => setRecipientName(e.target.value)}
                                aria-invalid={!!show("recipientName")}
                            />
                        </Field>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <Field id="shipment-recipient-company" label="Alıcı firma">
                                <input
                                    id="shipment-recipient-company"
                                    className={inputClass}
                                    maxLength={150}
                                    value={recipientCompany}
                                    onChange={(e) => setRecipientCompany(e.target.value)}
                                />
                            </Field>
                            <Field id="shipment-recipient-phone" label="Telefon">
                                <input
                                    id="shipment-recipient-phone"
                                    type="tel"
                                    inputMode="tel"
                                    className={inputClass}
                                    maxLength={30}
                                    value={recipientPhone}
                                    onChange={(e) => setRecipientPhone(e.target.value)}
                                />
                            </Field>
                        </div>
                        <Field id="shipment-recipient-address" label="Adres">
                            <textarea
                                id="shipment-recipient-address"
                                rows={2}
                                maxLength={500}
                                className="resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm"
                                value={recipientAddress}
                                onChange={(e) => setRecipientAddress(e.target.value)}
                            />
                        </Field>
                        {!self && employeeSelect("Kim tarafından gönderiliyor?", false, "Seçilmedi (şirket adına)")}
                    </>
                )}

                <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <Field id="shipment-carrier" label="Kargo firması">
                        <select
                            id="shipment-carrier"
                            className={inputClass}
                            value={carrierId}
                            onChange={(e) => setCarrierId(e.target.value ? Number(e.target.value) : "")}
                        >
                            <option value="">Bilinmiyor / seçilmedi</option>
                            {carrierChoices.map((carrier) => (
                                <option key={carrier.id} value={carrier.id}>
                                    {carrier.name}
                                </option>
                            ))}
                        </select>
                    </Field>
                    <Field id="shipment-tracking" label="Takip numarası">
                        <input
                            id="shipment-tracking"
                            className={cn(inputClass, "font-mono")}
                            maxLength={60}
                            autoComplete="off"
                            value={trackingNo}
                            onChange={(e) => setTrackingNo(e.target.value)}
                        />
                    </Field>
                </div>
                {!isIncoming && !trackingNo.trim() && (
                    <p className="-mt-2 text-xs text-muted-foreground">
                        {self
                            ? "Takip numarasını bilmiyorsan boş bırak; resepsiyon sonra ekler."
                            : <>Takip numarası boş kalırsa listede &ldquo;Takip no girilmedi&rdquo; görünür; sonra düzenleyip
                                ekleyebilirsin.</>}
                    </p>
                )}

                <fieldset className="flex flex-col gap-2">
                    <legend className="mb-2 text-sm font-medium">
                        Paket türü <span className="text-destructive">*</span>
                    </legend>
                    <div className="flex flex-wrap gap-2">
                        {packageChoices.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                aria-pressed={packageTypeId === item.id}
                                onClick={() => setPackageTypeId(item.id)}
                                className={cn(
                                    "inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm transition-colors",
                                    packageTypeId === item.id
                                        ? "border-primary bg-primary/10 font-medium text-foreground"
                                        : "border-border text-muted-foreground hover:border-ring/60 hover:text-foreground",
                                )}
                            >
                                {item.isOfficial && <Landmark className="size-3.5" aria-hidden />}
                                {item.name}
                            </button>
                        ))}
                    </div>
                    {show("packageTypeId") && <p className="text-xs text-destructive">{errors.packageTypeId}</p>}
                    {isIncoming && packageChoices.find((p) => p.id === packageTypeId)?.isOfficial && (
                        <p className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-muted px-3 py-2 text-xs text-warning">
                            <Landmark className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                            Resmi evrakın süresi geliş günü işlemeye başlayabilir. Kayıt listede öne çıkar; alıcıya
                            hemen haber verin.
                        </p>
                    )}
                </fieldset>

                <div className="grid gap-3 sm:grid-cols-2">
                    <Field id="shipment-pieces" label="Adet" error={show("pieces")}>
                        <input
                            id="shipment-pieces"
                            type="number"
                            min={1}
                            max={999}
                            inputMode="numeric"
                            className={cn(inputClass, "sm:max-w-28", show("pieces") && "border-destructive")}
                            value={pieces}
                            onChange={(e) => setPieces(e.target.value)}
                        />
                    </Field>
                    {locationChoices.length > 1 && (
                        <Field id="shipment-location" label="Lokasyon">
                            <select
                                id="shipment-location"
                                className={inputClass}
                                value={locationId}
                                onChange={(e) => setLocationId(e.target.value ? Number(e.target.value) : "")}
                            >
                                <option value="">Seçilmedi</option>
                                {locationChoices.map((item) => (
                                    <option key={item.id} value={item.id}>
                                        {item.name}
                                    </option>
                                ))}
                            </select>
                        </Field>
                    )}
                </div>

                <Field id="shipment-note" label="Not">
                    <textarea
                        id="shipment-note"
                        rows={2}
                        maxLength={500}
                        className="resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm placeholder:text-subtle"
                        placeholder={isIncoming ? "Örn. kutu hasarlı geldi" : "Örn. alıcı ödemeli gönderildi"}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                    />
                </Field>

                {error && (
                    <div
                        role="alert"
                        className="flex items-start gap-2 rounded-lg border border-warning-border bg-warning-muted px-3 py-2.5 text-[13px] text-warning"
                    >
                        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                        <span>{error}</span>
                    </div>
                )}
            </div>

            <div className="sticky bottom-0 flex justify-end gap-2 border-t border-border bg-card px-5 py-3">
                {canDelete && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="lg"
                        className="mr-auto text-destructive hover:text-destructive"
                        onClick={() => setConfirmDelete(true)}
                        disabled={isSaving || isDeleting}
                    >
                        <Trash2 aria-hidden />
                        Kaydı sil
                    </Button>
                )}
                <Button type="button" variant="outline" size="lg" onClick={onCancel} disabled={isSaving || isDeleting}>
                    Vazgeç
                </Button>
                <Button type="submit" size="lg" disabled={isSaving || isDeleting}>
                    {isSaving
                        ? "Kaydediliyor..."
                        : editing
                            ? "Kaydet"
                            : isIncoming
                                ? "Gelen kargoyu kaydet"
                                : "Giden kargoyu kaydet"}
                </Button>
            </div>

            {canDelete && editing && (
                <ConfirmDialog
                    open={confirmDelete}
                    title="Kargo kaydı silinsin mi?"
                    confirmLabel="Kaydı sil"
                    busyLabel="Siliniyor..."
                    isBusy={isDeleting}
                    onConfirm={() => void handleDelete()}
                    onCancel={() => setConfirmDelete(false)}
                >
                    {editing.direction === "INCOMING"
                        ? `${editing.senderName ?? "Gönderen belirtilmemiş"} → ${editing.employee ? personName(editing.employee) : "alıcı yok"}`
                        : `→ ${editing.recipientName ?? "Alıcı belirtilmemiş"}`}
                    {" "}kaydı listelerden kaldırılacak
                    {editing.direction === "INCOMING" ? " ve alıcının Kargolarım sayfasından da düşecek" : ""}. Bu
                    işlem geri alınamaz; yalnızca yanlış girilen kayıtlar için kullanın.
                </ConfirmDialog>
            )}
        </form>
    );
}

function Field({
    id,
    label,
    required = false,
    error,
    children,
}: {
    id: string;
    label: string;
    required?: boolean;
    error?: string | null;
    children: ReactNode;
}) {
    return (
        <div className="flex flex-col gap-1.5">
            <label htmlFor={id} className="text-sm font-medium">
                {label} {required && <span className="text-destructive">*</span>}
            </label>
            {children}
            {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
    );
}